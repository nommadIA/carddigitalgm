// lib/adminTrialService.ts
// Cliente oficial do Gerenciamento Administrativo de Período de Teste (CardDigital GM).
// Comunica com /api/admin/trial/* (Node/Vite/Netlify) usando JWT do administrador,
// com fallback direto para as RPCs seguras no Supabase caso o host seja puramente estático.
import { supabase } from "./supabase";
import { computeSubscriptionSnapshot, saveLocalUserSubscription } from "./subscriptionPlans";

export type TrialAction = "increase" | "decrease" | "set_days" | "zero";

export interface TrialAuditLogEntry {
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

export interface UserTrialStatusResponse {
  ok: boolean;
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
  auditLogs?: TrialAuditLogEntry[];
  migrationRecommended?: boolean;
}

export interface ManageTrialPayload {
  targetEmail: string;
  targetName?: string | null;
  targetUserId?: string | null;
  targetTenantId?: string | null;
  action: TrialAction;
  days?: number | null;
  reason: string;
}

export interface ManageTrialResponse {
  ok: boolean;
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
  auditLog?: TrialAuditLogEntry | null;
  migrationRecommended?: boolean;
}

async function getAccessToken(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || null;
  } catch {
    return null;
  }
}

function mapClientRpcError(rawMessage: string): { code?: string; error: string } {
  const msg = String(rawMessage || "").toLowerCase();
  if (msg.includes("paid_subscription_protected")) {
    return {
      code: "paid_subscription_protected",
      error:
        "Esta conta possui uma assinatura paga ativa. Alterações no período de teste são bloqueadas para proteger a assinatura paga.",
    };
  }
  if (msg.includes("master_account_protected")) {
    return {
      code: "master_account_protected",
      error: "A conta Administrador Master é protegida e não pode ter o período de teste alterado.",
    };
  }
  if (msg.includes("admin_authorization_required") || msg.includes("admin_identity_required")) {
    return {
      code: "admin_authorization_required",
      error: "Operação restrita a administradores autorizados.",
    };
  }
  if (msg.includes("reason_required")) {
    return {
      code: "reason_required",
      error: "Informe o motivo da alteração (mínimo de 3 caracteres).",
    };
  }
  return { error: rawMessage || "Não foi possível concluir a operação." };
}

async function fetchJsonSafely(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; data: any } | null> {
  try {
    const res = await fetch(url, init);
    const contentType = String(res.headers.get("content-type") || "").toLowerCase();
    if (!contentType.includes("application/json")) {
      return null;
    }
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch {
    return null;
  }
}

/**
 * Consulta o estado exato do período de teste no servidor (usando horário do servidor)
 */
export async function fetchAdminUserTrialStatus(targetEmail: string): Promise<UserTrialStatusResponse> {
  const cleanEmail = String(targetEmail || "").trim().toLowerCase();
  if (!cleanEmail) {
    return { ok: false, error: "E-mail do usuário não informado." };
  }

  const token = await getAccessToken();
  if (!token) {
    return { ok: false, error: "Sessão administrativa expirada. Faça login novamente." };
  }

  const apiRes = await fetchJsonSafely(
    `/api/admin/trial/status?email=${encodeURIComponent(cleanEmail)}`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    }
  );

  if (apiRes && apiRes.data && typeof apiRes.data === "object") {
    return apiRes.data as UserTrialStatusResponse;
  }

  // Fallback direto para RPC autenticada no Supabase (ainda 100% server-side com clock_timestamp)
  try {
    const { data, error } = await supabase.rpc("admin_get_user_trial_status", {
      p_target_email: cleanEmail,
    });
    if (error) {
      return { ok: false, error: mapClientRpcError(error.message).error };
    }
    if (data && typeof data === "object") {
      return {
        ok: true,
        serverTime: data.server_time,
        targetEmail: data.target_email || cleanEmail,
        found: Boolean(data.found),
        isMaster: Boolean(data.is_master),
        hasActivePaidSubscription: Boolean(data.has_active_paid_subscription),
        subscriptionId: data.subscription_id || null,
        userId: data.user_id || null,
        tenantId: data.tenant_id || null,
        userName: data.user_name || null,
        planId: data.plan_id || "intermediario",
        status: data.status || "teste",
        startsAt: data.starts_at || null,
        expiresAt: data.expires_at || null,
        daysRemaining: Number(data.days_remaining ?? 0),
        auditLogs: Array.isArray(data.audit_logs) ? data.audit_logs : [],
        migrationRecommended: false,
      };
    }
  } catch (err: any) {
    return { ok: false, error: err?.message || "Erro ao consultar período de teste no servidor." };
  }

  return { ok: false, error: "Não foi possível consultar o período de teste no servidor." };
}

/**
 * Executa alteração administrativa de período de teste (increase, decrease, set_days, zero)
 */
export async function manageAdminUserTrial(payload: ManageTrialPayload): Promise<ManageTrialResponse> {
  const cleanEmail = String(payload.targetEmail || "").trim().toLowerCase();
  const cleanReason = String(payload.reason || "").trim();
  if (!cleanEmail) {
    return { ok: false, error: "Usuário inválido." };
  }
  if (cleanReason.length < 3) {
    return { ok: false, error: "Informe o motivo da alteração (mínimo de 3 caracteres)." };
  }

  const token = await getAccessToken();
  if (!token) {
    return { ok: false, error: "Sessão administrativa expirada. Faça login novamente." };
  }

  let result: ManageTrialResponse | null = null;

  const apiRes = await fetchJsonSafely("/api/admin/trial/manage", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    body: JSON.stringify({
      targetEmail: cleanEmail,
      targetName: payload.targetName || null,
      targetUserId: payload.targetUserId || null,
      targetTenantId: payload.targetTenantId || null,
      action: payload.action,
      days: payload.action === "zero" ? 0 : payload.days,
      reason: cleanReason,
    }),
  });

  if (apiRes && apiRes.data && typeof apiRes.data === "object") {
    result = apiRes.data as ManageTrialResponse;
  } else {
    // Fallback direto para RPC atômica autenticada no Supabase
    try {
      const { data, error } = await supabase.rpc("admin_manage_user_trial", {
        p_target_email: cleanEmail,
        p_action: payload.action,
        p_days: payload.action === "zero" ? 0 : payload.days ?? null,
        p_reason: cleanReason,
        p_target_name: payload.targetName || null,
        p_target_user_id:
          payload.targetUserId && /^[0-9a-f-]{36}$/i.test(payload.targetUserId)
            ? payload.targetUserId
            : null,
        p_target_tenant_id:
          payload.targetTenantId && /^[0-9a-f-]{36}$/i.test(payload.targetTenantId)
            ? payload.targetTenantId
            : null,
      });

      if (error) {
        const mapped = mapClientRpcError(error.message);
        result = { ok: false, code: mapped.code, error: mapped.error };
      } else if (data && typeof data === "object") {
        result = {
          ok: true,
          serverTime: data.server_time,
          subscriptionId: data.subscription_id || null,
          targetEmail: data.target_email || cleanEmail,
          targetName: data.target_name || payload.targetName || cleanEmail.split("@")[0],
          planId: data.plan_id || "intermediario",
          planName: data.plan_name || "Criador",
          previousStatus: data.previous_status || "teste",
          status: data.status || "teste",
          previousDays: Number(data.previous_days ?? 0),
          daysRemaining: Number(data.days_remaining ?? 0),
          startsAt: data.starts_at || null,
          expiresAt: data.expires_at || null,
          auditLog: data.audit_log || null,
          migrationRecommended: false,
        };
      }
    } catch (err: any) {
      result = { ok: false, error: err?.message || "Erro ao aplicar alteração de teste." };
    }
  }

  if (!result) {
    return { ok: false, error: "Servidor de gerenciamento indisponível no momento." };
  }

  // Atualiza cache local da assinatura para o usuário alvo sem afetar outros usuários
  if (result.ok) {
    try {
      const snap = computeSubscriptionSnapshot({
        planId: (result.planId as any) || "intermediario",
        planName: result.planName,
        status: (result.status as any) || "teste",
        expiresAt: result.expiresAt ?? null,
        daysRemaining: result.daysRemaining ?? 0,
        activatedAt: result.startsAt || undefined,
        notes: `[Teste ADM] ${cleanReason}`,
        userEmail: cleanEmail,
      });
      saveLocalUserSubscription(snap, payload.targetTenantId || null, cleanEmail);
    } catch {}
  }

  return result;
}

/**
 * Consulta histórico de auditoria (por usuário ou geral)
 */
export async function fetchAdminTrialAuditLogs(
  targetEmail?: string | null,
  limit = 50
): Promise<{ ok: boolean; logs: TrialAuditLogEntry[]; serverTime?: string; error?: string }> {
  const token = await getAccessToken();
  if (!token) {
    return { ok: false, logs: [], error: "Sessão administrativa expirada." };
  }

  const query = new URLSearchParams();
  if (targetEmail) query.set("email", targetEmail.trim().toLowerCase());
  query.set("limit", String(limit));

  const apiRes = await fetchJsonSafely(`/api/admin/trial/audit?${query.toString()}`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (apiRes && apiRes.data && typeof apiRes.data === "object") {
    return {
      ok: Boolean(apiRes.data.ok),
      logs: Array.isArray(apiRes.data.logs) ? apiRes.data.logs : [],
      serverTime: apiRes.data.serverTime,
      error: apiRes.data.error,
    };
  }

  try {
    const { data, error } = await supabase.rpc("admin_get_trial_audit_logs", {
      p_target_email: targetEmail ? targetEmail.trim().toLowerCase() : null,
      p_limit: limit,
    });
    if (error) {
      return { ok: false, logs: [], error: mapClientRpcError(error.message).error };
    }
    return {
      ok: true,
      logs: Array.isArray(data?.logs) ? data.logs : [],
      serverTime: data?.server_time,
    };
  } catch (err: any) {
    return { ok: false, logs: [], error: err?.message || "Erro ao consultar auditoria." };
  }
}
