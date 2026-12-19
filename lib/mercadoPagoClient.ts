/**
 * Cliente Frontend da Integração Mercado Pago — CardDigital GM
 * Comunica-se exclusivamente com os endpoints seguros do servidor (/api/mercadopago/*),
 * enviando o JWT da sessão ativa do Supabase para validação no backend.
 */
import { supabase } from "./supabase";
import type { PlanId } from "./subscriptionPlans";

export type MpCheckoutPlanId = "basico" | "intermediario" | "avancado";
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
  plan_id: MpCheckoutPlanId;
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

export interface MpStatusResponse {
  ok: boolean;
  configured: boolean;
  mode: "live" | "sandbox" | "unconfigured";
  webhookSecretConfigured?: boolean;
  supabaseUrlConfigured?: boolean;
  supabaseServiceRoleConfigured?: boolean;
  missing?: string[];
}

export interface CreateCheckoutResponse {
  ok: boolean;
  order?: MpOrderRecord;
  error?: string;
}

export interface VerifyOrderResponse {
  ok: boolean;
  order?: MpOrderRecord;
  approved?: boolean;
  message?: string;
  error?: string;
}

export interface AdminOrdersResponse {
  ok: boolean;
  configured: boolean;
  mode: "live" | "sandbox" | "unconfigured";
  orders: MpOrderRecord[];
  error?: string;
}

const ANNUAL_DISCOUNT_RATE = 0.16; // 16% OFF no plano anual (365 dias)

export function calculatePeriodAmount(monthlyPrice: number, periodDays: MpPeriodDays): number {
  const safeMonthly = Number.isFinite(monthlyPrice) && monthlyPrice > 0 ? monthlyPrice : 0;
  if (periodDays === 365) {
    return Math.round(safeMonthly * 12 * (1 - ANNUAL_DISCOUNT_RATE) * 100) / 100;
  }
  return Math.round(safeMonthly * 100) / 100;
}

export function calculateAnnualSavings(monthlyPrice: number): number {
  const fullYear = monthlyPrice * 12;
  const discounted = calculatePeriodAmount(monthlyPrice, 365);
  return Math.max(0, Math.round((fullYear - discounted) * 100) / 100);
}

export function formatCurrencyBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `R$ ${safe.toFixed(2).replace(".", ",")}`;
}

export function formatWhatsappInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 11);
  if (digits.length === 0) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7, 11)}`;
}

/**
 * Valida se uma URL de checkout pertence legitimamente aos domínios oficiais do Mercado Pago
 * antes de renderizar links ou redirecionar o usuário.
 */
export function isSafeMercadoPagoUrl(rawUrl?: string | null): boolean {
  if (!rawUrl || typeof rawUrl !== "string") return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    const allowedSuffixes = [
      "mercadopago.com.br",
      "mercadopago.com",
      "mercadopago.com.ar",
      "mercadopago.com.mx",
      "mercadopago.com.co",
      "mercadopago.cl",
      "mercadopago.com.pe",
      "mercadopago.com.uy",
      "mercadolibre.com",
      "mpago.la",
    ];
    return allowedSuffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch {
    return false;
  }
}

export function toCheckoutPlanId(planId: PlanId): MpCheckoutPlanId {
  if (planId === "basico" || planId === "intermediario" || planId === "avancado") {
    return planId;
  }
  return "intermediario";
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Sessão ausente será tratada pelo servidor (401)
  }
  return headers;
}

export async function getMercadoPagoStatus(): Promise<MpStatusResponse> {
  try {
    const res = await fetch("/api/mercadopago/status", {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return { ok: false, configured: false, mode: "unconfigured" };
    }
    return {
      ok: Boolean(data.ok),
      configured: Boolean(data.configured),
      mode: data.mode === "live" || data.mode === "sandbox" ? data.mode : "unconfigured",
      webhookSecretConfigured: Boolean(data.webhookSecretConfigured),
      supabaseUrlConfigured: Boolean(data.supabaseUrlConfigured),
      supabaseServiceRoleConfigured: Boolean(data.supabaseServiceRoleConfigured),
      missing: Array.isArray(data.missing) ? data.missing.map(String) : [],
    };
  } catch {
    return { ok: false, configured: false, mode: "unconfigured" };
  }
}

export async function createMercadoPagoOrder(params: {
  planId: MpCheckoutPlanId;
  periodDays: MpPeriodDays;
  billingType: MpBillingType;
  whatsapp?: string;
  tenantId?: string | null;
}): Promise<CreateCheckoutResponse> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch("/api/mercadopago/create-checkout", {
      method: "POST",
      headers,
      body: JSON.stringify({
        planId: params.planId,
        periodDays: params.periodDays,
        billingType: params.billingType,
        whatsapp: params.whatsapp || "",
        tenantId: params.tenantId || null,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || "Não foi possível gerar o pagamento no Mercado Pago.",
      };
    }
    return {
      ok: true,
      order: data.order as MpOrderRecord,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || "Erro de conexão com o servidor de pagamentos.",
    };
  }
}

export async function verifyMercadoPagoOrder(params: {
  orderId: string;
  paymentId?: string | null;
  preapprovalId?: string | null;
}): Promise<VerifyOrderResponse> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch("/api/mercadopago/verify-order", {
      method: "POST",
      headers,
      body: JSON.stringify({
        orderId: params.orderId,
        paymentId: params.paymentId || undefined,
        preapprovalId: params.preapprovalId || undefined,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || "Não foi possível verificar o status do pedido.",
      };
    }
    return {
      ok: true,
      order: data.order as MpOrderRecord | undefined,
      approved: Boolean(data.approved),
      message: data.message,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || "Falha de conexão ao verificar pagamento.",
    };
  }
}

export async function fetchAdminMercadoPagoOrders(): Promise<AdminOrdersResponse> {
  try {
    const headers = await getAuthHeaders();
    const res = await fetch("/api/mercadopago/orders", {
      method: "GET",
      headers,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        configured: false,
        mode: "unconfigured",
        orders: [],
        error: data?.error || "Não foi possível carregar os pagamentos do Mercado Pago.",
      };
    }
    return {
      ok: true,
      configured: Boolean(data.configured),
      mode: data.mode === "live" || data.mode === "sandbox" ? data.mode : "unconfigured",
      orders: Array.isArray(data.orders) ? (data.orders as MpOrderRecord[]) : [],
    };
  } catch (err: any) {
    return {
      ok: false,
      configured: false,
      mode: "unconfigured",
      orders: [],
      error: err?.message || "Erro de rede ao consultar histórico Mercado Pago.",
    };
  }
}
