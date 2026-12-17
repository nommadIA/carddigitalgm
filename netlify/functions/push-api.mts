/**
 * Netlify Functions v2 — Motor Web Push Real (Camada 3 · App 100% Fechado)
 * Roteado via netlify.toml: /api/push/* -> /.netlify/functions/push-api/api/push/:splat
 *
 * Endpoints suportados:
 *  - GET    /api/push/vapid-public-key
 *  - POST   /api/push/subscribe
 *  - POST   /api/push/unsubscribe  (e DELETE)
 *  - POST   /api/push/sync-reminders
 *  - POST   /api/push/send-test
 *  - POST   /api/push/dispatch
 *  - POST   /api/push/cron-run
 */
import webpush from "web-push";
import {
  evaluateDueRemindersForTimezone,
  normalizePushUrl,
  pruneFiredKeys,
} from "../../server/pushReminderEvaluator";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Cron-Secret",
};

function json(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...CORS_HEADERS,
    },
  });
}

function getEnv(name: string): string {
  return String(process.env[name] || "").trim();
}

let vapidInitialized = false;
function getVapidConfig(): {
  publicKey: string;
  privateKey: string;
  subject: string;
  configured: boolean;
} {
  const publicKey = getEnv("VAPID_PUBLIC_KEY") || getEnv("VITE_VAPID_PUBLIC_KEY");
  const privateKey = getEnv("VAPID_PRIVATE_KEY");
  const subject = getEnv("VAPID_SUBJECT") || "mailto:suporte@carddigitalgm.com.br";
  const configured = Boolean(publicKey && privateKey);

  if (configured && !vapidInitialized) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      vapidInitialized = true;
    } catch (err) {
      console.warn("[Netlify Push] VAPID config error:", (err as Error)?.message || err);
    }
  }

  return { publicKey, privateKey, subject, configured };
}

function getSupabaseConfig(req?: Request): {
  url: string;
  apiKey: string;
  bearer: string;
  isServiceRole: boolean;
} | null {
  const url = (getEnv("SUPABASE_URL") || getEnv("VITE_SUPABASE_URL")).replace(/\/+$/, "");
  const serviceKey = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = getEnv("SUPABASE_ANON_KEY") || getEnv("VITE_SUPABASE_ANON_KEY");
  const reqAuth = req?.headers?.get("authorization")?.trim() || "";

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
    return {
      url,
      apiKey: anonKey,
      bearer: reqAuth.startsWith("Bearer ") ? reqAuth : `Bearer ${anonKey}`,
      isServiceRole: false,
    };
  }
  return null;
}

function isValidPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string") return false;
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.endsWith(".local") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isValidBase64Key(val: unknown): val is string {
  return typeof val === "string" && val.trim().length >= 16 && val.trim().length <= 512;
}

function sanitizeShortText(val: unknown, fallback: string, maxLen = 220): string {
  if (typeof val !== "string") return fallback;
  const cleaned = val.replace(/[\u0000-\u001F\u007F]/g, " ").trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

async function readBodyJson(req: Request): Promise<Record<string, any>> {
  const text = await req.text();
  if (!text.trim()) return {};
  if (text.length > 256 * 1024) throw new Error("Payload muito grande.");
  const parsed = JSON.parse(text);
  return parsed && typeof parsed === "object" ? parsed : {};
}

interface SubRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  user_id?: string | null;
  tenant_id?: string | null;
  user_email?: string | null;
  timezone?: string | null;
  platform?: string | null;
  reminders_json?: unknown;
  fired_keys_json?: unknown;
  muted?: boolean | null;
}

async function fetchSupabaseSubs(
  filters: { userId?: string; tenantId?: string; userEmail?: string; endpoint?: string },
  req?: Request
): Promise<SubRow[]> {
  const cfg = getSupabaseConfig(req);
  if (!cfg) return [];

  if (filters.endpoint) {
    const u = `${cfg.url}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth,user_id,tenant_id,timezone,platform&active=eq.true&endpoint=eq.${encodeURIComponent(filters.endpoint)}&limit=5`;
    const res = await fetch(u, {
      headers: { apikey: cfg.apiKey, Authorization: cfg.bearer, Accept: "application/json" },
    }).catch(() => null);
    if (!res || !res.ok) return [];
    const rows = (await res.json().catch(() => [])) as SubRow[];
    return Array.isArray(rows) ? rows.filter((r) => isValidPushEndpoint(r.endpoint) && isValidBase64Key(r.p256dh) && isValidBase64Key(r.auth)) : [];
  }

  const orParts: string[] = [];
  if (filters.userId && /^[0-9a-f-]{36}$/i.test(filters.userId)) {
    orParts.push(`user_id.eq.${filters.userId}`);
  }
  if (filters.tenantId && /^[0-9a-f-]{36}$/i.test(filters.tenantId)) {
    orParts.push(`tenant_id.eq.${filters.tenantId}`);
  }
  if (filters.userEmail && filters.userEmail.includes("@")) {
    orParts.push(`user_email.ilike.${encodeURIComponent(filters.userEmail.toLowerCase())}`);
  }
  if (orParts.length === 0) return [];

  const q = `${cfg.url}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth,user_id,tenant_id,user_email,timezone,platform&active=eq.true&or=(${orParts.join(",")})&limit=200`;
  const res = await fetch(q, {
    headers: { apikey: cfg.apiKey, Authorization: cfg.bearer, Accept: "application/json" },
  }).catch(() => null);

  if (res && res.ok) {
    const rows = (await res.json().catch(() => [])) as SubRow[];
    return Array.isArray(rows) ? rows.filter((r) => isValidPushEndpoint(r.endpoint) && isValidBase64Key(r.p256dh) && isValidBase64Key(r.auth)) : [];
  }

  // Fallback se a coluna user_email ainda não foi adicionada no Supabase
  const fallbackOr = orParts.filter((p) => !p.startsWith("user_email."));
  if (fallbackOr.length === 0) return [];
  const fb = `${cfg.url}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth,user_id,tenant_id,timezone,platform&active=eq.true&or=(${fallbackOr.join(",")})&limit=200`;
  const fbRes = await fetch(fb, {
    headers: { apikey: cfg.apiKey, Authorization: cfg.bearer, Accept: "application/json" },
  }).catch(() => null);
  if (!fbRes || !fbRes.ok) return [];
  const rows = (await fbRes.json().catch(() => [])) as SubRow[];
  return Array.isArray(rows) ? rows.filter((r) => isValidPushEndpoint(r.endpoint) && isValidBase64Key(r.p256dh) && isValidBase64Key(r.auth)) : [];
}

async function deleteEndpointSupabase(endpoint: string, req?: Request): Promise<void> {
  const cfg = getSupabaseConfig(req);
  if (!cfg || !endpoint) return;
  await fetch(
    `${cfg.url}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
    {
      method: "DELETE",
      headers: {
        apikey: cfg.apiKey,
        Authorization: cfg.bearer,
        Prefer: "return=minimal",
      },
    }
  ).catch(() => {});
}

async function sendWebPush(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: Record<string, unknown>,
  priority: "normal" | "critical",
  req?: Request
): Promise<{ ok: boolean; statusCode: number; error?: string }> {
  const vapid = getVapidConfig();
  if (!vapid.configured) {
    return {
      ok: false,
      statusCode: 503,
      error: "Chaves VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY não configuradas no Netlify.",
    };
  }

  try {
    await webpush.sendNotification(
      {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      JSON.stringify(payload),
      {
        TTL: priority === "critical" ? 3600 : 86400,
        urgency: priority === "critical" ? "high" : "normal",
      }
    );
    return { ok: true, statusCode: 201 };
  } catch (err: any) {
    const statusCode = Number(err?.statusCode || 0);
    if (statusCode === 404 || statusCode === 410) {
      await deleteEndpointSupabase(sub.endpoint, req);
    }
    return {
      ok: false,
      statusCode,
      error: err?.body || err?.message || "Erro ao enviar Web Push",
    };
  }
}

export async function runScheduledPushSweep(req?: Request): Promise<{
  ok: boolean;
  checked: number;
  sent: number;
  failed: number;
  reason?: string;
}> {
  const vapid = getVapidConfig();
  if (!vapid.configured) {
    return { ok: false, checked: 0, sent: 0, failed: 0, reason: "missing_vapid_env" };
  }

  const cfg = getSupabaseConfig(req);
  if (!cfg) {
    return { ok: false, checked: 0, sent: 0, failed: 0, reason: "missing_supabase_config" };
  }

  const url = `${cfg.url}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth,timezone,reminders_json,fired_keys_json,muted&active=eq.true&reminders_json=not.is.null&limit=500`;
  const res = await fetch(url, {
    headers: { apikey: cfg.apiKey, Authorization: cfg.bearer, Accept: "application/json" },
  }).catch(() => null);

  if (!res || !res.ok) {
    return { ok: false, checked: 0, sent: 0, failed: 0, reason: "supabase_query_failed" };
  }

  const rows = (await res.json().catch(() => [])) as SubRow[];
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: true, checked: 0, sent: 0, failed: 0 };
  }

  const nowMs = Date.now();
  let sent = 0;
  let failed = 0;

  for (const row of rows) {
    if (!isValidPushEndpoint(row.endpoint) || !isValidBase64Key(row.p256dh) || !isValidBase64Key(row.auth)) {
      continue;
    }

    const tz = row.timezone || "America/Sao_Paulo";
    const { due, nextFiredKeys } = evaluateDueRemindersForTimezone(
      row.reminders_json,
      row.fired_keys_json,
      tz,
      nowMs
    );

    if (due.length === 0) continue;

    let anyDelivered = false;
    for (const notif of due) {
      const pushResult = await sendWebPush(
        { endpoint: row.endpoint, p256dh: row.p256dh, auth: row.auth },
        {
          ...notif,
          silent: Boolean(row.muted) && !notif.critical,
          timestamp: nowMs,
        },
        notif.priority,
        req
      );
      if (pushResult.ok) {
        sent++;
        anyDelivered = true;
      } else {
        failed++;
      }
    }

    if (anyDelivered) {
      await fetch(
        `${cfg.url}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(row.endpoint)}`,
        {
          method: "PATCH",
          headers: {
            apikey: cfg.apiKey,
            Authorization: cfg.bearer,
            "Content-Type": "application/json",
            Prefer: "return=minimal",
          },
          body: JSON.stringify({
            fired_keys_json: nextFiredKeys,
            last_cron_check_at: new Date(nowMs).toISOString(),
          }),
        }
      ).catch(() => {});
    }
  }

  return { ok: true, checked: rows.length, sent, failed };
}

export default async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const path = url.pathname
    .replace(/^\/\.netlify\/functions\/push-api/, "")
    .replace(/\/+$/, "");

  // 1. GET /api/push/vapid-public-key
  if (path === "/api/push/vapid-public-key" || path === "/vapid-public-key") {
    if (req.method !== "GET") return json({ ok: false, error: "Method Not Allowed" }, 405);
    const vapid = getVapidConfig();
    return json({
      ok: vapid.configured,
      publicKey: vapid.publicKey,
      persistent: vapid.configured,
      ...(vapid.configured
        ? {}
        : {
            warning:
              "Configure VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY nas variáveis de ambiente do Netlify para Web Push com app fechado.",
          }),
    });
  }

  // 2. POST /api/push/subscribe
  if (path === "/api/push/subscribe" || path === "/subscribe") {
    if (req.method !== "POST") return json({ ok: false, error: "Method Not Allowed" }, 405);
    try {
      const body = await readBodyJson(req);
      const endpoint = body.endpoint || body.subscription?.endpoint;
      const p256dh = body.p256dh || body.keys?.p256dh || body.subscription?.keys?.p256dh;
      const auth = body.auth || body.keys?.auth || body.subscription?.keys?.auth;

      if (!isValidPushEndpoint(endpoint) || !isValidBase64Key(p256dh) || !isValidBase64Key(auth)) {
        return json(
          { ok: false, error: "Assinatura Web Push inválida (endpoint HTTPS, p256dh e auth são obrigatórios)." },
          400
        );
      }

      const cfg = getSupabaseConfig(req);
      const vapid = getVapidConfig();
      const userId = typeof body.userId === "string" && body.userId.trim() ? body.userId.trim().slice(0, 128) : null;

      if (cfg && userId) {
        const row: Record<string, unknown> = {
          endpoint: endpoint.trim(),
          p256dh: p256dh.trim(),
          auth: auth.trim(),
          user_id: userId,
          tenant_id: typeof body.tenantId === "string" && body.tenantId.trim() ? body.tenantId.trim().slice(0, 128) : null,
          user_email:
            typeof body.userEmail === "string" && body.userEmail.trim()
              ? body.userEmail.trim().toLowerCase().slice(0, 160)
              : null,
          timezone: sanitizeShortText(body.timezone, "America/Sao_Paulo", 80),
          platform: sanitizeShortText(body.platform, "web", 40),
          user_agent: sanitizeShortText(body.userAgent || req.headers.get("user-agent"), "unknown", 280),
          vapid_public_key: vapid.publicKey || null,
          active: true,
          updated_at: new Date().toISOString(),
        };

        const res = await fetch(`${cfg.url}/rest/v1/push_subscriptions?on_conflict=endpoint`, {
          method: "POST",
          headers: {
            apikey: cfg.apiKey,
            Authorization: cfg.bearer,
            "Content-Type": "application/json",
            Prefer: "resolution=merge-duplicates,return=minimal",
          },
          body: JSON.stringify(row),
        });

        if (!res.ok) {
          delete row.user_email;
          await fetch(`${cfg.url}/rest/v1/push_subscriptions?on_conflict=endpoint`, {
            method: "POST",
            headers: {
              apikey: cfg.apiKey,
              Authorization: cfg.bearer,
              "Content-Type": "application/json",
              Prefer: "resolution=merge-duplicates,return=minimal",
            },
            body: JSON.stringify(row),
          }).catch(() => {});
        }
      }

      return json({ ok: true, platform: sanitizeShortText(body.platform, "web", 40) });
    } catch (err: any) {
      return json({ ok: false, error: err?.message || "Falha ao registrar assinatura Push." }, 400);
    }
  }

  // 3. POST|DELETE /api/push/unsubscribe
  if (path === "/api/push/unsubscribe" || path === "/unsubscribe") {
    if (req.method !== "POST" && req.method !== "DELETE") {
      return json({ ok: false, error: "Method Not Allowed" }, 405);
    }
    try {
      const body = await readBodyJson(req);
      const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
      if (!endpoint) return json({ ok: false, error: "Endpoint obrigatório." }, 400);
      await deleteEndpointSupabase(endpoint, req);
      return json({ ok: true, deleted: true });
    } catch (err: any) {
      return json({ ok: false, error: err?.message || "Falha ao remover assinatura." }, 400);
    }
  }

  // 4. POST /api/push/sync-reminders (Alimenta o Cron de app 100% fechado!)
  if (path === "/api/push/sync-reminders" || path === "/sync-reminders") {
    if (req.method !== "POST") return json({ ok: false, error: "Method Not Allowed" }, 405);
    try {
      const body = await readBodyJson(req);
      const cfg = getSupabaseConfig(req);
      if (!cfg) return json({ ok: true, synced: false, reason: "no_supabase" });

      const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
      const userId = typeof body.userId === "string" ? body.userId.trim() : "";
      if (!endpoint && !userId) {
        return json({ ok: false, error: "endpoint ou userId obrigatório." }, 400);
      }

      const reminders = Array.isArray(body.reminders) ? body.reminders.slice(0, 150) : [];
      const firedKeys = pruneFiredKeys(body.firedKeys || {});
      const timezone = sanitizeShortText(body.timezone, "America/Sao_Paulo", 80);
      const muted = Boolean(body.muted);

      const patchPayload = {
        reminders_json: reminders,
        fired_keys_json: firedKeys,
        timezone,
        muted,
        updated_at: new Date().toISOString(),
      };

      const filterQuery = endpoint
        ? `endpoint=eq.${encodeURIComponent(endpoint)}`
        : `user_id=eq.${encodeURIComponent(userId)}&active=eq.true`;

      const res = await fetch(`${cfg.url}/rest/v1/push_subscriptions?${filterQuery}`, {
        method: "PATCH",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(patchPayload),
      });

      return json({
        ok: res.ok,
        synced: res.ok,
        count: reminders.length,
      });
    } catch (err: any) {
      return json({ ok: false, error: err?.message || "Erro ao sincronizar lembretes." }, 400);
    }
  }

  // 5. POST /api/push/send-test
  if (path === "/api/push/send-test" || path === "/send-test") {
    if (req.method !== "POST") return json({ ok: false, error: "Method Not Allowed" }, 405);
    try {
      const body = await readBodyJson(req);
      const priority: "normal" | "critical" = body.priority === "critical" ? "critical" : "normal";
      const delaySeconds = Math.max(0, Math.min(10, Number(body.delaySeconds || 0) || 0));

      let target: { endpoint: string; p256dh: string; auth: string } | null = null;
      if (
        body.subscription &&
        isValidPushEndpoint(body.subscription.endpoint) &&
        isValidBase64Key(body.subscription.keys?.p256dh) &&
        isValidBase64Key(body.subscription.keys?.auth)
      ) {
        target = {
          endpoint: body.subscription.endpoint.trim(),
          p256dh: body.subscription.keys.p256dh.trim(),
          auth: body.subscription.keys.auth.trim(),
        };
      } else {
        const dbSubs = await fetchSupabaseSubs(
          {
            endpoint: typeof body.endpoint === "string" ? body.endpoint.trim() : undefined,
            userId: typeof body.userId === "string" ? body.userId.trim() : undefined,
            tenantId: typeof body.tenantId === "string" ? body.tenantId.trim() : undefined,
            userEmail: typeof body.userEmail === "string" ? body.userEmail.trim().toLowerCase() : undefined,
          },
          req
        );
        if (dbSubs.length > 0) {
          target = { endpoint: dbSubs[0].endpoint, p256dh: dbSubs[0].p256dh, auth: dbSubs[0].auth };
        }
      }

      if (!target) {
        return json(
          { ok: false, error: "Nenhuma assinatura Web Push ativa encontrada para este dispositivo." },
          404
        );
      }

      const payload = {
        title: sanitizeShortText(
          body.title,
          priority === "critical" ? "⏰ Alarme Crítico · CardDigital GM" : "🔔 Notificação Push · CardDigital GM",
          140
        ),
        body: sanitizeShortText(
          body.body,
          priority === "critical"
            ? "Alarme de teste disparado em alta prioridade (funciona mesmo com o app fechado)."
            : "Web Push real entregue pelo servidor! Funciona em Windows, macOS, Android e iPhone PWA.",
          320
        ),
        priority,
        critical: priority === "critical",
        silent: Boolean(body.silent) && priority !== "critical",
        tag: sanitizeShortText(body.tag, `gm-push-${priority}-${Date.now()}`, 90),
        url: normalizePushUrl(body.url, "/configuracoes"),
        reminderId: typeof body.reminderId === "string" ? body.reminderId.slice(0, 120) : `test-${Date.now()}`,
        reminderType: typeof body.reminderType === "string" ? body.reminderType.slice(0, 40) : "TEST",
        firedKey: `TEST|${Date.now()}`,
        actions:
          priority === "critical"
            ? [
                { action: "complete", title: "✓ Concluir" },
                { action: "snooze_10", title: "⏰ Adiar 10 min" },
              ]
            : [{ action: "open", title: "Abrir App" }],
        timestamp: Date.now(),
      };

      // Em Serverless (Netlify), aguardamos o delay ANTES de retornar para garantir disparo 100% real
      if (delaySeconds > 0) {
        await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));
      }

      const result = await sendWebPush(target, payload, priority, req);
      if (!result.ok) {
        return json({ ok: false, statusCode: result.statusCode, error: result.error }, result.statusCode === 503 ? 503 : 502);
      }

      return json({
        ok: true,
        delivered: true,
        delaySeconds,
        message: "Push real entregue ao serviço de notificações do sistema!",
      });
    } catch (err: any) {
      return json({ ok: false, error: err?.message || "Erro ao disparar push de teste." }, 400);
    }
  }

  // 6. POST /api/push/dispatch
  if (path === "/api/push/dispatch" || path === "/dispatch") {
    if (req.method !== "POST") return json({ ok: false, error: "Method Not Allowed" }, 405);
    try {
      const body = await readBodyJson(req);
      const userId = typeof body.userId === "string" ? body.userId.trim() : "";
      const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";
      const userEmail = typeof body.userEmail === "string" ? body.userEmail.trim().toLowerCase() : "";
      const excludeEndpoint = typeof body.excludeEndpoint === "string" ? body.excludeEndpoint.trim() : "";

      if (!userId && !tenantId && !userEmail) {
        return json({ ok: false, error: "userId, tenantId ou userEmail é obrigatório." }, 400);
      }

      const dbSubs = await fetchSupabaseSubs({ userId, tenantId, userEmail }, req);
      const targets = dbSubs.filter((s) => !excludeEndpoint || s.endpoint !== excludeEndpoint);
      if (targets.length === 0) {
        return json({ ok: true, sent: 0, failed: 0, devices: 0 });
      }

      const priority: "normal" | "critical" = body.priority === "critical" ? "critical" : "normal";
      const payload = {
        title: sanitizeShortText(body.title, "CardDigital GM", 140),
        body: sanitizeShortText(body.body, "Você tem uma nova notificação.", 320),
        priority,
        critical: priority === "critical",
        silent: Boolean(body.silent) && priority !== "critical",
        tag: sanitizeShortText(body.tag, `gm-dispatch-${Date.now()}`, 90),
        url: normalizePushUrl(body.url, "/"),
        icon: typeof body.icon === "string" && body.icon.startsWith("http") ? body.icon.slice(0, 500) : undefined,
        reminderId: typeof body.reminderId === "string" ? body.reminderId.slice(0, 120) : "",
        reminderType: typeof body.reminderType === "string" ? body.reminderType.slice(0, 40) : "ALERT",
        firedKey: typeof body.firedKey === "string" ? body.firedKey.slice(0, 140) : "",
        actions: Array.isArray(body.actions) ? body.actions.slice(0, 2) : undefined,
        timestamp: Date.now(),
      };

      let sent = 0;
      let failed = 0;
      await Promise.all(
        targets.map(async (sub) => {
          const r = await sendWebPush(sub, payload, priority, req);
          if (r.ok) sent++;
          else failed++;
        })
      );

      return json({ ok: true, sent, failed, devices: targets.length });
    } catch (err: any) {
      return json({ ok: false, error: err?.message || "Erro ao despachar push." }, 400);
    }
  }

  // 7. POST /api/push/cron-run (Permite disparo externo via UptimeRobot/Cron-Job.org para precisão de 1 min)
  if (path === "/api/push/cron-run" || path === "/cron-run") {
    const cronSecret = getEnv("CRON_SECRET");
    if (cronSecret) {
      const provided = req.headers.get("x-cron-secret") || url.searchParams.get("secret") || "";
      if (provided !== cronSecret) {
        return json({ ok: false, error: "Unauthorized" }, 401);
      }
    }
    const result = await runScheduledPushSweep(req);
    return json(result, result.ok ? 200 : 500);
  }

  return json({ ok: false, error: "Push endpoint não encontrado." }, 404);
};
