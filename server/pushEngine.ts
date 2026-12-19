import type { IncomingMessage, ServerResponse } from "http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {
  evaluateDueRemindersForTimezone,
  pruneFiredKeys,
  type ServerSyncedReminder,
} from "./pushReminderEvaluator";

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const webpush = require("web-push") as typeof import("web-push");
export interface StoredPushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
  userId: string | null;
  tenantId: string | null;
  userEmail: string | null;
  timezone: string;
  platform: string;
  userAgent: string;
  updatedAt: number;
  reminders?: ServerSyncedReminder[];
  firedKeys?: Record<string, number>;
  muted?: boolean;
}

const MAX_BODY_BYTES = 256 * 1024;
const MAX_STORED_SUBS = 4000;
const subscriptionsByEndpoint = new Map<string, StoredPushSubscription>();

const DATA_DIR = path.join(os.tmpdir(), "carddigital-gm-push");
const SUBS_CACHE_FILE = path.join(DATA_DIR, "subscriptions.json");
const VAPID_CACHE_FILE = path.join(DATA_DIR, "vapid-keys.json");

let diskCacheLoaded = false;

function ensureDataDir() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch {}
}

function loadDiskSubscriptionsOnce() {
  if (diskCacheLoaded) return;
  diskCacheLoaded = true;
  try {
    if (!fs.existsSync(SUBS_CACHE_FILE)) return;
    const raw = fs.readFileSync(SUBS_CACHE_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item.endpoint === "string" && item.p256dh && item.auth) {
          subscriptionsByEndpoint.set(item.endpoint, {
            endpoint: item.endpoint,
            p256dh: item.p256dh,
            auth: item.auth,
            userId: item.userId || null,
            tenantId: item.tenantId || null,
            userEmail: item.userEmail ? String(item.userEmail).toLowerCase() : null,
            timezone: item.timezone || "America/Sao_Paulo",
            platform: item.platform || "web",
            userAgent: item.userAgent || "unknown",
            updatedAt: Number(item.updatedAt) || Date.now(),
            reminders: Array.isArray(item.reminders) ? item.reminders : undefined,
            firedKeys: item.firedKeys && typeof item.firedKeys === "object" ? item.firedKeys : undefined,
            muted: Boolean(item.muted),
          });
        }
      }
    }
  } catch {}
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleDiskFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    try {
      ensureDataDir();
      const arr = Array.from(subscriptionsByEndpoint.values());
      fs.writeFileSync(SUBS_CACHE_FILE, JSON.stringify(arr), "utf-8");
    } catch {}
  }, 400);
}

let vapidState: {
  publicKey: string;
  privateKey: string;
  subject: string;
  persistent: boolean;
} | null = null;

function ensureVapidConfigured() {
  if (vapidState) return vapidState;

  const envPub = (process.env.VAPID_PUBLIC_KEY || process.env.VITE_VAPID_PUBLIC_KEY || "").trim();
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
    // Tenta reutilizar chaves salvas em disco para não invalidar inscrições existentes ao reiniciar o servidor
    let loaded: { publicKey: string; privateKey: string } | null = null;
    try {
      if (fs.existsSync(VAPID_CACHE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(VAPID_CACHE_FILE, "utf-8"));
        if (parsed?.publicKey && parsed?.privateKey) {
          loaded = { publicKey: String(parsed.publicKey), privateKey: String(parsed.privateKey) };
        }
      }
    } catch {}

    if (loaded) {
      vapidState = {
        publicKey: loaded.publicKey,
        privateKey: loaded.privateKey,
        subject: envSubj,
        persistent: false,
      };
    } else {
      const generated = webpush.generateVAPIDKeys();
      vapidState = {
        publicKey: generated.publicKey,
        privateKey: generated.privateKey,
        subject: envSubj,
        persistent: false,
      };
      try {
        ensureDataDir();
        fs.writeFileSync(
          VAPID_CACHE_FILE,
          JSON.stringify({ publicKey: generated.publicKey, privateKey: generated.privateKey }),
          "utf-8"
        );
      } catch {}
    }
  }

  try {
    webpush.setVapidDetails(vapidState.subject, vapidState.publicKey, vapidState.privateKey);
  } catch (err) {
    console.warn("[PushEngine] VAPID setup warning:", (err as Error)?.message || err);
  }

  return vapidState;
}

function getSupabaseServerConfig(req?: IncomingMessage) {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || "").trim();
  const reqAuthHeader = typeof req?.headers?.authorization === "string" ? req.headers.authorization.trim() : "";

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
      bearer: reqAuthHeader && reqAuthHeader.startsWith("Bearer ") ? reqAuthHeader : `Bearer ${anonKey}`,
      isServiceRole: false,
    };
  }

  return null;
}

async function fetchSubscriptionsFromSupabase(
  filters: { userId?: string; tenantId?: string; userEmail?: string },
  req?: IncomingMessage
): Promise<StoredPushSubscription[]> {
  const cfg = getSupabaseServerConfig(req);
  if (!cfg) return [];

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

  const query = `${cfg.url}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth,user_id,tenant_id,user_email,timezone,platform,user_agent,updated_at&active=eq.true&or=(${orParts.join(",")})&limit=200`;

  try {
    const res = await fetch(query, {
      method: "GET",
      headers: {
        apikey: cfg.apiKey,
        Authorization: cfg.bearer,
        Accept: "application/json",
      },
    });

    if (!res.ok) {
      // Fallback caso a coluna user_email ainda não tenha sido adicionada no Supabase
      const fallbackOr = orParts.filter((p) => !p.startsWith("user_email."));
      if (fallbackOr.length === 0) return [];
      const fallbackUrl = `${cfg.url}/rest/v1/push_subscriptions?select=endpoint,p256dh,auth,user_id,tenant_id,timezone,platform,user_agent,updated_at&active=eq.true&or=(${fallbackOr.join(",")})&limit=200`;
      const fbRes = await fetch(fallbackUrl, {
        method: "GET",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          Accept: "application/json",
        },
      });
      if (!fbRes.ok) return [];
      const fbRows = (await fbRes.json()) as any[];
      return mapSupabaseRows(fbRows);
    }

    const rows = (await res.json()) as any[];
    return mapSupabaseRows(rows);
  } catch {
    return [];
  }
}

function mapSupabaseRows(rows: any[]): StoredPushSubscription[] {
  if (!Array.isArray(rows)) return [];
  const out: StoredPushSubscription[] = [];
  for (const r of rows) {
    if (!r || !isValidPushEndpoint(r.endpoint) || !isValidBase64Key(r.p256dh) || !isValidBase64Key(r.auth)) {
      continue;
    }
    const sub: StoredPushSubscription = {
      endpoint: String(r.endpoint).trim(),
      p256dh: String(r.p256dh).trim(),
      auth: String(r.auth).trim(),
      userId: r.user_id ? String(r.user_id) : null,
      tenantId: r.tenant_id ? String(r.tenant_id) : null,
      userEmail: r.user_email ? String(r.user_email).toLowerCase() : null,
      timezone: r.timezone ? String(r.timezone) : "America/Sao_Paulo",
      platform: r.platform ? String(r.platform) : "web",
      userAgent: r.user_agent ? String(r.user_agent) : "unknown",
      updatedAt: r.updated_at ? Date.parse(r.updated_at) || Date.now() : Date.now(),
    };
    out.push(sub);
    upsertMemorySubscription(sub);
  }
  return out;
}

async function upsertSubscriptionToSupabase(sub: StoredPushSubscription, req?: IncomingMessage) {
  const cfg = getSupabaseServerConfig(req);
  if (!cfg || !sub.userId) return;

  const vapid = ensureVapidConfigured();
  const row: Record<string, unknown> = {
    endpoint: sub.endpoint,
    p256dh: sub.p256dh,
    auth: sub.auth,
    user_id: sub.userId,
    tenant_id: sub.tenantId,
    user_email: sub.userEmail,
    timezone: sub.timezone,
    platform: sub.platform,
    user_agent: sub.userAgent.slice(0, 300),
    vapid_public_key: vapid.publicKey,
    active: true,
    updated_at: new Date().toISOString(),
  };

  try {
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
      // Retry sem user_email caso a coluna ainda não exista no banco do usuário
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
  } catch {}
}

async function removeEndpointFromSupabase(endpoint: string, req?: IncomingMessage) {
  const cfg = getSupabaseServerConfig(req);
  if (!cfg || !endpoint) return;
  try {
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
    );
  } catch {}
}

function normalizeAppUrl(raw: unknown, fallback = "/"): string {
  const cleaned = sanitizeShortText(raw, fallback, 220);
  if (cleaned.startsWith("/#/")) {
    const legacy = cleaned.slice(2);
    if (legacy === "/despesas") return "/expenses";
    if (legacy === "/notas") return "/notes";
    if (legacy === "/orcamentos") return "/budgets";
    return legacy || "/";
  }
  if (cleaned === "/despesas") return "/expenses";
  if (cleaned === "/notas") return "/notes";
  if (cleaned === "/orcamentos") return "/budgets";
  return cleaned.startsWith("/") ? cleaned : `/${cleaned}`;
}

function sendJson(res: ServerResponse, statusCode: number, payload: Record<string, unknown>) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.end(JSON.stringify(payload));
}

function setCorsOptions(res: ServerResponse) {
  res.statusCode = 204;
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.end();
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
  loadDiskSubscriptionsOnce();
  if (!subscriptionsByEndpoint.has(sub.endpoint) && subscriptionsByEndpoint.size >= MAX_STORED_SUBS) {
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
  scheduleDiskFlush();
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
    loadDiskSubscriptionsOnce();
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
      userEmail:
        typeof body.userEmail === "string" && body.userEmail.trim()
          ? body.userEmail.trim().toLowerCase().slice(0, 160)
          : null,
      timezone: sanitizeShortText(body.timezone, "America/Sao_Paulo", 80),
      platform: sanitizeShortText(body.platform, "web", 40),
      userAgent: sanitizeShortText(body.userAgent || req.headers["user-agent"], "unknown", 280),
      updatedAt: Date.now(),
    };

    const existing = subscriptionsByEndpoint.get(record.endpoint);
    if (existing) {
      record.reminders = existing.reminders;
      record.firedKeys = existing.firedKeys;
      record.muted = existing.muted;
    }

    upsertMemorySubscription(record);
    void upsertSubscriptionToSupabase(record, req);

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
    loadDiskSubscriptionsOnce();
    const body = await readJsonBody(req);
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    if (!endpoint) {
      return sendJson(res, 400, { ok: false, error: "Endpoint obrigatório." });
    }
    const deleted = subscriptionsByEndpoint.delete(endpoint);
    if (deleted) scheduleDiskFlush();
    void removeEndpointFromSupabase(endpoint, req);
    return sendJson(res, 200, { ok: true, deleted });
  } catch (err: any) {
    return sendJson(res, 400, { ok: false, error: err?.message || "Falha ao remover assinatura." });
  }
}

async function sendToSubscription(
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: Record<string, unknown>,
  priority: "normal" | "critical",
  req?: IncomingMessage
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
      scheduleDiskFlush();
      void removeEndpointFromSupabase(sub.endpoint, req);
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
    loadDiskSubscriptionsOnce();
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
    } else {
      const userId = typeof body.userId === "string" ? body.userId.trim() : "";
      const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";
      const userEmail = typeof body.userEmail === "string" ? body.userEmail.trim().toLowerCase() : "";

      for (const item of subscriptionsByEndpoint.values()) {
        if (
          (userId && item.userId === userId) ||
          (tenantId && item.tenantId === tenantId) ||
          (userEmail && item.userEmail === userEmail)
        ) {
          target = { endpoint: item.endpoint, p256dh: item.p256dh, auth: item.auth };
          break;
        }
      }

      if (!target && (userId || tenantId || userEmail)) {
        const dbSubs = await fetchSubscriptionsFromSupabase({ userId, tenantId, userEmail }, req);
        if (dbSubs.length > 0) {
          target = { endpoint: dbSubs[0].endpoint, p256dh: dbSubs[0].p256dh, auth: dbSubs[0].auth };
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
    const url = normalizeAppUrl(body.url, "/configuracoes");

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

    const result = await sendToSubscription(target, payload, priority, req);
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
    loadDiskSubscriptionsOnce();
    ensureVapidConfigured();
    const body = await readJsonBody(req);
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    const tenantId = typeof body.tenantId === "string" ? body.tenantId.trim() : "";
    const userEmail = typeof body.userEmail === "string" ? body.userEmail.trim().toLowerCase() : "";
    const excludeEndpoint = typeof body.excludeEndpoint === "string" ? body.excludeEndpoint.trim() : "";

    if (!userId && !tenantId && !userEmail) {
      return sendJson(res, 400, { ok: false, error: "userId, tenantId ou userEmail é obrigatório." });
    }

    // Combina dispositivos persistidos no Supabase + cache local/memória (sem duplicar endpoint)
    const targetMap = new Map<string, StoredPushSubscription>();

    const dbSubs = await fetchSubscriptionsFromSupabase({ userId, tenantId, userEmail }, req);
    for (const sub of dbSubs) {
      if (excludeEndpoint && sub.endpoint === excludeEndpoint) continue;
      targetMap.set(sub.endpoint, sub);
    }

    for (const sub of subscriptionsByEndpoint.values()) {
      if (excludeEndpoint && sub.endpoint === excludeEndpoint) continue;
      const matches =
        (userId && sub.userId === userId) ||
        (tenantId && sub.tenantId === tenantId) ||
        (userEmail && sub.userEmail === userEmail);
      if (matches && !targetMap.has(sub.endpoint)) {
        targetMap.set(sub.endpoint, sub);
      }
    }

    const targets = Array.from(targetMap.values());
    if (targets.length === 0) {
      return sendJson(res, 200, { ok: true, sent: 0, failed: 0, devices: 0 });
    }

    const priority: "normal" | "critical" = body.priority === "critical" ? "critical" : "normal";
    const payload = {
      title: sanitizeShortText(body.title, "CardDigital GM", 140),
      body: sanitizeShortText(body.body, "Você tem uma nova notificação.", 320),
      priority,
      critical: priority === "critical",
      silent: Boolean(body.silent) && priority !== "critical",
      tag: sanitizeShortText(body.tag, `gm-dispatch-${Date.now()}`, 90),
      url: normalizeAppUrl(body.url, "/"),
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
        const r = await sendToSubscription(sub, payload, priority, req);
        if (r.ok) sent++;
        else failed++;
      })
    );

    return sendJson(res, 200, { ok: true, sent, failed, devices: targets.length });
  } catch (err: any) {
    return sendJson(res, 400, { ok: false, error: err?.message || "Erro ao despachar push." });
  }
}

export async function handlePushSyncReminders(req: IncomingMessage, res: ServerResponse) {
  try {
    loadDiskSubscriptionsOnce();
    const body = await readJsonBody(req);
    const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim() : "";
    const userId = typeof body.userId === "string" ? body.userId.trim() : "";
    if (!endpoint && !userId) {
      return sendJson(res, 400, { ok: false, error: "endpoint ou userId obrigatório." });
    }

    const reminders = Array.isArray(body.reminders)
      ? (body.reminders.slice(0, 150) as ServerSyncedReminder[])
      : [];
    const firedKeys = pruneFiredKeys(body.firedKeys || {});
    const timezone = sanitizeShortText(body.timezone, "America/Sao_Paulo", 80);
    const muted = Boolean(body.muted);

    let updatedMemory = 0;
    for (const sub of subscriptionsByEndpoint.values()) {
      if ((endpoint && sub.endpoint === endpoint) || (!endpoint && userId && sub.userId === userId)) {
        sub.reminders = reminders;
        sub.firedKeys = { ...(sub.firedKeys || {}), ...firedKeys };
        sub.timezone = timezone;
        sub.muted = muted;
        sub.updatedAt = Date.now();
        updatedMemory++;
      }
    }
    if (updatedMemory > 0) scheduleDiskFlush();

    // Espelha no Supabase para persistência entre reinícios e Netlify Scheduled Cron
    const cfg = getSupabaseServerConfig(req);
    if (cfg) {
      const filterQuery = endpoint
        ? `endpoint=eq.${encodeURIComponent(endpoint)}`
        : `user_id=eq.${encodeURIComponent(userId)}&active=eq.true`;
      await fetch(`${cfg.url}/rest/v1/push_subscriptions?${filterQuery}`, {
        method: "PATCH",
        headers: {
          apikey: cfg.apiKey,
          Authorization: cfg.bearer,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify({
          reminders_json: reminders,
          fired_keys_json: firedKeys,
          timezone,
          muted,
          updated_at: new Date().toISOString(),
        }),
      }).catch(() => {});
    }

    return sendJson(res, 200, { ok: true, synced: true, count: reminders.length, updatedMemory });
  } catch (err: any) {
    return sendJson(res, 400, { ok: false, error: err?.message || "Erro ao sincronizar lembretes." });
  }
}

export async function runNodeScheduledPushSweep(): Promise<{ checked: number; sent: number; failed: number }> {
  loadDiskSubscriptionsOnce();
  ensureVapidConfigured();
  const nowMs = Date.now();
  let checked = 0;
  let sent = 0;
  let failed = 0;
  let dirty = false;

  for (const sub of Array.from(subscriptionsByEndpoint.values())) {
    if (!Array.isArray(sub.reminders) || sub.reminders.length === 0) continue;
    checked++;
    const { due, nextFiredKeys } = evaluateDueRemindersForTimezone(
      sub.reminders,
      sub.firedKeys,
      sub.timezone || "America/Sao_Paulo",
      nowMs
    );
    if (due.length === 0) continue;

    let anyOk = false;
    for (const notif of due) {
      const r = await sendToSubscription(
        sub,
        {
          ...notif,
          silent: Boolean(sub.muted) && !notif.critical,
          timestamp: nowMs,
        },
        notif.priority
      );
      if (r.ok) {
        sent++;
        anyOk = true;
      } else {
        failed++;
      }
    }

    if (anyOk) {
      sub.firedKeys = nextFiredKeys;
      dirty = true;
    }
  }

  if (dirty) scheduleDiskFlush();
  return { checked, sent, failed };
}

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
function ensureNodePushScheduler() {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    void runNodeScheduledPushSweep().catch(() => {});
  }, 60 * 1000);
  if (typeof schedulerTimer.unref === "function") {
    schedulerTimer.unref();
  }
}

export function attachPushMiddlewares(server: any) {
  loadDiskSubscriptionsOnce();
  ensureNodePushScheduler();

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
    if (req.method === "OPTIONS") return setCorsOptions(res);
    if (req.method === "GET") {
      handleGetVapidPublicKey(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/subscribe", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS") return setCorsOptions(res);
    if (req.method === "POST") {
      void handlePushSubscribe(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/unsubscribe", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS") return setCorsOptions(res);
    if (req.method === "POST" || req.method === "DELETE") {
      void handlePushUnsubscribe(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/sync-reminders", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS") return setCorsOptions(res);
    if (req.method === "POST") {
      void handlePushSyncReminders(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/send-test", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS") return setCorsOptions(res);
    if (req.method === "POST") {
      void handlePushSendTest(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/dispatch", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS") return setCorsOptions(res);
    if (req.method === "POST") {
      void handlePushDispatch(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/push/cron-run", (req: IncomingMessage, res: ServerResponse) => {
    if (req.method === "OPTIONS") return setCorsOptions(res);
    if (req.method === "POST" || req.method === "GET") {
      void runNodeScheduledPushSweep()
        .then((stats) => sendJson(res, 200, { ok: true, ...stats }))
        .catch((err) => sendJson(res, 500, { ok: false, error: err?.message || "Erro no cron." }));
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });
}
