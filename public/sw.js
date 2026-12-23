/* eslint-disable no-restricted-globals */
// CardDigital GM — Service Worker ULTRACARDDIGITAL (Zero-Latency PWA + 2º Plano + Web Push)
const SW_VERSION = "v15-ultracarddigital";
const STATIC_CACHE = "carddigital-gm-pwa-v15";
const REMINDERS_CACHE = "reminders-cache";
const IS_DEV_HOST =
  self.location.hostname === "localhost" ||
  self.location.hostname === "127.0.0.1" ||
  self.location.hostname.startsWith("ais-dev-");

const REMINDERS_STATE_URL = "/__reminders_state.json";
const FIRED_KEYS_URL = "/__fired_keys.json";
const VAPID_KEY_URL = "/__vapid_key.json";
const PENDING_SUB_URL = "/__pending_sub.json";

const DEFAULT_ICON = "/icon-192.png";
const DEFAULT_BADGE = "/badge.png";

function normalizeAppUrl(raw) {
  const s = typeof raw === "string" ? raw.trim() : "/";
  if (!s) return "/";
  if (s.startsWith("/#/")) {
    const clean = s.slice(2);
    if (clean === "/despesas") return "/expenses";
    if (clean === "/notas") return "/notes";
    if (clean === "/orcamentos") return "/budgets";
    return clean || "/";
  }
  if (s === "/despesas") return "/expenses";
  if (s === "/notas") return "/notes";
  if (s === "/orcamentos") return "/budgets";
  return s.startsWith("/") || s.startsWith("http") ? s : "/" + s;
}

const BATTERY_TOLERANCE_MS = 90 * 60 * 1000; // 90 minutos de tolerância contra economia de bateria
const FIRED_KEY_TTL_MS = 10 * 24 * 60 * 60 * 1000; // 10 dias de histórico

const VIBRATE_CRITICAL = [500, 180, 500, 180, 500, 180, 500];
const VIBRATE_INFO = [300, 120, 300, 120, 300];

const STATIC_ASSETS = ["/manifest.json"];

// =========================================================================
// 1. INSTALL & ACTIVATE (Preserva reminders-cache entre atualizações do app)
// =========================================================================
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
      .then(() => {
        // Na primeira instalação ou em ambiente dev ativa imediatamente; em produção aguarda confirmação do usuário
        if (IS_DEV_HOST || !self.registration || !self.registration.active) {
          return self.skipWaiting();
        }
        return undefined;
      })
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== STATIC_CACHE && k !== REMINDERS_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

// =========================================================================
// 2. FETCH (Offline PWA sem interferir em Vite dev, /api/*, Range/Vídeos iOS ou Supabase)
// =========================================================================
self.addEventListener("fetch", (event) => {
  if (IS_DEV_HOST) return;
  const req = event.request;
  if (req.method !== "GET") return;

  // CRÍTICO iOS Safari: nunca intercepta Range requests (206 Partial Content) ou streams de vídeo/áudio
  if (
    req.headers.has("range") ||
    req.destination === "video" ||
    req.destination === "audio"
  ) {
    return;
  }

  const url = new URL(req.url);

  if (url.origin !== self.location.origin) return;
  if (
    /\.(mp4|webm|mov|m4v|mp3|ogg|wav)$/i.test(url.pathname) ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/.netlify/functions/") ||
    url.pathname.startsWith("/@") ||
    url.pathname.startsWith("/node_modules/") ||
    url.pathname.startsWith("/src/") ||
    url.pathname === "/sw.js" ||
    url.pathname === "/firebase-messaging-sw.js" ||
    url.pathname === "/index.css" ||
    (/\.(tsx?|jsx?)$/i.test(url.pathname) && !url.pathname.startsWith("/assets/"))
  ) {
    return;
  }

  // Nunca intercepta importação de CSS como módulo JS do Vite (evita erro de MIME type)
  if (req.destination === "script" && /\.css$/i.test(url.pathname)) {
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put("/index.html", clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match("/index.html"))
    );
    return;
  }

  // Bundles versionados com hash em /assets/: Cache-First (0ms em recargas repetidas)
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const clone = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // Mídias e fontes estáticas: Stale-While-Revalidate
  if (/\.(png|jpg|jpeg|webp|svg|ico|woff2?)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req)
          .then((res) => {
            if (res && res.status === 200 && res.type === "basic") {
              const clone = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(req, clone)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || net;
      })
    );
  }
});

// =========================================================================
// 3. HELPERS DE CACHE DEDICADO (reminders-cache)
// =========================================================================
async function readReminderJson(keyUrl, fallback) {
  try {
    const cache = await caches.open(REMINDERS_CACHE);
    const res = await cache.match(keyUrl);
    if (!res) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

async function writeReminderJson(keyUrl, data) {
  try {
    const cache = await caches.open(REMINDERS_CACHE);
    await cache.put(
      keyUrl,
      new Response(JSON.stringify(data), {
        headers: { "Content-Type": "application/json; charset=utf-8" },
      })
    );
  } catch {}
}

async function getFiredKeys() {
  const raw = await readReminderJson(FIRED_KEYS_URL, {});
  const now = Date.now();
  const cleaned = {};
  let changed = false;
  for (const [k, ts] of Object.entries(raw || {})) {
    const numTs = Number(ts) || 0;
    if (now - numTs <= FIRED_KEY_TTL_MS) {
      cleaned[k] = numTs;
    } else {
      changed = true;
    }
  }
  if (changed) {
    await writeReminderJson(FIRED_KEYS_URL, cleaned);
  }
  return cleaned;
}

async function markFiredKey(key) {
  if (!key) return;
  const map = await getFiredKeys();
  map[key] = Date.now();
  await writeReminderJson(FIRED_KEYS_URL, map);
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function formatLocalDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatLocalHHMM(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function buildFiredKey(tipo, id, dateStr, hhmm) {
  return `${String(tipo || "ALERT").toUpperCase()}|${String(id || "0")}|${dateStr}|${hhmm}`;
}

function parseLocalDateTime(dateStr, hhmm) {
  try {
    const [y, m, d] = String(dateStr).split("-").map(Number);
    const [hh, mm] = String(hhmm || "08:00").split(":").map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d, isNaN(hh) ? 8 : hh, isNaN(mm) ? 0 : mm, 0, 0);
  } catch {
    return null;
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// =========================================================================
// 4. COMPATIBILIDADE UNIVERSAL DE NOTIFICAÇÕES (showNotifSafe)
// =========================================================================
async function showNotifSafe(title, options = {}) {
  const safeTitle = String(title || "CardDigital GM");
  const isCritical = Boolean(options.critical || options.priority === "critical");
  const isMuted = Boolean(options.silent) && !isCritical;

  const fullOptions = {
    body: String(options.body || ""),
    icon: options.icon || DEFAULT_ICON,
    badge: options.badge || DEFAULT_BADGE,
    tag: options.tag || `gm-notif-${Date.now()}`,
    data: {
      ...(options.data || {}),
      url: normalizeAppUrl(options.url || (options.data && options.data.url) || "/"),
      reminderId: options.reminderId || (options.data && options.data.reminderId) || "",
      reminderType: options.reminderType || (options.data && options.data.reminderType) || "",
      title: safeTitle,
      body: String(options.body || ""),
      priority: isCritical ? "critical" : "normal",
      firedKey: options.firedKey || (options.data && options.data.firedKey) || "",
    },
    renotify: isCritical ? true : Boolean(options.renotify),
    requireInteraction: isCritical ? true : Boolean(options.requireInteraction),
    silent: isMuted,
  };

  if (!isMuted) {
    fullOptions.vibrate = Array.isArray(options.vibrate)
      ? options.vibrate
      : isCritical
      ? VIBRATE_CRITICAL
      : VIBRATE_INFO;
  }

  if (Array.isArray(options.actions) && options.actions.length > 0) {
    fullOptions.actions = options.actions.slice(0, 2);
  }

  try {
    await self.registration.showNotification(safeTitle, fullOptions);
    return true;
  } catch {
    // Fallback mínimo para navegadores com suporte restrito (ex: Safari / iOS / Edge legado)
    try {
      await self.registration.showNotification(safeTitle, {
        body: fullOptions.body,
        icon: fullOptions.icon,
        badge: fullOptions.badge,
        tag: fullOptions.tag,
        data: fullOptions.data,
      });
      return true;
    } catch {
      return false;
    }
  }
}

async function setBadgeSafe(count = 1) {
  try {
    if (self.navigator && typeof self.navigator.setAppBadge === "function") {
      await self.navigator.setAppBadge(count);
    }
  } catch {}
}

async function clearBadgeSafe() {
  try {
    if (self.navigator && typeof self.navigator.clearAppBadge === "function") {
      await self.navigator.clearAppBadge();
    }
  } catch {}
}

async function broadcastToClients(message) {
  try {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of list) {
      try {
        client.postMessage(message);
      } catch {}
    }
    return list;
  } catch {
    return [];
  }
}

async function hasVisibleClient() {
  try {
    const list = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    return list.some((c) => c.visibilityState === "visible");
  } catch {
    return false;
  }
}

// =========================================================================
// 5. MOTOR DE VERIFICAÇÃO EM SEGUNDO PLANO (checkBgReminders)
// =========================================================================
async function checkBgReminders(forceEvenIfVisible = false) {
  // Zero duplicação: se houver qualquer janela visível, a Camada 1 dispara em tempo real
  if (!forceEvenIfVisible && (await hasVisibleClient())) {
    return { skipped: true, reason: "visible_client" };
  }

  const state = await readReminderJson(REMINDERS_STATE_URL, {
    reminders: [],
    muted: false,
    soundId: "classic_chord",
    updatedAt: 0,
  });

  const reminders = Array.isArray(state.reminders) ? state.reminders : [];
  if (reminders.length === 0) return { fired: 0 };

  const firedMap = await getFiredKeys();
  const now = new Date();
  const nowMs = now.getTime();
  const todayStr = formatLocalDate(now);
  const currentTotalMin = now.getHours() * 60 + now.getMinutes();

  let firedCount = 0;

  for (const r of reminders) {
    if (!r || r.active === false || r.completed === true) continue;

    const rType = String(r.type || "ALARM").toUpperCase();
    const isCritical = r.priority === "critical" || rType === "ALARM" || rType === "SNOOZE" || rType === "PRE_START";
    const defaultActions =
      r.actionable !== false
        ? [
            { action: "complete", title: "✓ Concluir" },
            { action: "snooze_10", title: "⏰ Adiar 10 min" },
          ]
        : undefined;

    // A) Alarme com timestamp absoluto (ex: snooze de 10 min ou alarme exato)
    if (typeof r.scheduledAt === "number" && r.scheduledAt > 0) {
      const diffMs = nowMs - r.scheduledAt;
      if (diffMs >= 0 && diffMs <= BATTERY_TOLERANCE_MS) {
        const targetDate = new Date(r.scheduledAt);
        const fKey = buildFiredKey(rType, r.id, formatLocalDate(targetDate), formatLocalHHMM(targetDate));
        if (!firedMap[fKey]) {
          await showNotifSafe(r.title || "⏰ Lembrete · CardDigital GM", {
            body: r.body || "Horário programado atingido.",
            critical: isCritical,
            silent: state.muted,
            tag: `gm-${rType}-${r.id}`,
            url: r.url || "/",
            reminderId: r.id,
            reminderType: rType,
            firedKey: fKey,
            actions: defaultActions,
          });
          firedMap[fKey] = nowMs;
          firedCount++;
        }
      }
      continue;
    }

    // B) Lembrete de Véspera (dia anterior ao evento, a partir de 19:00)
    if (r.eveDate && r.eveDate === todayStr) {
      const eveMin = 19 * 60;
      const diffMin = currentTotalMin - eveMin;
      if (diffMin >= 0 && diffMin <= 180) {
        const fKey = buildFiredKey("VESPERA", r.id, todayStr, "19:00");
        if (!firedMap[fKey]) {
          await showNotifSafe(r.eveTitle || `📅 Amanhã: ${r.title || "Compromisso"}`, {
            body: r.eveBody || r.body || "Lembrete de véspera do seu agendamento.",
            critical: false,
            silent: state.muted,
            tag: `gm-vespera-${r.id}`,
            url: r.url || "/",
            reminderId: r.id,
            reminderType: "VESPERA",
            firedKey: fKey,
          });
          firedMap[fKey] = nowMs;
          firedCount++;
        }
      }
    }

    // C) Pré-início (30 min antes: janela SW de 45 min antes até 20 min depois)
    if (r.preStartEnabled && r.date && r.time) {
      const startDt = parseLocalDateTime(r.date, r.time);
      if (startDt) {
        const minToStart = (startDt.getTime() - nowMs) / 60000;
        if (minToStart <= 45 && minToStart >= -20) {
          const fKey = buildFiredKey("PRE30", r.id, r.date, r.time);
          if (!firedMap[fKey]) {
            await showNotifSafe(r.preStartTitle || `⏳ Em breve: ${r.title || "Compromisso"}`, {
              body: r.preStartBody || `Começa às ${r.time}. Prepare-se!`,
              critical: true,
              silent: state.muted,
              tag: `gm-pre30-${r.id}`,
              url: r.url || "/",
              reminderId: r.id,
              reminderType: "PRE30",
              firedKey: fKey,
              actions: defaultActions,
            });
            firedMap[fKey] = nowMs;
            firedCount++;
          }
        }
      }
    }

    // D) Contas / Recebimentos com vencimento no dia (a partir das 08:00 local)
    if ((rType === "EXPENSE_DUE" || rType === "RECEIVABLE_DUE") && r.date === todayStr) {
      const targetMin = 8 * 60;
      const diffMin = currentTotalMin - targetMin;
      if (diffMin >= 0 && diffMin <= 90) {
        const fKey = buildFiredKey(rType, r.id, todayStr, "08:00");
        if (!firedMap[fKey]) {
          await showNotifSafe(r.title || "💰 Vencimento Hoje · CardDigital GM", {
            body: r.body || "Você possui um lançamento financeiro vencendo hoje.",
            critical: rType === "EXPENSE_DUE",
            silent: state.muted,
            tag: `gm-due-${r.id}`,
            url: normalizeAppUrl(r.url || "/expenses"),
            reminderId: r.id,
            reminderType: rType,
            firedKey: fKey,
            actions: defaultActions,
          });
          firedMap[fKey] = nowMs;
          firedCount++;
        }
      }
      continue;
    }

    // E) Lembretes recorrentes diários (slots fixos 09:00, 14:00, 19:00 ou horários configurados)
    const slots = Array.isArray(r.slots) && r.slots.length > 0 ? r.slots : r.time ? [r.time] : [];
    if (r.date && r.date !== todayStr) continue;

    for (const slot of slots) {
      if (!/^\d{2}:\d{2}$/.test(String(slot))) continue;
      const [h, m] = String(slot).split(":").map(Number);
      const slotMin = h * 60 + m;
      const diffMin = currentTotalMin - slotMin;

      // Janela de tolerância de 90 min em segundo plano
      if (diffMin >= 0 && diffMin <= 90) {
        const fKey = buildFiredKey(rType, r.id, todayStr, slot);
        if (!firedMap[fKey]) {
          await showNotifSafe(r.title || "⏰ Alarme · CardDigital GM", {
            body: r.body || `Lembrete programado para ${slot}.`,
            critical: isCritical,
            silent: state.muted,
            tag: `gm-slot-${r.id}-${slot}`,
            url: r.url || "/",
            reminderId: r.id,
            reminderType: rType,
            firedKey: fKey,
            actions: defaultActions,
          });
          firedMap[fKey] = nowMs;
          firedCount++;
        }
      }
    }
  }

  if (firedCount > 0) {
    await writeReminderJson(FIRED_KEYS_URL, firedMap);
    await setBadgeSafe(firedCount);
  }

  return { fired: firedCount };
}

// =========================================================================
// 6. EVENTOS DE BACKGROUND SYNC & PERIODIC SYNC
// =========================================================================
self.addEventListener("sync", (event) => {
  if (event.tag === "bg-sync" || event.tag === "check-alarms") {
    event.waitUntil(checkBgReminders(false));
  }
});

self.addEventListener("periodicsync", (event) => {
  if (
    event.tag === "alarms-sync" ||
    event.tag === "daily-check" ||
    event.tag === "check-alarms-periodic"
  ) {
    event.waitUntil(checkBgReminders(false));
  }
});

// =========================================================================
// 7. CAMADA 3 — WEB PUSH REAL (APP 100% FECHADO)
// =========================================================================
self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data = {};
      if (event.data) {
        try {
          data = event.data.json();
        } catch {
          try {
            data = { body: event.data.text() };
          } catch {
            data = {};
          }
        }
      }

      const notif = data.notification || {};
      const title = data.title || notif.title || "CardDigital GM";
      const body = data.body || notif.body || "Você tem uma nova notificação.";
      const firedKey = data.firedKey || "";

      if (firedKey) {
        const firedMap = await getFiredKeys();
        if (firedMap[firedKey]) {
          return; // Zero duplicação
        }
        await markFiredKey(firedKey);
      }

      const state = await readReminderJson(REMINDERS_STATE_URL, { muted: false });
      const isCritical = Boolean(data.critical || data.priority === "critical");

      const normalizedUrl = normalizeAppUrl(data.url || (data.data && data.data.url) || "/");

      await showNotifSafe(title, {
        body,
        icon: data.icon || notif.icon || DEFAULT_ICON,
        badge: data.badge || DEFAULT_BADGE,
        tag: data.tag || `gm-push-${Date.now()}`,
        url: normalizedUrl,
        reminderId: data.reminderId || "",
        reminderType: data.reminderType || "PUSH",
        firedKey,
        critical: isCritical,
        silent: data.silent !== undefined ? Boolean(data.silent) : Boolean(state.muted),
        actions: Array.isArray(data.actions) ? data.actions : undefined,
        data: data.data || {},
      });

      await setBadgeSafe(1);

      // Notifica abas abertas para tocar som/modal em primeiro plano
      await broadcastToClients({
        t: "push_received",
        payload: {
          title,
          body,
          priority: isCritical ? "critical" : "normal",
          url: normalizedUrl,
          reminderId: data.reminderId || "",
          reminderType: data.reminderType || "PUSH",
          firedKey,
          timestamp: Date.now(),
        },
      });
    })()
  );
});

// =========================================================================
// 8. ROTAÇÃO AUTOMÁTICA DE ASSINATURA PUSH (pushsubscriptionchange)
// =========================================================================
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cached = await readReminderJson(VAPID_KEY_URL, null);
        const pubKey = cached && cached.publicKey ? String(cached.publicKey).trim() : "";
        if (!pubKey) return;

        const newSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pubKey),
        });

        const subJson = typeof newSub.toJSON === "function" ? newSub.toJSON() : null;
        if (!subJson) return;

        // Salva pendente para próximo login/abertura caso nenhuma aba esteja aberta
        await writeReminderJson(PENDING_SUB_URL, {
          subscription: subJson,
          rotatedAt: Date.now(),
        });

        // Avisa abas abertas para re-sincronizar no servidor/Supabase imediatamente
        await broadcastToClients({
          t: "push_rotated",
          sub: subJson,
        });
      } catch {}
    })()
  );
});

// =========================================================================
// 9. CLIQUES E BOTÕES DE AÇÃO NA NOTIFICAÇÃO (✓ Concluir / ⏰ Adiar 10 min)
// =========================================================================
self.addEventListener("notificationclick", (event) => {
  const notification = event.notification;
  const action = event.action || "";
  const data = notification.data || {};
  const reminderId = data.reminderId || "";
  const reminderType = data.reminderType || "";
  const targetUrl = normalizeAppUrl(data.url || "/");

  notification.close();

  event.waitUntil(
    (async () => {
      await clearBadgeSafe();

      if (action === "complete") {
        // Atualiza reminders-cache imediatamente mesmo com o app fechado
        const state = await readReminderJson(REMINDERS_STATE_URL, {
          reminders: [],
          muted: false,
          soundId: "classic_chord",
          updatedAt: Date.now(),
        });
        if (reminderId && Array.isArray(state.reminders)) {
          state.reminders = state.reminders.map((r) =>
            r && r.id === reminderId ? { ...r, active: false, completed: true } : r
          );
          state.updatedAt = Date.now();
          await writeReminderJson(REMINDERS_STATE_URL, state);
        }
        await broadcastToClients({
          t: "notif_action",
          action: "complete",
          reminderId,
          reminderType,
          timestamp: Date.now(),
        });
        return;
      }

      if (action === "snooze_10") {
        // Adia 10 minutos diretamente no reminders-cache (funciona com app fechado)
        const snoozeUntil = Date.now() + 10 * 60 * 1000;
        const state = await readReminderJson(REMINDERS_STATE_URL, {
          reminders: [],
          muted: false,
          soundId: "classic_chord",
          updatedAt: Date.now(),
        });
        const list = Array.isArray(state.reminders) ? state.reminders : [];
        list.push({
          id: `snooze-${reminderId || Date.now()}`,
          sourceId: reminderId,
          type: "SNOOZE",
          title: `⏰ Adiado: ${data.title || "Lembrete"}`,
          body: data.body || "Alarme adiado por 10 minutos.",
          scheduledAt: snoozeUntil,
          priority: "critical",
          active: true,
          completed: false,
          url: targetUrl,
          actionable: true,
        });
        state.reminders = list;
        state.updatedAt = Date.now();
        await writeReminderJson(REMINDERS_STATE_URL, state);

        // Registra um timer de apoio no SW enquanto vivo + broadcast para abas abertas
        await broadcastToClients({
          t: "notif_action",
          action: "snooze_10",
          reminderId,
          reminderType,
          snoozeUntil,
          title: data.title || "Lembrete",
          body: data.body || "",
          url: targetUrl,
        });
        return;
      }

      // Clique no corpo da notificação: foca janela existente ou abre o app
      const clientsList = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of clientsList) {
        if ("focus" in client) {
          try {
            await client.focus();
            client.postMessage({
              t: "notif_open",
              url: targetUrl,
              reminderId,
              reminderType,
            });
            return;
          } catch {}
        }
      }

      if (self.clients.openWindow) {
        try {
          await self.clients.openWindow(targetUrl);
        } catch {}
      }
    })()
  );
});

// =========================================================================
// 10. CANAL DE MENSAGENS COM O APP (SYNC_REMINDERS, TESTES, LOGOUT LIMPO)
// =========================================================================
self.addEventListener("message", (event) => {
  const msg = event.data || {};
  const type = msg.type || "";

  if (type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (type === "PING") {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ ok: true, version: SW_VERSION });
    }
    return;
  }

  if (type === "SYNC_REMINDERS") {
    event.waitUntil(
      (async () => {
        const nextState = {
          reminders: Array.isArray(msg.reminders) ? msg.reminders : [],
          muted: Boolean(msg.muted),
          soundId: typeof msg.soundId === "string" ? msg.soundId : "classic_chord",
          updatedAt: Date.now(),
        };
        await writeReminderJson(REMINDERS_STATE_URL, nextState);

        if (msg.firedKeys && typeof msg.firedKeys === "object") {
          const existing = await getFiredKeys();
          const merged = { ...existing, ...msg.firedKeys };
          await writeReminderJson(FIRED_KEYS_URL, merged);
        }
      })()
    );
    return;
  }

  if (type === "MARK_FIRED_KEY" && msg.key) {
    event.waitUntil(markFiredKey(String(msg.key)));
    return;
  }

  if (type === "SET_VAPID_KEY" && msg.publicKey) {
    event.waitUntil(writeReminderJson(VAPID_KEY_URL, { publicKey: String(msg.publicKey).trim() }));
    return;
  }

  if (type === "GET_PENDING_SUB") {
    event.waitUntil(
      (async () => {
        const pending = await readReminderJson(PENDING_SUB_URL, null);
        if (event.ports && event.ports[0]) {
          event.ports[0].postMessage({ pending });
        } else if (event.source && typeof event.source.postMessage === "function") {
          event.source.postMessage({ t: "pending_sub_result", pending });
        }
      })()
    );
    return;
  }

  if (type === "CLEAR_PENDING_SUB") {
    event.waitUntil(
      caches
        .open(REMINDERS_CACHE)
        .then((c) => c.delete(PENDING_SUB_URL))
        .catch(() => {})
    );
    return;
  }

  if (type === "CLEAR_SENSITIVE_CACHES") {
    event.waitUntil(
      (async () => {
        await caches.delete(REMINDERS_CACHE).catch(() => {});
        await clearBadgeSafe();
      })()
    );
    return;
  }

  if (type === "CHECK_BG_REMINDERS" || type === "CHECK_ALARMS_NOW" || type === "START_BACKGROUND_SYNC") {
    event.waitUntil(checkBgReminders(Boolean(msg.force)));
    return;
  }

  if (type === "SHOW_NOTIFICATION" || type === "TEST_NOTIFICATION") {
    event.waitUntil(
      showNotifSafe(msg.title || "CardDigital GM", {
        body: msg.body || "Notificação do sistema.",
        icon: msg.icon || DEFAULT_ICON,
        badge: msg.badge || DEFAULT_BADGE,
        tag: msg.tag || `gm-sw-notif-${Date.now()}`,
        url: msg.url || "/",
        critical: Boolean(msg.critical || msg.priority === "critical"),
        silent: Boolean(msg.silent),
        actions: Array.isArray(msg.actions) ? msg.actions : undefined,
        reminderId: msg.reminderId || "",
        reminderType: msg.reminderType || "TEST",
      })
    );
    return;
  }

  if (type === "SCHEDULE_TEST_NOTIFICATION") {
    const delayMs = Math.max(500, Math.min(30000, Number(msg.delayMs || 5000)));
    event.waitUntil(
      new Promise((resolve) => {
        setTimeout(async () => {
          await showNotifSafe(msg.title || "⏰ Alarme de Teste (5s) · CardDigital GM", {
            body: msg.body || "Alarme em segundo plano disparado com sucesso!",
            icon: msg.icon || DEFAULT_ICON,
            badge: msg.badge || DEFAULT_BADGE,
            tag: msg.tag || `gm-test-5s-${Date.now()}`,
            url: normalizeAppUrl(msg.url || "/configuracoes"),
            critical: Boolean(msg.critical !== false),
            silent: Boolean(msg.silent),
            actions: Array.isArray(msg.actions)
              ? msg.actions
              : [
                  { action: "complete", title: "✓ Concluir" },
                  { action: "snooze_10", title: "⏰ Adiar 10 min" },
                ],
            reminderId: msg.reminderId || `test-5s-${Date.now()}`,
            reminderType: "TEST_ALARM",
          });
          await setBadgeSafe(1);
          resolve();
        }, delayMs);
      })
    );
  }
});
