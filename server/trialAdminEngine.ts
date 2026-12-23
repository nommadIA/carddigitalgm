/**
 * Middleware Node/Vite para rotas /api/admin/trial/*
 * Montado em vite.config.ts (dev/preview) e server.ts (produção Node).
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  getUserTrialStatusForAdmin,
  listTrialAuditLogsForAdmin,
  manageUserTrialForAdmin,
  normalizeTrialAction,
  verifySupabaseCaller,
} from "./trialAdminCore.ts";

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

function readJsonBody(req: IncomingMessage, maxBytes = 32 * 1024): Promise<Record<string, any>> {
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

export function attachTrialAdminMiddlewares(server: {
  middlewares: {
    use: (
      prefix: string,
      handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void
    ) => void;
  };
}) {
  server.middlewares.use("/api/admin/trial", async (req, res, next) => {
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

      const caller = await verifySupabaseCaller(authHeader);
      if (!caller) {
        sendJson(res, 401, {
          ok: false,
          error: "Sessão inválida ou expirada. Faça login como administrador.",
        });
        return;
      }
      if (!caller.isAdmin) {
        sendJson(res, 403, {
          ok: false,
          error: "Acesso restrito a administradores autorizados.",
        });
        return;
      }

      // 1. GET /api/admin/trial/status?email=...
      if (subPath === "/status" && req.method === "GET") {
        const targetEmail = parsedUrl.searchParams.get("email") || "";
        const result = await getUserTrialStatusForAdmin({
          caller,
          targetEmail,
          bearerHeader: authHeader,
        });
        sendJson(res, result.statusCode, result);
        return;
      }

      // 2. GET /api/admin/trial/audit?email=...&limit=...
      if (subPath === "/audit" && req.method === "GET") {
        const targetEmail = parsedUrl.searchParams.get("email") || null;
        const limitParam = parsedUrl.searchParams.get("limit");
        const result = await listTrialAuditLogsForAdmin({
          caller,
          targetEmail,
          limit: limitParam ? Number(limitParam) : 50,
          bearerHeader: authHeader,
        });
        sendJson(res, result.statusCode, result);
        return;
      }

      // 3. POST /api/admin/trial/manage
      if (subPath === "/manage" && req.method === "POST") {
        const body = await readJsonBody(req);
        const action = normalizeTrialAction(body.action);
        if (!action) {
          sendJson(res, 400, { ok: false, error: "Ação de período de teste inválida." });
          return;
        }

        const result = await manageUserTrialForAdmin({
          caller,
          targetEmail: String(body.targetEmail || ""),
          targetName: body.targetName ? String(body.targetName) : null,
          targetUserId: body.targetUserId ? String(body.targetUserId) : null,
          targetTenantId: body.targetTenantId ? String(body.targetTenantId) : null,
          action,
          days: body.days === undefined || body.days === null ? null : Number(body.days),
          reason: String(body.reason || ""),
          bearerHeader: authHeader,
        });
        sendJson(res, result.statusCode, result);
        return;
      }

      next();
    } catch (err: any) {
      sendJson(res, 500, {
        ok: false,
        error: err?.message || "Erro interno no gerenciamento de período de teste.",
      });
    }
  });
}
