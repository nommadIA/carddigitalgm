/**
 * Netlify Functions v2 — Gateway Oficial Mercado Pago (CardDigital GM)
 * Roteado via netlify.toml:
 *   /api/mercadopago/* -> /.netlify/functions/mercadopago-api/api/mercadopago/:splat
 */
import {
  createMercadoPagoCheckout,
  fetchOrderById,
  getMercadoPagoConfig,
  listAllOrdersForAdmin,
  normalizeBillingType,
  normalizePeriodDays,
  normalizePlanId,
  processMercadoPagoWebhook,
  verifyAndSyncMercadoPagoOrder,
  verifySupabaseCaller,
} from "../../server/mercadoPagoCore";

function isTrustedOrigin(origin: string, reqHost: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.host.toLowerCase();
    const hostname = parsed.hostname.toLowerCase();
    if (reqHost && host === reqHost.toLowerCase()) return true;
    const appUrl = String(process.env.APP_URL || "").trim();
    if (appUrl) {
      try {
        if (new URL(appUrl).host.toLowerCase() === host) return true;
      } catch {}
    }
    return (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname.endsWith(".netlify.app") ||
      hostname.endsWith(".run.app")
    );
  } catch {
    return false;
  }
}

function corsHeaders(req: Request): Record<string, string> {
  const origin = (req.headers.get("origin") || "").trim();
  const reqHost = (() => {
    try {
      return new URL(req.url).host;
    } catch {
      return "";
    }
  })();
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
  if (origin && isTrustedOrigin(origin, reqHost)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
  }
  return headers;
}

function json(req: Request, payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(req),
    },
  });
}

async function readBodyJson(req: Request): Promise<Record<string, any>> {
  const text = await req.text();
  if (!text.trim()) return {};
  if (text.length > 128 * 1024) throw new Error("Payload muito grande.");
  const parsed = JSON.parse(text);
  return parsed && typeof parsed === "object" ? parsed : {};
}

export default async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }

  try {
    const url = new URL(req.url);
    const subPath = url.pathname
      .replace(/^\/\.netlify\/functions\/mercadopago-api/, "")
      .replace(/^\/api\/mercadopago/, "")
      .replace(/\/+$/, "") || "/";
    const authHeader = req.headers.get("authorization") || "";

    // 1. GET /api/mercadopago/status
    if (subPath === "/status" && req.method === "GET") {
      const cfg = getMercadoPagoConfig();
      const tokenConfigured = Boolean(cfg.accessToken);
      const modeConfigured = cfg.mode === "sandbox" || cfg.mode === "live";
      const supabaseUrlConfigured = Boolean(
        process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
      );
      const supabaseServiceRoleConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
      const context = String(process.env.MERCADOPAGO_DEPLOY_CONTEXT || process.env.CONTEXT || "").trim().toLowerCase();
      // Mercado Pago Checkout Pro test Access Tokens may also start with APP_USR-.
      // Validate the selected environment by deploy context + configured mode, not token prefix.
      const contextModeMatches =
        (context === "deploy-preview" && cfg.mode === "sandbox") ||
        (context === "production" && cfg.mode === "live");
      const checks = [
        ["MERCADOPAGO_ACCESS_TOKEN", tokenConfigured],
        ["MERCADOPAGO_MODE (sandbox ou live)", modeConfigured],
        ["MERCADOPAGO_MODE compatível com o contexto do deploy", contextModeMatches],
        ["MERCADOPAGO_WEBHOOK_SECRET", Boolean(cfg.webhookSecret)],
        ["SUPABASE_URL", supabaseUrlConfigured],
        ["SUPABASE_SERVICE_ROLE_KEY", supabaseServiceRoleConfigured],
      ] as const;
      const missing = checks.filter(([, configured]) => !configured).map(([name]) => name);
      return json(req, {
        ok: true,
        configured: missing.length === 0,
        mode: cfg.mode,
        context: context || "unknown",
        tokenConfigured,
        modeConfigured,
        contextModeMatches,
        webhookSecretConfigured: Boolean(cfg.webhookSecret),
        supabaseUrlConfigured,
        supabaseServiceRoleConfigured,
        missing,
      });
    }

    // 2. POST /api/mercadopago/create-checkout
    if (subPath === "/create-checkout" && req.method === "POST") {
      const caller = await verifySupabaseCaller(authHeader);
      if (!caller) {
        return json(
          req,
          { ok: false, error: "Sessão expirada. Faça login novamente para assinar." },
          401
        );
      }

      const body = await readBodyJson(req);
      const planId = normalizePlanId(body.planId);
      if (!planId) {
        return json(req, { ok: false, error: "Plano inválido selecionado." }, 400);
      }

      const periodDays = normalizePeriodDays(body.periodDays);
      const billingType = normalizeBillingType(body.billingType);
      const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim().slice(0, 120) : null;
      const origin = `${url.protocol}//${url.host}`;

      const result = await createMercadoPagoCheckout({
        caller,
        tenantId,
        planId,
        periodDays,
        billingType,
        whatsapp: body.whatsapp,
        origin,
        bearerHeader: authHeader,
      });

      return json(req, result, result.statusCode);
    }

    // 3. POST /api/mercadopago/verify-order
    if (subPath === "/verify-order" && req.method === "POST") {
      const caller = await verifySupabaseCaller(authHeader);
      if (!caller) {
        return json(
          req,
          { ok: false, error: "Autenticação obrigatória para verificar pagamento." },
          401
        );
      }

      const body = await readBodyJson(req);
      const orderId = String(body.orderId || "").trim();
      if (!orderId) {
        return json(req, { ok: false, error: "ID do pedido é obrigatório." }, 400);
      }

      const existing = await fetchOrderById(orderId, authHeader);
      if (!existing) {
        return json(req, { ok: false, error: "Pedido não encontrado." }, 404);
      }

      const isOwner =
        existing.user_email.toLowerCase() === caller.email.toLowerCase() ||
        (existing.user_id && existing.user_id === caller.id);
      if (!caller.isAdmin && !isOwner) {
        return json(req, { ok: false, error: "Sem permissão para consultar este pedido." }, 403);
      }

      const result = await verifyAndSyncMercadoPagoOrder({
        orderId,
        paymentIdHint: body.paymentId ? String(body.paymentId) : null,
        preapprovalIdHint: body.preapprovalId ? String(body.preapprovalId) : null,
        bearerHeader: authHeader,
      });

      return json(req, result, result.statusCode);
    }

    // 4. GET /api/mercadopago/orders (Exclusivo ADM Master)
    if (subPath === "/orders" && req.method === "GET") {
      const caller = await verifySupabaseCaller(authHeader);
      if (!caller || !caller.isAdmin) {
        return json(req, { ok: false, error: "Acesso restrito ao Administrador Master." }, 403);
      }

      const orders = await listAllOrdersForAdmin(authHeader);
      const cfg = getMercadoPagoConfig();
      return json(req, {
        ok: true,
        configured: cfg.configured,
        mode: cfg.mode,
        orders,
      });
    }

    // 5. POST /api/mercadopago/webhook
    if (subPath === "/webhook" && (req.method === "POST" || req.method === "GET")) {
      let body: Record<string, any> = {};
      let bodyParseFailed = false;
      if (req.method === "POST") {
        try {
          body = await readBodyJson(req);
        } catch {
          bodyParseFailed = true;
        }
      }
      const result = await processMercadoPagoWebhook({
        body,
        queryParams: url.searchParams,
        xSignature: req.headers.get("x-signature"),
        xRequestId: req.headers.get("x-request-id"),
      });
      // Diagnóstico sem dados sensíveis: nunca registrar assinatura, segredo,
      // token, ID do recurso ou conteúdo do pagamento.
      const webhookDiagnostic = {
        method: req.method,
        event_type: String(body?.type || body?.topic || url.searchParams.get("type") || url.searchParams.get("topic") || "unknown").slice(0, 80),
        has_query_data_id: url.searchParams.has("data.id") || url.searchParams.has("id"),
        has_body_data_id: Boolean(body?.data?.id),
        has_signature: Boolean(req.headers.get("x-signature")),
        has_request_id: Boolean(req.headers.get("x-request-id")),
        status_code: result.statusCode,
        detail: String(result.detail || "not_provided").slice(0, 180),
      };
      console.info("[MP webhook diagnostic]", JSON.stringify({
        ...webhookDiagnostic,
        bodyParseFailed,
      }));

      // Persiste somente diagnóstico técnico não sensível para auditoria via Supabase.
      // Não grava IDs de pagamento/pedido, assinatura, token, e-mail ou payload.
      try {
        const supabaseUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").replace(/\\/+$/, "");
        const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "");
        if (supabaseUrl && serviceKey) {
          await fetch(`${supabaseUrl}/rest/v1/mp_webhook_diagnostics`, {
            method: "POST",
            headers: {
              apikey: serviceKey,
              Authorization: `Bearer ${serviceKey}`,
              "Content-Type": "application/json",
              Prefer: "return=minimal",
            },
            body: JSON.stringify({
              method: webhookDiagnostic.method,
              event_type: webhookDiagnostic.event_type,
              status_code: webhookDiagnostic.status_code,
              detail: webhookDiagnostic.detail,
              has_query_data_id: webhookDiagnostic.has_query_data_id,
              has_body_data_id: webhookDiagnostic.has_body_data_id,
              has_signature: webhookDiagnostic.has_signature,
              has_request_id: webhookDiagnostic.has_request_id,
            }),
          });
        }
      } catch (diagnosticError) {
        console.warn("[MP webhook diagnostic persistence failed]", String(diagnosticError).slice(0, 120));
      }
      return json(req, result, result.statusCode);
    }

    return json(req, { ok: false, error: "Endpoint Mercado Pago não encontrado." }, 404);
  } catch (err: any) {
    return json(req, { ok: false, error: err?.message || "Erro interno no servidor." }, 500);
  }
};
