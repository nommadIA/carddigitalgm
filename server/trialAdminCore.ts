/**
 * Motor Administrativo de Gerenciamento de Período de Teste — CardDigital GM
 * Compartilhado entre Servidor Node/Vite (server/trialAdminEngine.ts)
 * e Netlify Functions v2 (netlify/functions/admin-trial-api.mts).
 *
 * Regras obrigatórias aplicadas no servidor:
 *  - Restrito exclusivamente a Administradores Master (JWT validado no Supabase Auth).
 *  - Utiliza horário confiável do servidor (clock_timestamp() no Postgres / relógio do servidor Node).
 *  - Afeta apenas o usuário alvo selecionado.
 *  - Reutiliza public.subscriptions (starts_at, expires_at, status) sem criar colunas duplicadas.
 *  - Protege absolutamente assinaturas pagas ativas (subscriptions.status='ativo' ou mp_order_activations vigente).
 *  - Nunca altera pagamentos, pedidos, assinaturas Mercado Pago ou histórico financeiro.
 *  - Registra histórico imutável de auditoria com admin responsável, data, valor anterior, valor novo e motivo.
 */
import crypto from "node:crypto";
import {
  isAdminEmail,
  verifySupabaseCaller,
  type AuthUserContext,
} from "./mercadoPagoCore.ts";

export { verifySupabaseCaller, isAdminEmail, type AuthUserContext };

export type TrialAction = "increase" | "decrease" | "set_days" | "zero";

export interface TrialAuditLogRecord {
  id: string;
  target_user_id: string | null;
  target_tenant_id: string | null;
  target_email: string;
  target_name: string | null;
  action: TrialAction;
  delta_days: number;
  previous_days: number;
  new_days: number;
  previous_status: string | null;
  new_status: string;
  previous_starts_at: string | null;
  new_starts_at: string | null;
  previous_expires_at: string | null;
  new_expires_at: string | null;
  reason: string;
  admin_user_id: string | null;
  admin_email: string;
  server_time: string;
  created_at: string;
}

export interface UserTrialStatusResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  serverTime?: string;
  targetEmail?: string;
  found?: boolean;
  isMaster?: boolean;
  hasActivePaidSubscription?: boolean;
  subscriptionId?: string | null;
  userId?: string | null;
  tenantId?: string | null;
  userName?: string | null;
  planId?: string;
  status?: string;
  startsAt?: string | null;
  expiresAt?: string | null;
  daysRemaining?: number;
  auditLogs?: TrialAuditLogRecord[];
  migrationRecommended?: boolean;
}

export interface ManageUserTrialResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  code?: string;
  serverTime?: string;
  subscriptionId?: string | null;
  targetEmail?: string;
  targetName?: string;
  planId?: string;
  planName?: string;
  previousStatus?: string;
  status?: string;
  previousDays?: number;
  daysRemaining?: number;
  startsAt?: string | null;
  expiresAt?: string | null;
  auditLog?: TrialAuditLogRecord | null;
  migrationRecommended?: boolean;
}

export interface TrialAuditListResult {
  ok: boolean;
  statusCode: number;
  error?: string;
  serverTime?: string;
  logs?: TrialAuditLogRecord[];
  migrationRecommended?: boolean;
}

const MASTER_RECORD_ID = "dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f";
const DAY_MS = 86_400_000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface SupabaseServerConfig {
  url: string;
  apiKey: string;
  bearer: string;
  isServiceRole: boolean;
}

function getEnv(name: string): string {
  return String(process.env[name] || "").trim();
}

function getSupabaseServerConfig(bearerHeader?: string | null): SupabaseServerConfig | null {
  const url = (getEnv("SUPABASE_URL") || getEnv("VITE_SUPABASE_URL")).replace(/\/+$/, "");
  const serviceKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = getEnv("SUPABASE_ANON_KEY") || getEnv("VITE_SUPABASE_ANON_KEY");

  if (!url) return null;
  if (serviceKey) {
    return {
      url,
      apiKey: serviceKey,
      bearer: `Bearer ${serviceKey}`,
      isServiceRole: true,
    };
  }
  if (anonKey) {
    const reqBearer = String(bearerHeader || "").trim();
    return {
      url,
      apiKey: anonKey,
      bearer: reqBearer.toLowerCase().startsWith("bearer ") ? reqBearer : `Bearer ${anonKey}`,
      isServiceRole: false,
    };
  }
  return null;
}

async function supabaseRest<T = any>(
  cfg: SupabaseServerConfig,
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH";
    body?: unknown;
    prefer?: string;
  } = {}
): Promise<{ ok: boolean; status: number; data: T | null; rawError: any }> {
  const headers: Record<string, string> = {
    apikey: cfg.apiKey,
    Authorization: cfg.bearer,
    Accept: "application/json",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.prefer) {
    headers["Prefer"] = options.prefer;
  }

  const res = await fetch(`${cfg.url}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text().catch(() => "");
  let parsed: any = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }

  if (!res.ok) {
    return { ok: false, status: res.status, data: null, rawError: parsed };
  }
  return { ok: true, status: res.status, data: parsed as T, rawError: null };
}

function isRpcMissingError(status: number, rawError: any): boolean {
  const code = String(rawError?.code || "").toUpperCase();
  const msg = String(rawError?.message || "").toLowerCase();
  return (
    status === 404 ||
    code === "PGRST202" ||
    msg.includes("could not find the function") ||
    msg.includes("does not exist")
  );
}

function normalizeEmail(raw: unknown): string {
  return String(raw || "").trim().toLowerCase();
}

function sanitizeUuid(raw: unknown): string | null {
  const str = String(raw || "").trim();
  return UUID_REGEX.test(str) ? str : null;
}

export function normalizeTrialAction(raw: unknown): TrialAction | null {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "increase" || val === "decrease" || val === "set_days" || val === "zero") {
    return val;
  }
  return null;
}

function computeRemainingDaysFromServer(
  expiresAt: string | null | undefined,
  status: string | null | undefined,
  serverNowMs: number
): number {
  const cleanStatus = String(status || "").trim().toLowerCase();
  if (cleanStatus === "expirado" || !expiresAt) return 0;
  const expMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expMs) || expMs <= serverNowMs) return 0;
  return Math.max(0, Math.ceil((expMs - serverNowMs) / DAY_MS));
}

function getPlanDisplayNames(planId: string, newStatus: string, newDays: number) {
  const normalizedPlan =
    planId === "basico" || planId === "intermediario" || planId === "avancado"
      ? planId
      : "intermediario";
  const baseName =
    normalizedPlan === "basico"
      ? "Essencial"
      : normalizedPlan === "avancado"
        ? "Profissional"
        : "Criador";
  const displayName =
    newStatus === "expirado"
      ? `${baseName} (Expirado)`
      : `${baseName} (Teste ${newDays}d)`;
  return { normalizedPlan, baseName, displayName };
}

function mapRpcError(rawError: any): { statusCode: number; code: string; error: string } {
  const msg = String(rawError?.message || rawError?.details || "").toLowerCase();
  if (msg.includes("paid_subscription_protected")) {
    return {
      statusCode: 409,
      code: "paid_subscription_protected",
      error:
        "Esta conta possui uma assinatura paga ativa. Alterações no período de teste são bloqueadas para proteger a assinatura paga.",
    };
  }
  if (msg.includes("master_account_protected")) {
    return {
      statusCode: 403,
      code: "master_account_protected",
      error: "A conta Administrador Master é protegida e não pode ter o período de teste alterado.",
    };
  }
  if (msg.includes("admin_authorization_required") || msg.includes("admin_identity_required")) {
    return {
      statusCode: 403,
      code: "admin_authorization_required",
      error: "Operação restrita a administradores autorizados.",
    };
  }
  if (msg.includes("reason_required")) {
    return {
      statusCode: 400,
      code: "reason_required",
      error: "Informe um motivo com pelo menos 3 caracteres para registrar na auditoria.",
    };
  }
  if (msg.includes("invalid_days_value")) {
    return {
      statusCode: 400,
      code: "invalid_days_value",
      error: "Quantidade de dias inválida.",
    };
  }
  if (msg.includes("invalid_target_email")) {
    return {
      statusCode: 400,
      code: "invalid_target_email",
      error: "E-mail do usuário inválido.",
    };
  }
  return {
    statusCode: 500,
    code: "trial_operation_failed",
    error: String(rawError?.message || "Não foi possível atualizar o período de teste."),
  };
}

/**
 * Verificação SOMENTE LEITURA de ativações pagas vigentes no Mercado Pago.
 * Nunca escreve nem modifica qualquer registro financeiro.
 */
async function hasActivePaidMercadoPagoOrder(
  cfg: SupabaseServerConfig,
  cleanEmail: string,
  serverNowIso: string
): Promise<boolean> {
  try {
    const encodedEmail = encodeURIComponent(cleanEmail);
    const encodedNow = encodeURIComponent(serverNowIso);
    const actRes = await supabaseRest<any[]>(
      cfg,
      `/rest/v1/mp_order_activations?select=order_id,expires_at&user_email=ilike.${encodedEmail}&expires_at=gt.${encodedNow}&limit=5`
    );
    if (!actRes.ok || !Array.isArray(actRes.data) || actRes.data.length === 0) {
      return false;
    }

    const orderIds = actRes.data
      .map((row) => String(row?.order_id || "").trim())
      .filter((id) => UUID_REGEX.test(id));
    if (orderIds.length === 0) return true;

    const inList = encodeURIComponent(`(${orderIds.join(",")})`);
    const ordRes = await supabaseRest<any[]>(
      cfg,
      `/rest/v1/mp_orders?select=id,status,mp_status&id=in.${inList}`
    );
    if (!ordRes.ok || !Array.isArray(ordRes.data) || ordRes.data.length === 0) {
      return true;
    }

    return ordRes.data.some((ord) => {
      const st = String(ord?.status || "").toLowerCase();
      const mpSt = String(ord?.mp_status || "").toLowerCase();
      return (
        !["refunded", "cancelled", "rejected"].includes(st) &&
        !["refunded", "charged_back", "cancelled"].includes(mpSt)
      );
    });
  } catch {
    return false;
  }
}

async function fetchMasterPlansConfig(cfg: SupabaseServerConfig): Promise<Record<string, any> | null> {
  const res = await supabaseRest<any[]>(
    cfg,
    `/rest/v1/app_settings?select=app_plans_config&id=eq.${MASTER_RECORD_ID}&limit=1`
  );
  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
  const raw = res.data[0]?.app_plans_config;
  return raw && typeof raw === "object" ? raw : {};
}

async function fetchUserSubscriptionRow(cfg: SupabaseServerConfig, cleanEmail: string): Promise<any | null> {
  const encodedEmail = encodeURIComponent(cleanEmail);
  const res = await supabaseRest<any[]>(
    cfg,
    `/rest/v1/subscriptions?select=*&user_email=ilike.${encodedEmail}&order=updated_at.desc.nullslast,created_at.desc.nullslast&limit=1`
  );
  if (!res.ok || !Array.isArray(res.data) || res.data.length === 0) return null;
  return res.data[0];
}

/**
 * 1. Consulta autoritativa (horário do servidor) do período de teste de um usuário
 */
export async function getUserTrialStatusForAdmin(params: {
  caller: AuthUserContext;
  targetEmail: string;
  bearerHeader?: string | null;
}): Promise<UserTrialStatusResult> {
  if (!params.caller.isAdmin) {
    return {
      ok: false,
      statusCode: 403,
      error: "Acesso restrito a administradores autorizados.",
    };
  }

  const cleanEmail = normalizeEmail(params.targetEmail);
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return {
      ok: false,
      statusCode: 400,
      error: "Informe um e-mail de usuário válido.",
    };
  }

  const cfg = getSupabaseServerConfig(params.bearerHeader);
  if (!cfg) {
    return {
      ok: false,
      statusCode: 503,
      error: "Configuração do Supabase indisponível no servidor.",
    };
  }

  // Caminho principal: RPC segura no Postgres usando clock_timestamp()
  const rpcRes = await supabaseRest<any>(cfg, "/rest/v1/rpc/admin_get_user_trial_status", {
    method: "POST",
    body: { p_target_email: cleanEmail },
  });

  if (rpcRes.ok && rpcRes.data) {
    const d = rpcRes.data;
    return {
      ok: true,
      statusCode: 200,
      serverTime: d.server_time || new Date().toISOString(),
      targetEmail: d.target_email || cleanEmail,
      found: Boolean(d.found),
      isMaster: Boolean(d.is_master),
      hasActivePaidSubscription: Boolean(d.has_active_paid_subscription),
      subscriptionId: d.subscription_id || null,
      userId: d.user_id || null,
      tenantId: d.tenant_id || null,
      userName: d.user_name || null,
      planId: d.plan_id || "intermediario",
      status: d.status || "teste",
      startsAt: d.starts_at || null,
      expiresAt: d.expires_at || null,
      daysRemaining: Number.isFinite(Number(d.days_remaining)) ? Number(d.days_remaining) : 0,
      auditLogs: Array.isArray(d.audit_logs) ? d.audit_logs : [],
      migrationRecommended: false,
    };
  }

  if (!isRpcMissingError(rpcRes.status, rpcRes.rawError)) {
    const mapped = mapRpcError(rpcRes.rawError);
    return { ok: false, statusCode: mapped.statusCode, error: mapped.error };
  }

  // Fallback seguro quando o script SQL ainda não foi aplicado no Supabase
  const serverNowMs = Date.now();
  const serverNowIso = new Date(serverNowMs).toISOString();
  const [sub, hasActiveMp, masterPlans] = await Promise.all([
    fetchUserSubscriptionRow(cfg, cleanEmail),
    hasActivePaidMercadoPagoOrder(cfg, cleanEmail, serverNowIso),
    fetchMasterPlansConfig(cfg),
  ]);

  const usersRegistry = Array.isArray(masterPlans?.users_registry) ? masterPlans.users_registry : [];
  const regEntry = usersRegistry.find(
    (item: any) => normalizeEmail(item?.email) === cleanEmail
  );

  const isMaster =
    isAdminEmail(cleanEmail) ||
    String(sub?.status || "").toLowerCase() === "adm" ||
    String(sub?.plan_id || "").toLowerCase() === "adm" ||
    String(regEntry?.status || "").toLowerCase() === "adm";

  const rawStatus = String(sub?.status || regEntry?.status || "teste").toLowerCase();
  const startsAt = sub?.starts_at || sub?.created_at || regEntry?.trialStartsAt || regEntry?.createdAt || null;
  const expiresAt = sub?.expires_at ?? regEntry?.expiresAt ?? null;
  const expMs = expiresAt ? new Date(expiresAt).getTime() : NaN;
  const isSubPaidActive = rawStatus === "ativo" && (!expiresAt || (Number.isFinite(expMs) && expMs > serverNowMs));
  const hasActivePaidSubscription = Boolean(isSubPaidActive || hasActiveMp);

  let effectiveStatus = rawStatus;
  let daysRemaining = 0;
  if (!isMaster) {
    if (effectiveStatus === "expirado") {
      daysRemaining = 0;
    } else if (expiresAt && Number.isFinite(expMs)) {
      if (expMs <= serverNowMs) {
        daysRemaining = 0;
        if (effectiveStatus !== "solicitou_liberacao") {
          effectiveStatus = "expirado";
        }
      } else {
        daysRemaining = computeRemainingDaysFromServer(expiresAt, effectiveStatus, serverNowMs);
      }
    }
  }

  const fallbackLogs: TrialAuditLogRecord[] = Array.isArray(masterPlans?.trial_audit_logs)
    ? masterPlans.trial_audit_logs
        .filter((log: any) => normalizeEmail(log?.target_email) === cleanEmail)
        .slice(0, 30)
    : [];

  return {
    ok: true,
    statusCode: 200,
    serverTime: serverNowIso,
    targetEmail: cleanEmail,
    found: Boolean(sub || regEntry),
    isMaster,
    hasActivePaidSubscription,
    subscriptionId: sub?.id || null,
    userId: sub?.user_id || regEntry?.id || null,
    tenantId: sub?.tenant_id || regEntry?.tenantId || null,
    userName: sub?.user_name || regEntry?.name || null,
    planId: sub?.plan_id || regEntry?.planId || "intermediario",
    status: effectiveStatus,
    startsAt,
    expiresAt,
    daysRemaining,
    auditLogs: fallbackLogs,
    migrationRecommended: true,
  };
}

/**
 * 2. Altera o período de teste de UM usuário específico com validação completa e auditoria
 */
export async function manageUserTrialForAdmin(params: {
  caller: AuthUserContext;
  targetEmail: string;
  targetName?: string | null;
  targetUserId?: string | null;
  targetTenantId?: string | null;
  action: TrialAction;
  days?: number | null;
  reason: string;
  bearerHeader?: string | null;
}): Promise<ManageUserTrialResult> {
  if (!params.caller.isAdmin) {
    return {
      ok: false,
      statusCode: 403,
      code: "admin_authorization_required",
      error: "Operação restrita a administradores autorizados.",
    };
  }

  const cleanEmail = normalizeEmail(params.targetEmail);
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return {
      ok: false,
      statusCode: 400,
      code: "invalid_target_email",
      error: "E-mail do usuário inválido.",
    };
  }

  if (isAdminEmail(cleanEmail)) {
    return {
      ok: false,
      statusCode: 403,
      code: "master_account_protected",
      error: "A conta Administrador Master é protegida e não pode ter o período de teste alterado.",
    };
  }

  const action = normalizeTrialAction(params.action);
  if (!action) {
    return {
      ok: false,
      statusCode: 400,
      code: "invalid_trial_action",
      error: "Ação de gerenciamento de teste inválida.",
    };
  }

  const parsedDays = params.days === undefined || params.days === null ? null : Math.trunc(Number(params.days));
  if (action === "increase" || action === "decrease") {
    if (parsedDays === null || !Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 3650) {
      return {
        ok: false,
        statusCode: 400,
        code: "invalid_days_value",
        error: "Informe uma quantidade inteira entre 1 e 3650 dias.",
      };
    }
  } else if (action === "set_days") {
    if (parsedDays === null || !Number.isInteger(parsedDays) || parsedDays < 0 || parsedDays > 3650) {
      return {
        ok: false,
        statusCode: 400,
        code: "invalid_days_value",
        error: "Informe uma quantidade inteira entre 0 e 3650 dias.",
      };
    }
  }

  const cleanReason = String(params.reason || "").trim();
  if (cleanReason.length < 3 || cleanReason.length > 400) {
    return {
      ok: false,
      statusCode: 400,
      code: "reason_required",
      error: "Informe o motivo da alteração (mínimo de 3 caracteres) para registro na auditoria.",
    };
  }

  const cfg = getSupabaseServerConfig(params.bearerHeader);
  if (!cfg) {
    return {
      ok: false,
      statusCode: 503,
      code: "supabase_unavailable",
      error: "Configuração do Supabase indisponível no servidor.",
    };
  }

  const safeTargetName = String(params.targetName || "").trim().slice(0, 140) || null;
  const safeTargetUid = sanitizeUuid(params.targetUserId);
  const safeTargetTid = sanitizeUuid(params.targetTenantId);

  // Caminho principal: RPC atômica no Postgres (clock_timestamp + FOR UPDATE + trial_audit_logs)
  const rpcRes = await supabaseRest<any>(cfg, "/rest/v1/rpc/admin_manage_user_trial", {
    method: "POST",
    body: {
      p_target_email: cleanEmail,
      p_action: action,
      p_days: action === "zero" ? 0 : parsedDays,
      p_reason: cleanReason,
      p_target_name: safeTargetName,
      p_target_user_id: safeTargetUid,
      p_target_tenant_id: safeTargetTid,
      p_admin_email: params.caller.email,
      p_admin_user_id: sanitizeUuid(params.caller.id),
    },
  });

  if (rpcRes.ok && rpcRes.data) {
    const d = rpcRes.data;
    return {
      ok: true,
      statusCode: 200,
      serverTime: d.server_time || new Date().toISOString(),
      subscriptionId: d.subscription_id || null,
      targetEmail: d.target_email || cleanEmail,
      targetName: d.target_name || safeTargetName || cleanEmail.split("@")[0],
      planId: d.plan_id || "intermediario",
      planName: d.plan_name || "Criador",
      previousStatus: d.previous_status || "teste",
      status: d.status || "teste",
      previousDays: Number(d.previous_days ?? 0),
      daysRemaining: Number(d.days_remaining ?? 0),
      startsAt: d.starts_at || null,
      expiresAt: d.expires_at || null,
      auditLog: d.audit_log || null,
      migrationRecommended: false,
    };
  }

  if (!isRpcMissingError(rpcRes.status, rpcRes.rawError)) {
    const mapped = mapRpcError(rpcRes.rawError);
    return {
      ok: false,
      statusCode: mapped.statusCode,
      code: mapped.code,
      error: mapped.error,
    };
  }

  // Fallback seguro enquanto a migração SQL ainda não foi aplicada no banco
  const serverNowMs = Date.now();
  const serverNowIso = new Date(serverNowMs).toISOString();

  const [sub, hasActiveMp, masterPlans] = await Promise.all([
    fetchUserSubscriptionRow(cfg, cleanEmail),
    hasActivePaidMercadoPagoOrder(cfg, cleanEmail, serverNowIso),
    fetchMasterPlansConfig(cfg),
  ]);

  const usersRegistry = Array.isArray(masterPlans?.users_registry)
    ? [...masterPlans.users_registry]
    : [];
  const regIndex = usersRegistry.findIndex(
    (item: any) => normalizeEmail(item?.email) === cleanEmail
  );
  const regEntry = regIndex >= 0 ? usersRegistry[regIndex] : null;

  if (
    String(sub?.status || "").toLowerCase() === "adm" ||
    String(sub?.plan_id || "").toLowerCase() === "adm" ||
    String(regEntry?.status || "").toLowerCase() === "adm"
  ) {
    return {
      ok: false,
      statusCode: 403,
      code: "master_account_protected",
      error: "A conta Administrador Master é protegida e não pode ter o período de teste alterado.",
    };
  }

  const prevStatus = String(sub?.status || regEntry?.status || "teste").toLowerCase();
  const prevExpiresAt: string | null = sub?.expires_at ?? regEntry?.expiresAt ?? null;
  const prevExpMs = prevExpiresAt ? new Date(prevExpiresAt).getTime() : NaN;
  const isSubPaidActive =
    prevStatus === "ativo" && (!prevExpiresAt || (Number.isFinite(prevExpMs) && prevExpMs > serverNowMs));

  if (isSubPaidActive || hasActiveMp) {
    return {
      ok: false,
      statusCode: 409,
      code: "paid_subscription_protected",
      error:
        "Esta conta possui uma assinatura paga ativa. Alterações no período de teste são bloqueadas para proteger a assinatura paga.",
    };
  }

  const prevStartsAt: string =
    sub?.starts_at || sub?.created_at || regEntry?.trialStartsAt || regEntry?.createdAt || serverNowIso;
  const prevDays = computeRemainingDaysFromServer(prevExpiresAt, prevStatus, serverNowMs);

  let newStartsAt = prevStartsAt || serverNowIso;
  let newExpiresAt = serverNowIso;
  let newDays = 0;
  let newStatus = "teste";
  let deltaDays = 0;

  if (action === "increase") {
    const addDays = parsedDays!;
    const baseMs = Number.isFinite(prevExpMs) && prevExpMs > serverNowMs ? prevExpMs : serverNowMs;
    const nextExpMs = baseMs + addDays * DAY_MS;
    newExpiresAt = new Date(nextExpMs).toISOString();
    newDays = Math.max(1, Math.ceil((nextExpMs - serverNowMs) / DAY_MS));
    newStatus = "teste";
    deltaDays = addDays;
  } else if (action === "decrease") {
    const subDays = parsedDays!;
    if (!Number.isFinite(prevExpMs) || prevExpMs <= serverNowMs) {
      newExpiresAt = serverNowIso;
      newDays = 0;
      newStatus = "expirado";
    } else {
      const nextExpMs = prevExpMs - subDays * DAY_MS;
      if (nextExpMs <= serverNowMs) {
        newExpiresAt = serverNowIso;
        newDays = 0;
        newStatus = "expirado";
      } else {
        newExpiresAt = new Date(nextExpMs).toISOString();
        newDays = Math.max(0, Math.ceil((nextExpMs - serverNowMs) / DAY_MS));
        newStatus = newDays > 0 ? "teste" : "expirado";
      }
    }
    deltaDays = newDays - prevDays;
  } else if (action === "set_days") {
    const exactDays = parsedDays!;
    if (exactDays === 0) {
      newExpiresAt = serverNowIso;
      newDays = 0;
      newStatus = "expirado";
    } else {
      newExpiresAt = new Date(serverNowMs + exactDays * DAY_MS).toISOString();
      newDays = exactDays;
      newStatus = "teste";
    }
    deltaDays = newDays - prevDays;
  } else {
    // zero
    newExpiresAt = serverNowIso;
    newDays = 0;
    newStatus = "expirado";
    deltaDays = -prevDays;
  }

  const effectiveName =
    String(sub?.user_name || safeTargetName || regEntry?.name || cleanEmail.split("@")[0] || "Usuário")
      .trim()
      .slice(0, 140);
  const effectiveUid = sanitizeUuid(sub?.user_id || safeTargetUid || regEntry?.id);
  const effectiveTid = sanitizeUuid(sub?.tenant_id || safeTargetTid || regEntry?.tenantId);
  const { normalizedPlan, displayName } = getPlanDisplayNames(
    String(sub?.plan_id || regEntry?.planId || "intermediario"),
    newStatus,
    newDays
  );

  const noteStamp = `[Teste ADM ${serverNowIso.slice(0, 16).replace("T", " ")} UTC] ${cleanReason}`.slice(0, 480);

  // 1. Atualiza SOMENTE a linha de assinatura do usuário alvo (sem alterar gateway/pagamentos)
  let subscriptionId: string | null = sub?.id || null;
  if (sub?.id) {
    const updRes = await supabaseRest<any[]>(
      cfg,
      `/rest/v1/subscriptions?id=eq.${encodeURIComponent(sub.id)}`,
      {
        method: "PATCH",
        prefer: "return=representation",
        body: {
          status: newStatus,
          starts_at: newStartsAt,
          expires_at: newExpiresAt,
          notes: noteStamp,
          updated_at: serverNowIso,
        },
      }
    );
    if (!updRes.ok) {
      return {
        ok: false,
        statusCode: 500,
        code: "subscription_update_failed",
        error: "Não foi possível persistir a alteração no banco de dados Supabase.",
      };
    }
  } else {
    const insPayload: Record<string, any> = {
      user_email: cleanEmail,
      user_name: effectiveName,
      plan_id: normalizedPlan,
      status: newStatus,
      gateway: "pix",
      starts_at: newStartsAt,
      expires_at: newExpiresAt,
      notes: noteStamp,
      updated_at: serverNowIso,
    };
    if (effectiveUid) insPayload.user_id = effectiveUid;
    if (effectiveTid) insPayload.tenant_id = effectiveTid;

    const insRes = await supabaseRest<any[]>(cfg, "/rest/v1/subscriptions", {
      method: "POST",
      prefer: "return=representation",
      body: insPayload,
    });
    if (insRes.ok && Array.isArray(insRes.data) && insRes.data[0]?.id) {
      subscriptionId = insRes.data[0].id;
    }
  }

  // 2. Cria registro de auditoria
  const auditLog: TrialAuditLogRecord = {
    id: crypto.randomUUID(),
    target_user_id: effectiveUid,
    target_tenant_id: effectiveTid,
    target_email: cleanEmail,
    target_name: effectiveName,
    action,
    delta_days: deltaDays,
    previous_days: prevDays,
    new_days: newDays,
    previous_status: prevStatus,
    new_status: newStatus,
    previous_starts_at: prevStartsAt,
    new_starts_at: newStartsAt,
    previous_expires_at: prevExpiresAt,
    new_expires_at: newExpiresAt,
    reason: cleanReason,
    admin_user_id: sanitizeUuid(params.caller.id),
    admin_email: params.caller.email,
    server_time: serverNowIso,
    created_at: serverNowIso,
  };

  // 3. Sincroniza apenas o usuário alvo em app_settings.app_plans_config + log fallback
  if (masterPlans) {
    if (regIndex >= 0) {
      usersRegistry[regIndex] = {
        ...usersRegistry[regIndex],
        status: newStatus,
        planId: normalizedPlan,
        planName: displayName,
        daysRemaining: newDays,
        trialStartsAt: newStartsAt,
        expiresAt: newExpiresAt,
        notes: `[Teste ADM] ${cleanReason}`.slice(0, 300),
      };
    } else {
      usersRegistry.unshift({
        id: effectiveUid || subscriptionId || `usr_${serverNowMs}`,
        tenantId: effectiveTid || undefined,
        name: effectiveName,
        email: cleanEmail,
        createdAt: newStartsAt,
        trialStartsAt: newStartsAt,
        status: newStatus,
        planId: normalizedPlan,
        planName: displayName,
        daysRemaining: newDays,
        expiresAt: newExpiresAt,
        notes: `[Teste ADM] ${cleanReason}`.slice(0, 300),
      });
    }

    const existingAuditLogs = Array.isArray(masterPlans.trial_audit_logs)
      ? masterPlans.trial_audit_logs
      : [];
    const nextAuditLogs = [auditLog, ...existingAuditLogs].slice(0, 500);

    const updatedPlansConfig = {
      ...masterPlans,
      users_registry: usersRegistry,
      users_registry_updated_at: serverNowIso,
      trial_audit_logs: nextAuditLogs,
    };

    await supabaseRest(cfg, `/rest/v1/app_settings?id=eq.${MASTER_RECORD_ID}`, {
      method: "PATCH",
      prefer: "return=minimal",
      body: {
        app_plans_config: updatedPlansConfig,
        updated_at: serverNowIso,
      },
    });
  }

  return {
    ok: true,
    statusCode: 200,
    serverTime: serverNowIso,
    subscriptionId,
    targetEmail: cleanEmail,
    targetName: effectiveName,
    planId: normalizedPlan,
    planName: displayName,
    previousStatus: prevStatus,
    status: newStatus,
    previousDays: prevDays,
    daysRemaining: newDays,
    startsAt: newStartsAt,
    expiresAt: newExpiresAt,
    auditLog,
    migrationRecommended: true,
  };
}

/**
 * 3. Lista o histórico de auditoria do gerenciamento de período de teste
 */
export async function listTrialAuditLogsForAdmin(params: {
  caller: AuthUserContext;
  targetEmail?: string | null;
  limit?: number;
  bearerHeader?: string | null;
}): Promise<TrialAuditListResult> {
  if (!params.caller.isAdmin) {
    return {
      ok: false,
      statusCode: 403,
      error: "Acesso restrito a administradores autorizados.",
    };
  }

  const cfg = getSupabaseServerConfig(params.bearerHeader);
  if (!cfg) {
    return {
      ok: false,
      statusCode: 503,
      error: "Configuração do Supabase indisponível no servidor.",
    };
  }

  const cleanEmail = params.targetEmail ? normalizeEmail(params.targetEmail) : null;
  const safeLimit = Math.min(Math.max(Math.trunc(Number(params.limit || 50)), 1), 200);

  const rpcRes = await supabaseRest<any>(cfg, "/rest/v1/rpc/admin_get_trial_audit_logs", {
    method: "POST",
    body: {
      p_target_email: cleanEmail,
      p_limit: safeLimit,
    },
  });

  if (rpcRes.ok && rpcRes.data) {
    return {
      ok: true,
      statusCode: 200,
      serverTime: rpcRes.data.server_time || new Date().toISOString(),
      logs: Array.isArray(rpcRes.data.logs) ? rpcRes.data.logs : [],
      migrationRecommended: false,
    };
  }

  if (!isRpcMissingError(rpcRes.status, rpcRes.rawError)) {
    const mapped = mapRpcError(rpcRes.rawError);
    return { ok: false, statusCode: mapped.statusCode, error: mapped.error };
  }

  const masterPlans = await fetchMasterPlansConfig(cfg);
  const allLogs: TrialAuditLogRecord[] = Array.isArray(masterPlans?.trial_audit_logs)
    ? masterPlans.trial_audit_logs
    : [];
  const filtered = cleanEmail
    ? allLogs.filter((l) => normalizeEmail(l?.target_email) === cleanEmail)
    : allLogs;

  return {
    ok: true,
    statusCode: 200,
    serverTime: new Date().toISOString(),
    logs: filtered.slice(0, safeLimit),
    migrationRecommended: true,
  };
}
