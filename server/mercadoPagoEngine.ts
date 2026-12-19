/**
 * Middleware Node/Vite para rotas /api/mercadopago/*
 * Montado em vite.config.ts (dev/preview) e server.ts (produção Node).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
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
} from "./mercadoPagoCore.ts";

function sendJson(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function isTrustedOrigin(origin: string, reqHost: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.host.toLowerCase();
    const hostname = parsed.hostname.toLowerCase();
    const cleanReqHost = reqHost.toLowerCase();
    if (cleanReqHost && host === cleanReqHost) return true;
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

function setCors(req: IncomingMessage, res: ServerResponse) {
  const origin = String(req.headers.origin || "").trim();
  const reqHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim();
  if (origin && isTrustedOrigin(origin, reqHost)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function readJsonBody(req: IncomingMessage, maxBytes = 64 * 1024): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    let raw = "";
    let size = 0;
    req.on("data", (chunk) => {
      size += Buffer.byteLength(chunk);
      if (size > maxBytes) {
        req.destroy();
        reject(new Error("Payload muito grande."));
        return;
      }
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === "object" ? parsed : {});
      } catch {
        reject(new Error("JSON inválido."));
      }
    });
    req.on("error", reject);
  });
}

function getRequestOrigin(req: IncomingMessage): string {
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000")
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

export function attachMercadoPagoMiddlewares(server: {
  middlewares: {
    use: (
      prefix: string,
      handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void
    ) => void;
  };
}) {
  server.middlewares.use("/api/mercadopago", async (req, res, next) => {
    setCors(req, res);
    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    try {
      const parsedUrl = new URL(req.url || "/", "http://localhost");
      const subPath = parsedUrl.pathname.replace(/\/+$/, "") || "/";
      const authHeader = String(req.headers.authorization || "");

      // 1. GET /api/mercadopago/status
      if (subPath === "/status" && req.method === "GET") {
        const cfg = getMercadoPagoConfig();
        sendJson(res, 200, {
          ok: true,
          configured: cfg.configured,
          mode: cfg.mode,
          webhookSecretConfigured: Boolean(cfg.webhookSecret),
        });
        return;
      }

      // 2. POST /api/mercadopago/create-checkout
      if (subPath === "/create-checkout" && req.method === "POST") {
        const caller = await verifySupabaseCaller(authHeader);
        if (!caller) {
          sendJson(res, 401, { ok: false, error: "Sessão expirada. Faça login novamente para assinar." });
          return;
        }

        const body = await readJsonBody(req);
        const planId = normalizePlanId(body.planId);
        if (!planId) {
          sendJson(res, 400, { ok: false, error: "Plano inválido selecionado." });
          return;
        }

        const periodDays = normalizePeriodDays(body.periodDays);
        const billingType = normalizeBillingType(body.billingType);
        const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim().slice(0, 120) : null;
        const origin = getRequestOrigin(req);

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

        sendJson(res, result.statusCode, result);
        return;
      }

      // 3. POST /api/mercadopago/verify-order
      if (subPath === "/verify-order" && req.method === "POST") {
        const caller = await verifySupabaseCaller(authHeader);
        if (!caller) {
          sendJson(res, 401, { ok: false, error: "Autenticação obrigatória para verificar pagamento." });
          return;
        }

        const body = await readJsonBody(req);
        const orderId = String(body.orderId || "").trim();
        if (!orderId) {
          sendJson(res, 400, { ok: false, error: "ID do pedido é obrigatório." });
          return;
        }

        const existing = await fetchOrderById(orderId, authHeader);
        if (!existing) {
          sendJson(res, 404, { ok: false, error: "Pedido não encontrado." });
          return;
        }

        const isOwner =
          existing.user_email.toLowerCase() === caller.email.toLowerCase() ||
          (existing.user_id && existing.user_id === caller.id);
        if (!caller.isAdmin && !isOwner) {
          sendJson(res, 403, { ok: false, error: "Sem permissão para consultar este pedido." });
          return;
        }

        const result = await verifyAndSyncMercadoPagoOrder({
          orderId,
          paymentIdHint: body.paymentId ? String(body.paymentId) : null,
          preapprovalIdHint: body.preapprovalId ? String(body.preapprovalId) : null,
          bearerHeader: authHeader,
        });

        sendJson(res, result.statusCode, result);
        return;
      }

      // 4. GET /api/mercadopago/orders (Exclusivo ADM Master)
      if (subPath === "/orders" && req.method === "GET") {
        const caller = await verifySupabaseCaller(authHeader);
        if (!caller || !caller.isAdmin) {
          sendJson(res, 403, { ok: false, error: "Acesso restrito ao Administrador Master." });
          return;
        }

        const orders = await listAllOrdersForAdmin(authHeader);
        const cfg = getMercadoPagoConfig();
        sendJson(res, 200, {
          ok: true,
          configured: cfg.configured,
          mode: cfg.mode,
          orders,
        });
        return;
      }

      // 5. POST /api/mercadopago/webhook (Mercado Pago server-to-server)
      if (subPath === "/webhook" && (req.method === "POST" || req.method === "GET")) {
        const body = req.method === "POST" ? await readJsonBody(req, 128 * 1024).catch(() => ({})) : {};
        const result = await processMercadoPagoWebhook({
          body,
          queryParams: parsedUrl.searchParams,
          xSignature: String(req.headers["x-signature"] || ""),
          xRequestId: String(req.headers["x-request-id"] || ""),
        });
        sendJson(res, result.statusCode, result);
        return;
      }

      next();
    } catch (err: any) {
      sendJson(res, 500, { ok: false, error: err?.message || "Erro interno no motor Mercado Pago." });
    }
  });
}
