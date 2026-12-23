/**
 * Netlify Functions v2 — Gerenciamento Administrativo de Período de Teste (CardDigital GM)
 * Roteado via netlify.toml:
 *   /api/admin/trial/* -> /.netlify/functions/admin-trial-api/api/admin/trial/:splat
 */
import {
  getUserTrialStatusForAdmin,
  listTrialAuditLogsForAdmin,
  manageUserTrialForAdmin,
  normalizeTrialAction,
  verifySupabaseCaller,
} from "../../server/trialAdminCore";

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
  if (text.length > 32 * 1024) throw new Error("Payload muito grande.");
  const parsed = JSON.parse(text);
  return parsed && typeof parsed === "object" ? parsed : {};
}

export default async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }

  try {
    const url = new URL(req.url);
    const subPath =
      url.pathname
        .replace(/^\/\.netlify\/functions\/admin-trial-api/, "")
        .replace(/^\/api\/admin\/trial/, "")
        .replace(/\/+$/, "") || "/";
    const authHeader = req.headers.get("authorization") || "";

    const caller = await verifySupabaseCaller(authHeader);
    if (!caller) {
      return json(
        req,
        { ok: false, error: "Sessão inválida ou expirada. Faça login como administrador." },
        401
      );
    }
    if (!caller.isAdmin) {
      return json(
        req,
        { ok: false, error: "Acesso restrito a administradores autorizados." },
        403
      );
    }

    if (subPath === "/status" && req.method === "GET") {
      const targetEmail = url.searchParams.get("email") || "";
      const result = await getUserTrialStatusForAdmin({
        caller,
        targetEmail,
        bearerHeader: authHeader,
      });
      return json(req, result, result.statusCode);
    }

    if (subPath === "/audit" && req.method === "GET") {
      const targetEmail = url.searchParams.get("email") || null;
      const limitParam = url.searchParams.get("limit");
      const result = await listTrialAuditLogsForAdmin({
        caller,
        targetEmail,
        limit: limitParam ? Number(limitParam) : 50,
        bearerHeader: authHeader,
      });
      return json(req, result, result.statusCode);
    }

    if (subPath === "/manage" && req.method === "POST") {
      const body = await readBodyJson(req);
      const action = normalizeTrialAction(body.action);
      if (!action) {
        return json(req, { ok: false, error: "Ação de período de teste inválida." }, 400);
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
      return json(req, result, result.statusCode);
    }

    return json(req, { ok: false, error: "Endpoint administrativo não encontrado." }, 404);
  } catch (err: any) {
    return json(
      req,
      { ok: false, error: err?.message || "Erro interno no gerenciamento de período de teste." },
      500
    );
  }
};
