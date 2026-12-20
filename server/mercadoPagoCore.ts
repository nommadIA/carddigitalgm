/**
 * Motor Oficial de Pagamentos Mercado Pago — CardDigital GM
 * Compartilhado entre Servidor Node/Vite (server/mercadoPagoEngine.ts)
 * e Netlify Functions v2 (netlify/functions/mercadopago-api.mts).
 *
 * Funcionalidades:
 *  - Checkout Pro (Pagamento avulso: Pix, Cartão de Crédito, Boleto) via /checkout/preferences
 *  - Assinatura Recorrente Automática no Cartão via /preapproval
 *  - Verificação ativa na API oficial do Mercado Pago (sem confiar no cliente)
 *  - Webhook oficial com validação HMAC-SHA256 (x-signature) + reconsulta na API MP
 *  - Ativação automática do plano em public.subscriptions + users_registry
 *  - Notificação imediata no painel e Web Push para o Administrador Master (mesmo com app fechado)
 */
import crypto from "node:crypto";

export type MpPlanId = "basico" | "intermediario" | "avancado";
export type MpPeriodDays = 30 | 365;
export type MpBillingType = "one_time" | "recurring";
export type MpOrderStatus = "pending" | "approved" | "rejected" | "cancelled" | "refunded";

export interface MpOrderRecord {
  id: string;
  user_id: string | null;
  tenant_id: string | null;
  user_email: string;
  user_name: string;
  whatsapp: string | null;
  plan_id: MpPlanId;
  plan_name: string;
  period_days: MpPeriodDays;
  billing_type: MpBillingType;
  amount: number;
  status: MpOrderStatus;
  mp_preference_id: string | null;
  mp_preapproval_id: string | null;
  mp_payment_id: string | null;
  mp_status: string | null;
  mp_status_detail: string | null;
  payment_method: string | null;
  checkout_url: string | null;
  activated_at: string | null;
  expires_at: string | null;
  admin_notified_created: boolean;
  admin_notified_approved: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuthUserContext {
  id: string;
  email: string;
  fullName: string;
  isAdmin: boolean;
}

const ADMIN_EMAILS = new Set([
  "gmedificacao@gmail.com",
  "carddigitalgm@gmail.com",
  "gmcomunicacao@gmail.com",
]);

const MASTER_TENANT_ID = "6f4ee596-eb5e-415f-9189-d571ad85ed95";
const MASTER_RECORD_ID = "dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f";

const PLAN_LABELS: Record<MpPlanId, { name: string; defaultMonthly: number; tagline: string }> = {
  basico: {
    name: "Essencial",
    defaultMonthly: 24.97,
    tagline: "Orçamentos, clientes, despesas e financeiro essenciais",
  },
  intermediario: {
    name: "Criador",
    defaultMonthly: 39.97,
    tagline: "Todos os módulos ativos em capacidade intermediária",
  },
  avancado: {
    name: "Profissional",
    defaultMonthly: 79.97,
    tagline: "100% liberado · Tudo ilimitado + Push VIP",
  },
};

const ANNUAL_DISCOUNT_RATE = 0.16; // 16% OFF em 365 dias

function getEnv(name: string): string {
  return String(process.env[name] || "").trim();
}

export function isAdminEmail(email?: string | null): boolean {
  const clean = String(email || "").trim().toLowerCase();
  return Boolean(clean && ADMIN_EMAILS.has(clean));
}

export function getMercadoPagoConfig(): {
  accessToken: string;
  webhookSecret: string;
  configured: boolean;
  mode: "live" | "sandbox" | "unconfigured";
} {
  const accessToken = getEnv("MERCADOPAGO_ACCESS_TOKEN");
  const webhookSecret = getEnv("MERCADOPAGO_WEBHOOK_SECRET");
  const configuredMode = getEnv("MERCADOPAGO_MODE").toLowerCase();
  const mode =
    configuredMode === "sandbox" || configuredMode === "live"
      ? configuredMode
      : "unconfigured";
  return {
    accessToken,
    webhookSecret,
    configured: Boolean(accessToken && mode !== "unconfigured"),
    mode,
  };
}

function isMercadoPagoModeSafeForContext(
  mode: "live" | "sandbox" | "unconfigured",
  _accessToken: string
): boolean {
  const context = (getEnv("MERCADOPAGO_DEPLOY_CONTEXT") || getEnv("CONTEXT")).toLowerCase();
  // Mercado Pago Checkout Pro test tokens can use the APP_USR- prefix too.
  // The environment is determined by the deploy context and explicit mode.
  if (context === "deploy-preview") return mode === "sandbox";
  if (context === "production") return mode === "live";
  // Fail closed: não permitir checkout quando o runtime não identifica o contexto.
  return false;
}

function getSupabaseServerConfig(bearerHeader?: string | null): {
  url: string;
  apiKey: string;
  bearer: string;
  isServiceRole: boolean;
} | null {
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
      bearer: reqBearer.startsWith("Bearer ") ? reqBearer : `Bearer ${anonKey}`,
      isServiceRole: false,
    };
  }
  return null;
}

/**
 * Valida o JWT do Supabase enviado no header Authorization: Bearer <token>
 * diretamente no endpoint oficial /auth/v1/user do Supabase.
 */
export async function verifySupabaseCaller(
  authorizationHeader?: string | null
): Promise<AuthUserContext | null> {
  const raw = String(authorizationHeader || "").trim();
  if (!raw.toLowerCase().startsWith("bearer ")) return null;
  const token = raw.slice(7).trim();
  if (!token || token.length < 20) return null;

  const url = (getEnv("SUPABASE_URL") || getEnv("VITE_SUPABASE_URL")).replace(/\/+$/, "");
  const anonKey =
    getEnv("SUPABASE_ANON_KEY") ||
    getEnv("VITE_SUPABASE_ANON_KEY") ||
    getEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey) return null;

  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    const email = String(data?.email || "").trim().toLowerCase();
    const id = String(data?.id || "").trim();
    if (!email || !id) return null;

    const fullName = String(
      data?.user_metadata?.full_name ||
        data?.user_metadata?.name ||
        email.split("@")[0] ||
        "Usuário"
    )
      .trim()
      .slice(0, 120);

    return {
      id,
      email,
      fullName,
      isAdmin: isAdminEmail(email),
    };
  } catch {
    return null;
  }
}

export function sanitizeWhatsapp(raw: unknown): string | null {
  const digits = String(raw || "").replace(/\D/g, "").slice(0, 15);
  return digits.length >= 10 ? digits : null;
}

export function normalizePlanId(raw: unknown): MpPlanId | null {
  const val = String(raw || "").trim().toLowerCase();
  if (val === "basico" || val === "intermediario" || val === "avancado") {
    return val;
  }
  return null;
}

export function normalizePeriodDays(raw: unknown): MpPeriodDays {
  return Number(raw) === 365 ? 365 : 30;
}

export function normalizeBillingType(raw: unknown): MpBillingType {
  return String(raw || "").trim().toLowerCase() === "recurring" ? "recurring" : "one_time";
}

export function sanitizeSafeOrigin(rawOrigin: unknown, fallbackOrigin?: string): string {
  const requestOrigin = String(rawOrigin || "").trim();
  const appUrl = getEnv("APP_URL");
  const deployPrimeUrl = getEnv("DEPLOY_PRIME_URL");
  // Netlify Deploy Previews must return to their own preview host so sandbox
  // webhooks are received by the same preview deployment, not production.
  const deployContext = (getEnv("MERCADOPAGO_DEPLOY_CONTEXT") || getEnv("CONTEXT")).toLowerCase();
  const isDeployPreview = deployContext === "deploy-preview";
  const candidates = isDeployPreview
    ? [deployPrimeUrl, requestOrigin, appUrl, String(fallbackOrigin || "").trim()]
    : [appUrl, requestOrigin, String(fallbackOrigin || "").trim()];
  for (const cand of candidates) {
    if (!cand) continue;
    try {
      const u = new URL(cand);
      if (u.protocol === "https:" || (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1"))) {
        return `${u.protocol}//${u.host}`;
      }
    } catch {
      // ignore invalid
    }
  }
  return "https://carddigitalgm.netlify.app";
}

function roundBrl(val: number): number {
  return Math.max(1, Math.round(val * 100) / 100);
}

/**
 * Busca os preços oficiais configurados pelo ADM Master no Supabase (nunca confia no valor do cliente).
 */
export async function fetchAuthoritativePlanAmount(
  planId: MpPlanId,
  periodDays: MpPeriodDays,
  bearerHeader?: string | null
): Promise<{ monthlyPrice: number; totalAmount: number; planName: string }> {
  const def = PLAN_LABELS[planId];
  let monthlyPrice = def.defaultMonthly;

  const cfg = getSupabaseServerConfig(bearerHeader);
  if (!cfg?.isServiceRole) {
    throw new Error("Credencial segura do servidor indisponível para consultar os preços oficiais.");
  }

  const res = await fetch(
    `${cfg.url}/rest/v1/app_settings?select=app_plans_config,bio_config&tenant_id=eq.${encodeURIComponent(MASTER_TENANT_ID)}&limit=1`,
    {
      headers: {
        apikey: cfg.apiKey,
        Authorization: cfg.bearer,
        Accept: "application/json",
      },
    }
  );
  if (!res.ok) {
    throw new Error(`Falha ao consultar os preços oficiais dos planos (${res.status}).`);
  }

  const rows: any[] = await res.json().catch(() => []);
  const masterRow = Array.isArray(rows) ? rows[0] : null;
  if (!masterRow) {
    throw new Error("Configuração principal de preços não encontrada.");
  }

  const plansCfg = masterRow.app_plans_config || masterRow.bio_config?.plans_config;
  if (plansCfg && typeof plansCfg === "object") {
    const customPrice =
      planId === "basico"
        ? Number(plansCfg.priceBasico)
        : planId === "avancado"
          ? Number(plansCfg.priceAvancado)
          : Number(plansCfg.priceIntermediario);
    if (!Number.isFinite(customPrice) || customPrice < 1 || customPrice > 50000) {
      throw new Error(`Preço oficial inválido ou não configurado para o plano ${def.name}.`);
    }
    monthlyPrice = customPrice;
  }
  const totalAmount =
    periodDays === 365
      ? roundBrl(monthlyPrice * 12 * (1 - ANNUAL_DISCOUNT_RATE))
      : roundBrl(monthlyPrice);

  return {
    monthlyPrice: roundBrl(monthlyPrice),
    totalAmount,
    planName: def.name,
  };
}

/**
 * Persiste pedido na tabela public.mp_orders E espelha nos últimos 200 pedidos do app_settings master
 * (garante funcionamento imediato mesmo antes da execução do SQL opcional).
 */
async function upsertOrderRecord(
  order: MpOrderRecord,
  bearerHeader?: string | null
): Promise<void> {
  const cfg = getSupabaseServerConfig(bearerHeader);
  if (!cfg?.isServiceRole) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY ausente: persistência segura do pedido indisponível.");
  }

  // mp_orders é a fonte oficial: se falhar, não devolver checkout ao cliente.
  const orderRes = await fetch(`${cfg.url}/rest/v1/mp_orders?on_conflict=id`, {
    method: "POST",
    headers: {
      apikey: cfg.apiKey,
      Authorization: cfg.bearer,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify(order),
  });
  if (!orderRes.ok) {
    const detail = await orderRes.text().catch(() => "");
    throw new Error(`Falha ao persistir pedido Mercado Pago (${orderRes.status}): ${detail.slice(0, 400)}`);
  }

  // 2. Espelho legado no app_settings; mp_orders permanece como fonte oficial.
  try {
    const getRes = await fetch(
      `${cfg.url}/rest/v1/app_settings?select=id,bio_config&tenant_id=eq.${encodeURIComponent(MASTER_TENANT_ID)}&limit=1`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (!getRes.ok) return;
    const rows: any[] = await getRes.json().catch(() => []);
    const masterRow = Array.isArray(rows) ? rows[0] : null;
    if (!masterRow) return;

    const existingBio =
      masterRow.bio_config && typeof masterRow.bio_config === "object"
        ? masterRow.bio_config
        : {};
    const existingList: MpOrderRecord[] = Array.isArray(existingBio.mp_orders)
      ? existingBio.mp_orders
      : [];

    const filtered = existingList.filter((o) => o && o.id !== order.id);
    const nextList = [order, ...filtered].slice(0, 200);

    await fetch(
      `${cfg.url}/rest/v1/app_settings?tenant_id=eq.${encodeURIComponent(MASTER_TENANT_ID)}`,
      {
        method: "PATCH",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          bio_config: {
            ...existingBio,
            mp_orders: nextList,
            mp_orders_updated_at: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        }),
      }
    );
  } catch {
    // non-fatal
  }
}

export async function fetchOrderById(
  orderId: string,
  bearerHeader?: string | null
): Promise<MpOrderRecord | null> {
  const cleanId = String(orderId || "").trim();
  if (!cleanId || cleanId.length > 120) return null;
  const cfg = getSupabaseServerConfig(bearerHeader);
  if (!cfg) return null;

  // 1. Consulta tabela dedicada public.mp_orders
  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/mp_orders?select=*&id=eq.${encodeURIComponent(cleanId)}&limit=1`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (res.ok) {
      const rows: MpOrderRecord[] = await res.json().catch(() => []);
      if (Array.isArray(rows) && rows[0]) return rows[0];
    }
  } catch {}

  // 2. Fallback no espelho bio_config.mp_orders
  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/app_settings?select=bio_config&tenant_id=eq.${encodeURIComponent(MASTER_TENANT_ID)}&limit=1`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (res.ok) {
      const rows: any[] = await res.json().catch(() => []);
      const list: MpOrderRecord[] = rows?.[0]?.bio_config?.mp_orders || [];
      const found = Array.isArray(list) ? list.find((o) => o?.id === cleanId) : null;
      if (found) return found;
    }
  } catch {}

  return null;
}

export async function listAllOrdersForAdmin(
  bearerHeader?: string | null
): Promise<MpOrderRecord[]> {
  const cfg = getSupabaseServerConfig(bearerHeader);
  if (!cfg) return [];

  const byId = new Map<string, MpOrderRecord>();

  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/mp_orders?select=*&order=created_at.desc&limit=250`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (res.ok) {
      const rows: MpOrderRecord[] = await res.json().catch(() => []);
      if (Array.isArray(rows)) {
        for (const r of rows) {
          if (r?.id) byId.set(r.id, r);
        }
      }
    }
  } catch {}

  try {
    const res = await fetch(
      `${cfg.url}/rest/v1/app_settings?select=bio_config&tenant_id=eq.${encodeURIComponent(MASTER_TENANT_ID)}&limit=1`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (res.ok) {
      const rows: any[] = await res.json().catch(() => []);
      const list: MpOrderRecord[] = rows?.[0]?.bio_config?.mp_orders || [];
      if (Array.isArray(list)) {
        for (const r of list) {
          if (!r?.id) continue;
          const prev = byId.get(r.id);
          if (!prev || new Date(r.updated_at || 0).getTime() > new Date(prev.updated_at || 0).getTime()) {
            byId.set(r.id, r);
          }
        }
      }
    }
  } catch {}

  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  );
}

/**
 * Ativa automaticamente o plano do assinante em:
 *  1. public.subscriptions
 *  2. app_settings (MASTER_RECORD_ID / MASTER_TENANT_ID -> app_plans_config.users_registry)
 */
async function activateUserSubscriptionServerSide(
  order: MpOrderRecord,
  bearerHeader?: string | null
): Promise<{ activatedAt: string; expiresAt: string }> {
  const now = new Date();
  const activatedAt = now.toISOString();
  let expiresAt = new Date(now.getTime() + order.period_days * 86400000).toISOString();
  const cleanEmail = order.user_email.trim().toLowerCase();
  const planName = PLAN_LABELS[order.plan_id]?.name || order.plan_name;
  const paymentInfo = [
    "Pago via Mercado Pago",
    order.billing_type === "recurring" ? "Assinatura automática" : "Compra avulsa",
    `${order.period_days} dias`,
    `R$ ${order.amount.toFixed(2).replace(".", ",")}`,
    order.payment_method ? `(${order.payment_method})` : "",
    order.mp_payment_id ? `#${order.mp_payment_id}` : order.mp_preapproval_id ? `#${order.mp_preapproval_id}` : "",
    `Pedido ${order.id}`,
  ]
    .filter(Boolean)
    .join(" · ");

  const cfg = getSupabaseServerConfig(bearerHeader);
  if (!cfg || !cfg.isServiceRole) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY ausente: ativação segura indisponível.");
  }

  // 1. Atualiza subscriptions; qualquer falha interrompe a confirmação.
  {
    const findRes = await fetch(
      `${cfg.url}/rest/v1/subscriptions?select=id,expires_at,notes&user_email=ilike.${encodeURIComponent(cleanEmail)}&limit=1`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (!findRes.ok) throw new Error(`Falha ao consultar assinatura: ${findRes.status}`);
    const existingRows: any[] = await findRes.json();
    const existingId = existingRows?.[0]?.id;
    const currentExpiry = existingRows?.[0]?.expires_at ? new Date(existingRows[0].expires_at) : null;
    const alreadyApplied = String(existingRows?.[0]?.notes || "").includes(`Pedido ${order.id}`);
    if (alreadyApplied && currentExpiry && Number.isFinite(currentExpiry.getTime())) {
      // Webhook repetido após uma gravação parcial: não estender o mesmo pedido duas vezes.
      expiresAt = currentExpiry.toISOString();
    } else {
      const extensionBase = currentExpiry && Number.isFinite(currentExpiry.getTime()) && currentExpiry > now
        ? currentExpiry
        : now;
      expiresAt = new Date(extensionBase.getTime() + order.period_days * 86400000).toISOString();
    }

    const subPayload: Record<string, any> = {
      user_email: cleanEmail,
      user_name: order.user_name,
      phone: order.whatsapp || null,
      plan_id: order.plan_id,
      status: "ativo",
      gateway: "mercadopago",
      starts_at: activatedAt,
      expires_at: expiresAt,
      requested_plan_id: null,
      requested_at: null,
      notes: paymentInfo,
      updated_at: activatedAt,
    };
    if (order.tenant_id && /^[0-9a-f-]{36}$/i.test(order.tenant_id)) {
      subPayload.tenant_id = order.tenant_id;
    }
    if (order.user_id && /^[0-9a-f-]{36}$/i.test(order.user_id)) {
      subPayload.user_id = order.user_id;
    }

    if (existingId) {
      const saveRes = await fetch(`${cfg.url}/rest/v1/subscriptions?id=eq.${encodeURIComponent(existingId)}`, {
        method: "PATCH",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(subPayload),
      });
      if (!saveRes.ok) throw new Error(`Falha ao atualizar assinatura: ${saveRes.status}`);
    } else {
      const saveRes = await fetch(`${cfg.url}/rest/v1/subscriptions`, {
        method: "POST",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(subPayload),
      });
      if (!saveRes.ok) throw new Error(`Falha ao criar assinatura: ${saveRes.status}`);
    }
  }

  // 2. Atualiza users_registry no registro master app_settings (Painel ADM /admin/usuarios)
  {
    const getRes = await fetch(
      `${cfg.url}/rest/v1/app_settings?select=id,app_plans_config&id=eq.${encodeURIComponent(MASTER_RECORD_ID)}&limit=1`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (!getRes.ok) throw new Error(`Falha ao consultar cadastro master: ${getRes.status}`);
    const rows: any[] = await getRes.json();
    const masterRow = rows?.[0];
    if (!masterRow) throw new Error("Registro master app_settings não encontrado.");
    if (masterRow) {
      const existingPlans =
        masterRow.app_plans_config && typeof masterRow.app_plans_config === "object"
          ? masterRow.app_plans_config
          : {};
      const registry: any[] = Array.isArray(existingPlans.users_registry)
        ? [...existingPlans.users_registry]
        : [];

      const idx = registry.findIndex(
        (u: any) =>
          String(u?.email || "").trim().toLowerCase() === cleanEmail ||
          (order.tenant_id && u?.tenantId === order.tenant_id)
      );

      const nextRecord = {
        ...(idx >= 0 ? registry[idx] : {}),
        id: (idx >= 0 && registry[idx]?.id) || order.user_id || `mp_${Date.now()}`,
        tenantId: order.tenant_id || (idx >= 0 ? registry[idx]?.tenantId : undefined),
        name: order.user_name || (idx >= 0 ? registry[idx]?.name : cleanEmail.split("@")[0]),
        email: cleanEmail,
        phone: order.whatsapp || (idx >= 0 ? registry[idx]?.phone : undefined),
        createdAt: (idx >= 0 && registry[idx]?.createdAt) || activatedAt,
        status: "ativo",
        planId: order.plan_id,
        planName,
        daysRemaining: order.period_days,
        expiresAt,
        requestedPlanId: null,
        requestedAt: null,
        requestedGateway: "mercadopago",
        receiptSent: true,
        notes: paymentInfo,
      };

      if (idx >= 0) {
        registry[idx] = nextRecord;
      } else {
        registry.unshift(nextRecord);
      }

      const nextAppPlansConfig = {
        ...existingPlans,
        users_registry: registry,
        users_registry_updated_at: activatedAt,
      };

      const registrySaveRes = await fetch(
        `${cfg.url}/rest/v1/app_settings?id=eq.${encodeURIComponent(MASTER_RECORD_ID)}`,
        {
          method: "PATCH",
          headers: {
            apikey: cfg.apiKey,
            Authorization: cfg.bearer,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({
            app_plans_config: nextAppPlansConfig,
            updated_at: activatedAt,
          }),
        }
      );
      if (!registrySaveRes.ok) throw new Error(`Falha ao atualizar users_registry: ${registrySaveRes.status}`);
    }
  }

  return { activatedAt, expiresAt };
}

/**
 * Revoga o acesso associado a um pedido estornado/contestado.
 * Só altera a assinatura se ela ainda estiver vinculada ao pedido reembolsado,
 * evitando cancelar uma renovação posterior legítima.
 */
async function revokeUserSubscriptionServerSide(order: MpOrderRecord): Promise<void> {
  const cfg = getSupabaseServerConfig();
  if (!cfg || !cfg.isServiceRole) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY ausente: revogação segura indisponível.");
  }

  const cleanEmail = order.user_email.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  const findRes = await fetch(
    `${cfg.url}/rest/v1/subscriptions?select=id,notes&user_email=ilike.${encodeURIComponent(cleanEmail)}&limit=1`,
    { headers: { apikey: cfg.apiKey, Authorization: cfg.bearer, Accept: "application/json" } }
  );
  if (!findRes.ok) throw new Error(`Falha ao consultar assinatura para estorno: ${findRes.status}`);
  const rows: any[] = await findRes.json();
  const subscription = rows?.[0];
  const orderMarker = `Pedido ${order.id}`;

  if (subscription?.id && String(subscription.notes || "").includes(orderMarker)) {
    const patchRes = await fetch(
      `${cfg.url}/rest/v1/subscriptions?id=eq.${encodeURIComponent(subscription.id)}`,
      {
        method: "PATCH",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          status: "cancelado",
          expires_at: nowIso,
          updated_at: nowIso,
          notes: `${String(subscription.notes || "")} · Estorno/chargeback do pedido ${order.id}`,
        }),
      }
    );
    if (!patchRes.ok) throw new Error(`Falha ao revogar assinatura após estorno: ${patchRes.status}`);
  }

  const masterRes = await fetch(
    `${cfg.url}/rest/v1/app_settings?select=id,app_plans_config&id=eq.${encodeURIComponent(MASTER_RECORD_ID)}&limit=1`,
    { headers: { apikey: cfg.apiKey, Authorization: cfg.bearer, Accept: "application/json" } }
  );
  if (!masterRes.ok) throw new Error(`Falha ao consultar cadastro master para estorno: ${masterRes.status}`);
  const masterRows: any[] = await masterRes.json();
  const masterRow = masterRows?.[0];
  if (!masterRow) throw new Error("Registro master app_settings não encontrado para estorno.");

  const plans = masterRow.app_plans_config && typeof masterRow.app_plans_config === "object"
    ? masterRow.app_plans_config : {};
  const registry: any[] = Array.isArray(plans.users_registry) ? [...plans.users_registry] : [];
  const index = registry.findIndex((u: any) =>
    String(u?.email || "").trim().toLowerCase() === cleanEmail &&
    String(u?.notes || "").includes(orderMarker)
  );
  if (index >= 0) {
    registry[index] = {
      ...registry[index],
      status: "cancelado",
      daysRemaining: 0,
      expiresAt: nowIso,
      notes: `${String(registry[index].notes || "")} · Estorno/chargeback do pedido ${order.id}`,
    };
    const saveRes = await fetch(
      `${cfg.url}/rest/v1/app_settings?id=eq.${encodeURIComponent(MASTER_RECORD_ID)}`,
      {
        method: "PATCH",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          app_plans_config: { ...plans, users_registry: registry, users_registry_updated_at: nowIso },
          updated_at: nowIso,
        }),
      }
    );
    if (!saveRes.ok) throw new Error(`Falha ao revogar acesso no cadastro master: ${saveRes.status}`);
  }
}

/**
 * Registra notificação no banco (user_notifications) e dispara Web Push real
 * para todos os dispositivos do destinatário (mesmo com o app fechado).
 */
async function sendSystemAndPushNotification(params: {
  targetTenantId?: string | null;
  targetEmail: string;
  title: string;
  message: string;
  url: string;
  createdBy: string;
  priority?: "normal" | "critical";
  bearerHeader?: string | null;
}): Promise<void> {
  const cfg = getSupabaseServerConfig(params.bearerHeader);
  if (!cfg) return;

  const cleanEmail = params.targetEmail.trim().toLowerCase();

  // 1. Insere em public.user_notifications (aparece imediatamente no sininho do app)
  try {
    await fetch(`${cfg.url}/rest/v1/user_notifications`, {
      method: "POST",
      headers: {
        apikey: cfg.apiKey,
        Authorization: cfg.bearer,
        "Content-Type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        target_tenant_id: params.targetTenantId || null,
        target_email: cleanEmail,
        title: params.title.slice(0, 140),
        message: params.message.slice(0, 420),
        type: "system",
        url: params.url,
        created_by: params.createdBy,
        read: false,
      }),
    });
  } catch {
    // non-fatal
  }

  // 2. Dispara Web Push real (funciona com o app 100% fechado!)
  const vapidPublic = getEnv("VAPID_PUBLIC_KEY") || getEnv("VITE_VAPID_PUBLIC_KEY");
  const vapidPrivate = getEnv("VAPID_PRIVATE_KEY");
  const vapidSubject = getEnv("VAPID_SUBJECT") || "mailto:suporte@carddigitalgm.com.br";
  if (!vapidPublic || !vapidPrivate) return;

  // Carrega web-push somente quando uma notificação realmente precisa ser enviada.
  // A variável fica no escopo da função para ser usada no envio das assinaturas.
  const webpush = await import("web-push").catch(() => null);
  if (!webpush) return;

  try {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  } catch {
    // already configured or invalid
  }

  try {
    const orParts: string[] = [];
    if (params.targetTenantId && /^[0-9a-f-]{36}$/i.test(params.targetTenantId)) {
      orParts.push(`tenant_id.eq.${params.targetTenantId}`);
    }
    if (cleanEmail.includes("@")) {
      orParts.push(`user_email.ilike.${encodeURIComponent(cleanEmail)}`);
    }
    if (orParts.length === 0) return;

    const subRes = await fetch(
      `${cfg.url}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth&active=eq.true&or=(${orParts.join(",")})&limit=50`,
      {
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      }
    );
    if (!subRes.ok) return;
    const subs: Array<{ endpoint: string; p256dh: string; auth: string }> =
      await subRes.json().catch(() => []);
    if (!Array.isArray(subs) || subs.length === 0) return;

    const payload = JSON.stringify({
      title: params.title.slice(0, 140),
      body: params.message.slice(0, 320),
      priority: params.priority || "normal",
      critical: params.priority === "critical",
      tag: `gm-mp-${Date.now()}`,
      url: params.url,
      timestamp: Date.now(),
    });

    await Promise.all(
      subs.map((sub) =>
        webpush
          .sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { TTL: 86400, urgency: params.priority === "critical" ? "high" : "normal" }
          )
          .catch(() => {})
      )
    );
  } catch {
    // non-fatal
  }
}

/**
 * Cria um novo pedido no Mercado Pago (Checkout Pro ou Assinatura Recorrente)
 */
export async function createMercadoPagoCheckout(params: {
  caller: AuthUserContext;
  tenantId?: string | null;
  planId: MpPlanId;
  periodDays: MpPeriodDays;
  billingType: MpBillingType;
  whatsapp?: string | null;
  origin: string;
  bearerHeader?: string | null;
}): Promise<{ ok: boolean; order?: MpOrderRecord; error?: string; statusCode: number }> {
  const mp = getMercadoPagoConfig();
  if (!mp.configured || !mp.webhookSecret) {
    return { ok: false, statusCode: 503, error: "Mercado Pago ou segredo de webhook não configurado no servidor." };
  }
  if (!isMercadoPagoModeSafeForContext(mp.mode, mp.accessToken)) {
    return {
      ok: false,
      statusCode: 503,
      error: "Checkout bloqueado: configure MERCADOPAGO_MODE=sandbox em Deploy Previews e MERCADOPAGO_MODE=live em Production no Netlify.",
    };
  }
  if (params.billingType !== "one_time") {
    return { ok: false, statusCode: 400, error: "Assinaturas recorrentes estão temporariamente indisponíveis até a validação de cobranças e renovações." };
  }
  const serverCfg = getSupabaseServerConfig(params.bearerHeader);
  if (!serverCfg?.isServiceRole) {
    return { ok: false, statusCode: 503, error: "Credencial segura do servidor indisponível para criar pedidos." };
  }
  if (!params.tenantId || !/^[0-9a-f-]{36}$/i.test(params.tenantId)) {
    return { ok: false, statusCode: 400, error: "Conta/empresa inválida para iniciar o pagamento." };
  }
  const tenantOwnerRes = await fetch(
    `${serverCfg.url}/rest/v1/tenants?select=id,created_by&id=eq.${encodeURIComponent(params.tenantId)}&limit=1`,
    { headers: { apikey: serverCfg.apiKey, Authorization: serverCfg.bearer, Accept: "application/json" } }
  );
  if (!tenantOwnerRes.ok) {
    return { ok: false, statusCode: 503, error: "Não foi possível confirmar a titularidade da conta." };
  }
  const tenantOwnerRows: any[] = await tenantOwnerRes.json().catch(() => []);
  if (tenantOwnerRows.length === 0) {
    return { ok: false, statusCode: 404, error: "Empresa não encontrada." };
  }

  // O criador original continua válido em contas legadas; proprietários e admins
  // atuais também podem contratar, sem liberar compras para membros comuns.
  let canPurchaseForTenant = tenantOwnerRows[0]?.created_by === params.caller.id;
  if (!canPurchaseForTenant) {
    const membershipRes = await fetch(
      `${serverCfg.url}/rest/v1/tenant_memberships?select=role&tenant_id=eq.${encodeURIComponent(params.tenantId)}&user_id=eq.${encodeURIComponent(params.caller.id)}&role=in.(owner,admin)&limit=1`,
      { headers: { apikey: serverCfg.apiKey, Authorization: serverCfg.bearer, Accept: "application/json" } }
    );
    if (!membershipRes.ok) {
      return { ok: false, statusCode: 503, error: "Não foi possível confirmar a permissão de compra da conta." };
    }
    const memberships: any[] = await membershipRes.json().catch(() => []);
    canPurchaseForTenant = memberships.length > 0;
  }
  if (!canPurchaseForTenant) {
    return { ok: false, statusCode: 403, error: "Somente o proprietário ou administrador da empresa pode contratar um plano." };
  }

  const { totalAmount, planName } = await fetchAuthoritativePlanAmount(
    params.planId,
    params.periodDays,
    params.bearerHeader
  );

  const orderId = crypto.randomUUID();
  const nowIso = new Date().toISOString();
  const safeOrigin = sanitizeSafeOrigin(params.origin);
  const webhookUrl = `${safeOrigin}/api/mercadopago/webhook`;
  const returnBase = `${safeOrigin}/planos?mp_return=1&order_id=${encodeURIComponent(orderId)}`;
  const periodLabel = params.periodDays === 365 ? "anual (365 dias)" : "mensal (30 dias)";
  const itemTitle = `CardDigital GM · Plano ${planName} ${periodLabel}`;

  let checkoutUrl: string | null = null;
  let preferenceId: string | null = null;

  // Persist the order before creating the external preference. If the API times out,
  // the attempt remains visible and cannot become an untracked paid checkout.
  let order: MpOrderRecord = {
    id: orderId,
    user_id: params.caller.id,
    tenant_id: params.tenantId || null,
    user_email: params.caller.email,
    user_name: params.caller.fullName,
    whatsapp: sanitizeWhatsapp(params.whatsapp),
    plan_id: params.planId,
    plan_name: planName,
    period_days: params.periodDays,
    billing_type: params.billingType,
    amount: totalAmount,
    status: "pending",
    mp_preference_id: null,
    mp_preapproval_id: null,
    mp_payment_id: null,
    mp_status: "pending",
    mp_status_detail: "creating_preference",
    payment_method: null,
    checkout_url: null,
    activated_at: null,
    expires_at: null,
    admin_notified_created: true,
    admin_notified_approved: false,
    created_at: nowIso,
    updated_at: nowIso,
  };
  await upsertOrderRecord(order, params.bearerHeader);

  // Somente Checkout Pro avulso está habilitado nesta versão.
  const prefBody = {
    items: [
      {
        id: `${params.planId}_${params.periodDays}d`,
        title: itemTitle,
        description: `Acesso ao Plano ${planName} por ${params.periodDays} dias no aplicativo CardDigital GM`,
        quantity: 1,
        currency_id: "BRL",
        unit_price: totalAmount,
      },
    ],
    payer: {
      name: params.caller.fullName,
      email: params.caller.email,
    },
    external_reference: orderId,
    statement_descriptor: "CARDDIGITAL GM",
    payment_methods: {
      installments: 12,
    },
    notification_url: webhookUrl,
    back_urls: {
      success: `${returnBase}&mp_status=approved`,
      pending: `${returnBase}&mp_status=pending`,
      failure: `${returnBase}&mp_status=failure`,
    },
    auto_return: "approved",
    metadata: {
      order_id: orderId,
      plan_id: params.planId,
      period_days: params.periodDays,
      user_email: params.caller.email,
      user_id: params.caller.id,
      tenant_id: params.tenantId || "",
    },
  };

  const mpRes = await fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${mp.accessToken}`,
      "Content-Type": "application/json",
      "X-Idempotency-Key": orderId,
    },
    body: JSON.stringify(prefBody),
  });

  const mpJson: any = await mpRes.json().catch(() => ({}));
  if (!mpRes.ok || !mpJson?.init_point) {
    const mpErrMsg = String(
      mpJson?.message ||
      mpJson?.cause?.[0]?.description ||
      "Não foi possível criar o checkout no Mercado Pago."
    );
    // Retorna apenas metadados de diagnóstico da resposta do MP; nunca registra credenciais.
    const mpErrorCode = String(mpJson?.code || mpJson?.error || "").slice(0, 100);
    const mpBlockedBy = String(mpJson?.blocked_by || "").slice(0, 80);
    const mpDiagnostic = [
      `HTTP ${mpRes.status}`,
      mpErrorCode ? `código ${mpErrorCode}` : "",
      mpBlockedBy ? `bloqueio ${mpBlockedBy}` : "",
    ].filter(Boolean).join(" · ");
    order = {
      ...order,
      status: "cancelled",
      mp_status: "preference_creation_failed",
      mp_status_detail: mpErrMsg.slice(0, 500),
      updated_at: new Date().toISOString(),
    };
    await upsertOrderRecord(order, params.bearerHeader);
    return { ok: false, statusCode: 502, error: `Mercado Pago recusou o checkout (${mpDiagnostic}): ${mpErrMsg}` };
  }

  preferenceId = String(mpJson.id || "");
  // Mercado Pago indica usar init_point también em integrações de teste;
  // sandbox_init_point é um campo legado e não deve ser usado no fluxo atual.
  checkoutUrl = String(mpJson.init_point);
  order = {
    ...order,
    mp_preference_id: preferenceId,
    checkout_url: checkoutUrl,
    mp_status: "pending",
    mp_status_detail: "awaiting_payment",
    updated_at: new Date().toISOString(),
  };
  await upsertOrderRecord(order, params.bearerHeader);

  // Notifica o ADM Master que um usuário iniciou um checkout no Mercado Pago
  const formattedAmt = `R$ ${totalAmount.toFixed(2).replace(".", ",")}`;
  void sendSystemAndPushNotification({
    targetTenantId: MASTER_TENANT_ID,
    targetEmail: "gmedificacao@gmail.com",
    title: `Checkout Iniciado · Plano ${planName} 🛒`,
    message: `${order.user_name} (${order.user_email}) iniciou pagamento de ${formattedAmt} (${order.period_days}d · ${order.billing_type === "recurring" ? "Cartão Recorrente" : "Pix/Cartão"}) via Mercado Pago.`,
    url: "/admin/usuarios",
    createdBy: order.user_email,
    priority: "normal",
    bearerHeader: params.bearerHeader,
  });

  return { ok: true, statusCode: 200, order };
}

function mapPaymentMethodLabel(payment: any): string {
  const methodId = String(payment?.payment_method_id || "").toLowerCase();
  const typeId = String(payment?.payment_type_id || "").toLowerCase();
  if (methodId === "pix" || typeId === "bank_transfer") return "Pix";
  if (typeId === "credit_card") return `Cartão de Crédito${methodId ? ` (${methodId.toUpperCase()})` : ""}`;
  if (typeId === "debit_card") return `Cartão de Débito${methodId ? ` (${methodId.toUpperCase()})` : ""}`;
  if (typeId === "ticket" || methodId === "bolbradesco" || methodId === "pec") return "Boleto";
  if (typeId === "account_money") return "Saldo Mercado Pago";
  return methodId ? methodId.toUpperCase() : "Mercado Pago";
}

/**
 * Reconsulta o pedido diretamente na API do Mercado Pago e, se aprovado/autorizado,
 * ativa automaticamente o plano do usuário e notifica o ADM Master e o assinante.
 */
export async function verifyAndSyncMercadoPagoOrder(params: {
  orderId: string;
  paymentIdHint?: string | null;
  preapprovalIdHint?: string | null;
  bearerHeader?: string | null;
}): Promise<{
  ok: boolean;
  statusCode: number;
  order?: MpOrderRecord;
  approved?: boolean;
  message?: string;
  error?: string;
}> {
  const mp = getMercadoPagoConfig();
  if (!mp.configured || !isMercadoPagoModeSafeForContext(mp.mode, mp.accessToken)) {
    return {
      ok: false,
      statusCode: 503,
      error: "Verificação bloqueada: o ambiente do Mercado Pago não corresponde ao contexto deste deploy.",
    };
  }

  const order = await fetchOrderById(params.orderId, params.bearerHeader);
  if (!order) {
    return { ok: false, statusCode: 404, error: "Pedido não encontrado." };
  }

  let mpStatus = order.mp_status || "pending";
  let mpStatusDetail = order.mp_status_detail || null;
  let mpPaymentId = order.mp_payment_id || null;
  let mpPreapprovalId = order.mp_preapproval_id || null;
  let paymentMethod = order.payment_method || null;
  let nextStatus: MpOrderStatus = order.status;

  if (order.billing_type === "recurring" || params.preapprovalIdHint || order.mp_preapproval_id) {
    const preId = String(params.preapprovalIdHint || order.mp_preapproval_id || "").trim();
    if (preId) {
      const mpRes = await fetch(
        `https://api.mercadopago.com/preapproval/${encodeURIComponent(preId)}`,
        { headers: { Authorization: `Bearer ${mp.accessToken}` } }
      );
      if (mpRes.ok) {
        const preData: any = await mpRes.json().catch(() => ({}));
        if (String(preData.external_reference || "").trim() === order.id) {
          mpPreapprovalId = String(preData.id || preId);
          mpStatus = String(preData.status || "pending").toLowerCase();
          mpStatusDetail = String(preData.reason || "subscription");
          paymentMethod = "Assinatura Automática · Cartão";
          // "authorized" apenas autoriza a cobrança recorrente; não comprova pagamento.
          if (mpStatus === "authorized") {
            nextStatus = "pending";
          } else if (mpStatus === "cancelled") {
            nextStatus = "cancelled";
          }
        }
      }
    }
  }

  // Também consulta pagamentos associados por paymentIdHint ou external_reference
  {
    let matchedPayment: any = null;
    const paymentIdToCheck = String(params.paymentIdHint || order.mp_payment_id || "").trim();

    if (paymentIdToCheck && /^\d+$/.test(paymentIdToCheck)) {
      const payRes = await fetch(
        `https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentIdToCheck)}`,
        { headers: { Authorization: `Bearer ${mp.accessToken}` } }
      );
      if (payRes.ok) {
        const payData: any = await payRes.json().catch(() => null);
        if (payData && String(payData.external_reference || "") === order.id) {
          matchedPayment = payData;
        }
      }
    }

    if (!matchedPayment) {
      const searchRes = await fetch(
        `https://api.mercadopago.com/v1/payments/search?external_reference=${encodeURIComponent(order.id)}&sort=date_created&criteria=desc&limit=5`,
        { headers: { Authorization: `Bearer ${mp.accessToken}` } }
      );
      if (searchRes.ok) {
        const searchData: any = await searchRes.json().catch(() => null);
        const results: any[] = Array.isArray(searchData?.results) ? searchData.results : [];
        matchedPayment =
          results.find((p) =>
            String(p?.external_reference || "") === order.id &&
            String(p?.status || "").toLowerCase() === "approved"
          ) ||
          results.find((p) => String(p?.external_reference || "") === order.id) ||
          null;
      }
    }

    if (matchedPayment) {
      mpPaymentId = String(matchedPayment.id || "");
      mpStatus = String(matchedPayment.status || "pending").toLowerCase();
      mpStatusDetail = String(matchedPayment.status_detail || "");
      paymentMethod = mapPaymentMethodLabel(matchedPayment);

      const paidAmount = Number(matchedPayment.transaction_amount);
      const paidCurrency = String(matchedPayment.currency_id || "").toUpperCase();
      const amountMatches = Number.isFinite(paidAmount) &&
        Math.round(paidAmount * 100) === Math.round(Number(order.amount) * 100);
      if (mpStatus === "approved" && paidCurrency === "BRL" && amountMatches) {
        nextStatus = "approved";
      } else if (mpStatus === "approved") {
        return {
          ok: false,
          statusCode: 409,
          order,
          approved: false,
          error: "Pagamento aprovado pelo gateway, mas valor ou moeda não corresponde ao pedido.",
        };
      } else if (mpStatus === "rejected") {
        nextStatus = "rejected";
      } else if (mpStatus === "cancelled") {
        nextStatus = "cancelled";
      } else if (mpStatus === "refunded" || mpStatus === "charged_back") {
        nextStatus = "refunded";
      } else {
        nextStatus = "pending";
      }
    }
  }

  let activatedAt = order.activated_at;
  let expiresAt = order.expires_at;
  let shouldNotifyApproved = false;
  const shouldNotifyRefund = order.status === "approved" && nextStatus === "refunded";

  if (nextStatus === "approved" && !order.activated_at) {
    const activation = await activateUserSubscriptionServerSide(
      {
        ...order,
        mp_payment_id: mpPaymentId,
        mp_preapproval_id: mpPreapprovalId,
        payment_method: paymentMethod,
      },
      params.bearerHeader
    );
    activatedAt = activation.activatedAt;
    expiresAt = activation.expiresAt;
    shouldNotifyApproved = !order.admin_notified_approved;
  }

  const updatedOrder: MpOrderRecord = {
    ...order,
    status: nextStatus,
    mp_payment_id: mpPaymentId,
    mp_preapproval_id: mpPreapprovalId,
    mp_status: mpStatus,
    mp_status_detail: mpStatusDetail,
    payment_method: paymentMethod,
    activated_at: activatedAt,
    expires_at: expiresAt,
    admin_notified_approved: order.admin_notified_approved || shouldNotifyApproved,
    updated_at: new Date().toISOString(),
  };

  if (shouldNotifyRefund) {
    await revokeUserSubscriptionServerSide(updatedOrder);
  }

  await upsertOrderRecord(updatedOrder, params.bearerHeader);

  if (shouldNotifyRefund) {
    await sendSystemAndPushNotification({
      targetTenantId: MASTER_TENANT_ID,
      targetEmail: "gmedificacao@gmail.com",
      title: "Estorno/chargeback detectado · Mercado Pago",
      message: `O pagamento do pedido ${updatedOrder.id} (${updatedOrder.user_email}) foi estornado ou contestado. O pedido foi marcado como reembolsado; revise manualmente o acesso antes de qualquer nova liberação.`,
      url: "/admin/usuarios",
      createdBy: "mercadopago_webhook",
      priority: "critical",
      bearerHeader: params.bearerHeader,
    });
  }

  if (shouldNotifyApproved) {
    const formattedAmt = `R$ ${updatedOrder.amount.toFixed(2).replace(".", ",")}`;
    const expStr = expiresAt ? new Date(expiresAt).toLocaleDateString("pt-BR") : "";

    // 1. Alerta instantâneo + Push crítico para a conta ADM Master
    await sendSystemAndPushNotification({
      targetTenantId: MASTER_TENANT_ID,
      targetEmail: "gmedificacao@gmail.com",
      title: `Pagamento Aprovado · ${formattedAmt} 💰`,
      message: `${updatedOrder.user_name} (${updatedOrder.user_email}) assinou o Plano ${updatedOrder.plan_name} (${updatedOrder.period_days}d · ${updatedOrder.payment_method || "Mercado Pago"}). Acesso liberado automaticamente até ${expStr}.`,
      url: "/admin/usuarios",
      createdBy: "mercadopago_webhook",
      priority: "critical",
      bearerHeader: params.bearerHeader,
    });

    // 2. Confirmação automática para o assinante
    await sendSystemAndPushNotification({
      targetTenantId: updatedOrder.tenant_id,
      targetEmail: updatedOrder.user_email,
      title: `Plano ${updatedOrder.plan_name} Ativado! 🎉`,
      message: `Seu pagamento de ${formattedAmt} via Mercado Pago foi confirmado. Todos os recursos do Plano ${updatedOrder.plan_name} estão liberados até ${expStr}.`,
      url: "/planos",
      createdBy: "mercadopago_webhook",
      priority: "normal",
      bearerHeader: params.bearerHeader,
    });
  }

  return {
    ok: true,
    statusCode: 200,
    order: updatedOrder,
    approved: updatedOrder.status === "approved",
    message:
      updatedOrder.status === "approved"
        ? `Pagamento aprovado! Plano ${updatedOrder.plan_name} liberado com sucesso.`
        : updatedOrder.status === "rejected"
          ? "Pagamento recusado pelo Mercado Pago. Tente outro meio de pagamento."
          : updatedOrder.status === "cancelled"
            ? "Pagamento cancelado."
            : "Pagamento ainda pendente de confirmação no Mercado Pago. Se já pagou, aguarde alguns segundos e clique em Verificar aprovação.",
  };
}

/**
 * Valida assinatura HMAC-SHA256 oficial do Webhook Mercado Pago (quando MERCADOPAGO_WEBHOOK_SECRET está definido).
 */
export function verifyMercadoPagoWebhookSignature(params: {
  xSignature?: string | null;
  xRequestId?: string | null;
  dataId?: string | null;
}): boolean {
  const { webhookSecret } = getMercadoPagoConfig();
  if (!webhookSecret) {
    // Falha fechada: nunca aceitar webhook sem segredo configurado.
    return false;
  }

  const sigHeader = String(params.xSignature || "").trim();
  if (!sigHeader) return false;

  let ts = "";
  let v1 = "";
  for (const part of sigHeader.split(",")) {
    const [k, v] = part.split("=").map((s) => s.trim());
    if (k === "ts") ts = v || "";
    if (k === "v1") v1 = v || "";
  }
  if (!ts || !v1) return false;

  const manifestParts: string[] = [];
  if (params.dataId) manifestParts.push(`id:${String(params.dataId).toLowerCase()};`);
  if (params.xRequestId) manifestParts.push(`request-id:${params.xRequestId};`);
  manifestParts.push(`ts:${ts};`);
  const manifest = manifestParts.join("");

  const expected = crypto
    .createHmac("sha256", webhookSecret)
    .update(manifest)
    .digest("hex");

  try {
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(v1, "hex");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Processa o Webhook oficial enviado pelo Mercado Pago (payment / subscription_preapproval)
 */
export async function processMercadoPagoWebhook(params: {
  body: Record<string, any>;
  queryParams: URLSearchParams;
  xSignature?: string | null;
  xRequestId?: string | null;
}): Promise<{ ok: boolean; statusCode: number; detail: string }> {
  const mp = getMercadoPagoConfig();
  if (!mp.configured || !isMercadoPagoModeSafeForContext(mp.mode, mp.accessToken)) {
    return { ok: false, statusCode: 503, detail: "mercadopago_not_configured_or_mode_mismatch" };
  }

  const topic = String(
    params.body?.type ||
      params.body?.topic ||
      params.queryParams.get("type") ||
      params.queryParams.get("topic") ||
      ""
  )
    .trim()
    .toLowerCase();

  const dataId = String(
    params.body?.data?.id ||
      params.queryParams.get("data.id") ||
      params.queryParams.get("id") ||
      ""
  ).trim();

  if (!dataId) {
    return { ok: true, statusCode: 200, detail: "ignored_no_data_id" };
  }

  const validSig = verifyMercadoPagoWebhookSignature({
    xSignature: params.xSignature,
    xRequestId: params.xRequestId,
    dataId,
  });
  if (!validSig) {
    return { ok: false, statusCode: 401, detail: "invalid_webhook_signature" };
  }

  // 1. Evento de pagamento avulso / parcela (payment)
  if (topic === "payment" || (!topic && /^\d+$/.test(dataId))) {
    const payRes = await fetch(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`,
      { headers: { Authorization: `Bearer ${mp.accessToken}` } }
    );
    if (!payRes.ok) {
      // Falha transitória na consulta: responder 5xx para permitir nova tentativa do webhook.
      return { ok: false, statusCode: 503, detail: "payment_lookup_failed_retryable" };
    }
    const payData: any = await payRes.json().catch(() => null);
    const externalRef = String(payData?.external_reference || "").trim();
    if (!externalRef) {
      return { ok: true, statusCode: 200, detail: "no_external_reference" };
    }
    const syncResult = await verifyAndSyncMercadoPagoOrder({
      orderId: externalRef,
      paymentIdHint: dataId,
    });
    if (!syncResult.ok) {
      // Retorna erro transitório para o Mercado Pago tentar novamente.
      return {
        ok: false,
        statusCode: syncResult.statusCode >= 500 ? syncResult.statusCode : 500,
        detail: "payment_sync_failed",
      };
    }
    return { ok: true, statusCode: 200, detail: `processed_payment_${dataId}` };
  }

  // 2. Evento de assinatura recorrente (subscription_preapproval)
  if (topic === "subscription_preapproval" || topic === "preapproval") {
    const preRes = await fetch(
      `https://api.mercadopago.com/preapproval/${encodeURIComponent(dataId)}`,
      { headers: { Authorization: `Bearer ${mp.accessToken}` } }
    );
    if (!preRes.ok) {
      // Falha transitória na consulta: responder 5xx para permitir nova tentativa do webhook.
      return { ok: false, statusCode: 503, detail: "preapproval_lookup_failed_retryable" };
    }
    const preData: any = await preRes.json().catch(() => null);
    const externalRef = String(preData?.external_reference || "").trim();
    if (!externalRef) {
      return { ok: true, statusCode: 200, detail: "no_external_reference" };
    }
    const syncResult = await verifyAndSyncMercadoPagoOrder({
      orderId: externalRef,
      preapprovalIdHint: dataId,
    });
    if (!syncResult.ok) {
      return {
        ok: false,
        statusCode: syncResult.statusCode >= 500 ? syncResult.statusCode : 500,
        detail: "preapproval_sync_failed",
      };
    }
    return { ok: true, statusCode: 200, detail: `processed_preapproval_${dataId}` };
  }

  return { ok: true, statusCode: 200, detail: `ignored_topic_${topic || "unknown"}` };
}
