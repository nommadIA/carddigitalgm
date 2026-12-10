import type { IncomingMessage, ServerResponse } from "http";
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const webpush = require("web-push") as typeof import("web-push");

export interface StoredPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  userId: string | null;
  tenantId: string | null;
  timezone: string;
  platform: string;
  userAgent: string;
  updatedAt: number;
}

const MAX_BODY_BYTES = 64 * 1024;
const MAX_STORED_SUBS = 2000;
const subscriptionsByEndpoint = new Map<string, StoredPushSubscription>();

let vapidState: {
  publicKey: string;
  privateKey: string;
  subject: string;
  persistent: boolean;
} | null = null;

function ensureVapidConfigured() {
  if (vapidState) return vapidState;

  const envPub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const envSubj = (process.env.VAPID_SUBJECT || "mailto:suporte@carddigitalgm.com.br").trim();

  if (envPub && envPriv) {
    vapidState = {
      publicKey: envPub,
      privateKey: envPriv,
      subject: envSubj,
      persistent: true,
    };
  } else {
    // Ephemeral fallback for dev/preview when VAPID env vars are not yet provisioned
    const generated = webpush.generateVAPIDKeys();
    vapidState = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: envSubj,
      persistent: false,
    };
  }

  try {
    webpush.setVapidDetails(vapidState.subject, vapidState.publicKey, vapidState.privateKey);
  } catch (err) {
    console.warn("[PushEngine] VAPID setup warning:", (err as Error)?.message || err);
  }

  return vapidState;
}

function sendJson(res: ServerResponse, statusCode: number, payload: Record<string, unknown>) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, any>> {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf-8").trim();
        if (!raw) return resolve({});
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          resolve(parsed);
        } else {
          reject(new Error("Invalid JSON body"));
        }
      } catch {
        reject(new Error("Malformed JSON"));
      }
    });
    req.on("error", reject);
  });
}

function isValidPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string") return false;
  const trimmed = endpoint.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    // Block localhost / private / metadata hosts (SSRF defense)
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

function upsertMemorySubscription(sub: StoredPushSubscription) {
  if (!subscriptionsByEndpoint.has(sub.endpoint) && subscriptionsByEndpoint.size >= MAX_STORED_SUBS) {
    // Evict oldest entry
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [key, item] of subscriptionsByEndpoint.entries()) {
      if (item.updatedAt < oldestTs) {
        oldestTs = item.updatedAt;
        oldestKey = key;
      }
    }
    if (oldestKey) subscriptionsByEndpoint.delete(oldestKey);
  }
  subscriptionsByEndpoint.set(sub.endpoint, sub);
}

export function handleGetVapidPublicKey(_req: IncomingMessage, res: ServerResponse) {
  const cfg = ensureVapidConfigured();
  sendJson(res, 200, {
    ok: true,
    publicKey: cfg.publicKey,
    persistent: cfg.persistent,
  });
}

export async function handlePushSubscribe(req: IncomingMessage, res: ServerResponse) {
  try {
    ensureVapidConfigured();
    const body = await readJsonBody(req);
    const endpoint = body.endpoint || body.subscription?.endpoint;
    const p256dh = body.p256dh || body.keys?.p256dh || body.subscription?.keys?.p256dh;
    const auth = body.auth || body.keys?.auth || body.subscription?.keys?.auth;

    if (!isValidPushEndpoint(endpoint) || !isValidBase64Key(p256dh) || !isValidBase64Key(auth)) {
      return sendJson(res, 400, {
        ok: false,
        error: "Assinatura Web Push inválida (endpoint HTTPS, p256dh e auth são obrigatórios).",
      });
    }

    const record: StoredPushSubscription = {
      endpoint: endpoint.trim(),
      p256dh: p256dh.trim(),
      auth: auth.trim(),
      userId: typeof body.userId === "string" && body.userId.trim() ? body.userId.trim().slice(0, 128) : null,
      tenantId: typeof body.tenantId === "string" && body.tenantId.trim() ? body.tenantId.trim().slice(0, 128) : null,
      timezone: sanitizeShortText(body.timezone, "America/Sao_Paulo", 80),
      platform: sanitizeShortText(body.platform, "web", 40),
      userAgent: sanitizeShortText(body.userAgent || req.headers["user-agent"], "unknown", 280),
      updatedAt: Date.now(),
    };

    upsertMemorySubscription(record);

    return sendJson(res, 200, {
      ok: true,
      storedCount: subscriptionsByEndpoint.size,
      platform: record.platform,
    });
  } catch (err: any) {
    return sendJson(res, 400, {
      ok: false,
      error: err?.message || "Falha ao registrar assinatura Push.",
    });
  }
}

export async function handlePushUnsubscribe(req: IncomingMessage, res: ServerResponse) {
  try {
    const body = await readJsonBody(req);
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    if (!endpoint) {
      return sendJson(res, 400, { ok: false, error: "Endpoint obrigatório." });
    }
    const deleted = subscriptionsByEndpoint.delete(endpoint);
    return sendJson(res, 200, { ok: true, deleted });
  } catch (err: any) {
    return sendJson(res, 400, { ok: false, error: err?.message || "Falha ao remover assinatura." });
  }
}

async function sendToSubscription(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: Record<string, unknown>,
  priority: "normal" | "critical"
) {
  ensureVapidConfigured();
  const pushSub = {
    endpoint: sub.endpoint,
    keys: {
      p256dh: sub.p256dh,
      auth: sub.auth,
    },
  };

  try {
    await webpush.sendNotification(pushSub, JSON.stringify(payload), {
      TTL: priority === "critical" ? 3600 : 86400,
      urgency: priority === "critical" ? "high" : "normal",
    });
    return { ok: true as const, statusCode: 201 };
  } catch (err: any) {
    const statusCode = Number(err?.statusCode || 0);
    if (statusCode === 404 || statusCode === 410) {
      subscriptionsByEndpoint.delete(sub.endpoint);
    }
    return {
      ok: false as const,
      statusCode,
      error: err?.body || err?.message || "Erro ao enviar Web Push",
    };
  }
}

export async function handlePushSendTest(req: IncomingMessage, res: ServerResponse) {
  try {
    ensureVapidConfigured();
    const body = await readJsonBody(req);

    const priority: "normal" | "critical" = body.priority === "critical" ? "critical" : "normal";
    const delaySeconds = Math.max(0, Math.min(15, Number(body.delaySeconds || 0) || 0));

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
    } else if (typeof body.endpoint === "string" && subscriptionsByEndpoint.has(body.endpoint.trim())) {
      const found = subscriptionsByEndpoint.get(body.endpoint.trim())!;
      target = { endpoint: found.endpoint, p256dh: found.p256dh, auth: found.auth };
    } else if (typeof body.userId === "string" && body.userId.trim()) {
      for (const item of subscriptionsByEndpoint.values()) {
        if (item.userId === body.userId.trim()) {
          target = { endpoint: item.endpoint, p256dh: item.p256dh, auth: item.auth };
          break;
        }
      }
    }

    if (!target) {
      return sendJson(res, 404, {
        ok: false,
        error: "Nenhuma assinatura Web Push ativa encontrada para este dispositivo.",
      });
    }

    const title = sanitizeShortText(
      body.title,
      priority === "critical" ? "⏰ Alarme Crítico · CardDigital GM" : "🔔 Notificação Push · CardDigital GM",
      140
    );
    const message = sanitizeShortText(
      body.body,
      priority === "critical"
        ? "Alarme de teste disparado em alta prioridade (funciona mesmo com o app fechado)."
        : "Web Push real entregue pelo servidor! Funciona em Windows, macOS, Android e iPhone PWA.",
      320
    );
    const url = sanitizeShortText(body.url, "/#/configuracoes", 180);

    const payload = {
      title,
      body: message,
      priority,
      critical: priority === "critical",
      silent: Boolean(body.silent) && priority !== "critical",
      tag: sanitizeShortText(body.tag, `gm-push-${priority}-${Date.now()}`, 90),
      url,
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

    if (delaySeconds > 0) {
      setTimeout(() => {
        void sendToSubscription(target!, payload, priority);
      }, delaySeconds * 1000);
      return sendJson(res, 202, {
        ok: true,
        scheduled: true,
        delaySeconds,
        message: `Push real agendado no servidor para daqui a ${delaySeconds}s.`,
      });
    }

    const result = await sendToSubscription(target, payload, priority);
    if (!result.ok) {
      return sendJson(res, 502, {
        ok: false,
        statusCode: result.statusCode,
        error: result.error,
      });
    }

    return sendJson(res, 200, {
      ok: true,
      delivered: true,
      message: "Push real entregue ao serviço de notificações do sistema!",
    });
  } catch (err: any) {
    return sendJson(res, 400, {
      ok: false,
      error: err?.message || "Erro ao disparar push de teste.",
    });
  }
}

export async function handlePushDispatch(req: IncomingMessage, res: ServerResponse) {
  try {
    ensureVapidConfigured();
    const body = await readJsonBody(req);
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";
    if (!userId && !tenantId) {
      return sendJson(res, 400, { ok: false, error: "userId ou tenantId é obrigatório." });
    }

    const targets: StoredPushSubscription[] = [];
    for (const sub of subscriptionsByEndpoint.values()) {
      if ((userId && sub.userId === userId) || (tenantId && sub.tenantId === tenantId)) {
        targets.push(sub);
      }
    }

    if (targets.length === 0) {
      return sendJson(res, 200, { ok: true, sent: 0, failed: 0 });
    }

    const priority: "normal" | "critical" = body.priority === "critical" ? "critical" : "normal";
    const payload = {
      title: sanitizeShortText(body.title, "CardDigital GM", 140),
      body: sanitizeShortText(body.body, "Você tem um novo lembrete.", 320),
      priority,
      critical: priority === "critical",
      silent: Boolean(body.silent) && priority !== "critical",
      tag: sanitizeShortText(body.tag, `gm-dispatch-${Date.now()}`, 90),
      url: sanitizeShortText(body.url, "/", 180),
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
        const r = await sendToSubscription(sub, payload, priority);
        if (r.ok) sent++;
        else failed++;
      })
    );

    return sendJson(res, 200, { ok: true, sent, failed });
  } catch (err: any) {
    return sendJson(res, 400, { ok: false, error: err?.message || "Erro ao despachar push." });
  }
}

export function attachPushMiddlewares(server: any) {
  // Garante cabeçalhos obrigatórios para /sw.js (sempre atualizado + escopo raiz)
  server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const pathname = (req.url || "").split("?")[0];
    if (pathname === "/sw.js" || pathname === "/firebase-messaging-sw.js") {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Service-Worker-Allowed", "/");
    }
    next();
  });

  server.middlewares.use("/api/push/vapid-public-key", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "GET") {
      handleGetVapidPublicKey(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/subscribe", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "POST") {
      void handlePushSubscribe(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/unsubscribe", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "POST" || req.method === "DELETE") {
      void handlePushUnsubscribe(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/send-test", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "POST") {
      void handlePushSendTest(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/dispatch", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "POST") {
      void handlePushDispatch(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });
}
