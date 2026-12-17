// lib/notificationEngine.ts
// Arquitetura Completa de Notificações em 4 Camadas (CardDigital GM)
// Camada 1: Tempo Real (Web Worker 500ms + fallback 1000ms + eventos imediatos)
// Camada 2: Service Worker 2º Plano (reminders-cache + bg-sync + periodicSync + 90 min)
// Camada 3: Web Push VAPID Real (App 100% fechado + rotação automática + Supabase)
// Camada 4: Nativo Android / iOS (Capacitor LocalNotifications)

import { supabase } from "./supabase";
import { getAlarms, getBudgetRemindersEnabled, markAlarmAsTriggered } from "./alarmSystem";
import {
  playNotificationSound,
  startAlarmRingtone,
  stopAlarmRingtone,
  unlockAudioContext,
} from "./audio";
import {
  addInAppNotificationItem,
  OFFICIAL_APP_FAVICON,
  getUserRegisteredLogo,
  sendAppSystemNotif,
} from "./realNotification";
import {
  isNativeCapacitor,
  getNativePlatform,
  syncNativeAlarmsBatch,
  scheduleNativeTestAlarm5s,
  cancelAllNativeAlarms,
  bindNativeLifecycleListeners,
  getNativePermissionsStatus,
  type NativePermissionStatus,
} from "./nativeNotifications";

export type NotificationPlatform =
  | "native_android"
  | "native_ios"
  | "android_pwa"
  | "ios_pwa"
  | "ios_web"
  | "windows_pwa"
  | "macos_pwa"
  | "desktop_pwa"
  | "web";

export interface SyncedReminder {
  id: string;
  sourceId?: string;
  type: "ALARM" | "BUDGET" | "NOTE" | "EXPENSE_DUE" | "RECEIVABLE_DUE" | "DAILY_RECURRING" | "SNOOZE";
  title: string;
  body: string;
  priority: "normal" | "critical";
  date?: string | null;
  time?: string | null;
  slots?: string[];
  eveDate?: string | null;
  eveTitle?: string;
  eveBody?: string;
  preStartEnabled?: boolean;
  preStartTitle?: string;
  preStartBody?: string;
  scheduledAt?: number;
  url?: string;
  active: boolean;
  completed?: boolean;
  actionable?: boolean;
}

export interface CriticalAlarmEventDetail {
  id: string;
  type: string;
  title: string;
  body: string;
  priority: "normal" | "critical";
  url?: string;
  firedKey: string;
  timestamp: number;
}

export interface NotificationEngineStatus {
  platform: NotificationPlatform;
  isIosWeb: boolean;
  isStandalone: boolean;
  notificationSupported: boolean;
  permission: NotificationPermission | "unsupported";
  swRegistered: boolean;
  pushSubscribed: boolean;
  pushEndpoint: string | null;
  storagePersisted: boolean;
  muted: boolean;
  workerActive: boolean;
  remindersCount: number;
  nativeStatus: NativePermissionStatus;
}

const FIRED_KEYS_STORAGE = "gm_notif_fired_keys_v2";
const SNOOZE_STORAGE = "gm_notif_snoozes_v2";
const EXTRA_REMINDERS_STORAGE = "gm_notif_extra_reminders_v2";
const PUSH_ENDPOINT_STORAGE = "gm_push_endpoint_v2";
const FIRED_KEY_TTL_MS = 10 * 24 * 60 * 60 * 1000; // 10 dias

const VIBRATE_CRITICAL = [500, 180, 500, 180, 500, 180, 500];
const VIBRATE_INFO = [300, 120, 300, 120, 300];
const RECURRING_DEFAULT_SLOTS = ["09:00", "14:00", "19:00"];

let engineStarted = false;
let currentContext: { userId: string | null; tenantId: string | null; userEmail?: string | null } = {
  userId: null,
  tenantId: null,
  userEmail: null,
};
let tickWorker: Worker | null = null;
let fallbackIntervalId: ReturnType<typeof setInterval> | null = null;
let lastTickMs = 0;
let lastSyncSignature = "";
let unbindNative: (() => void) | null = null;
let swMessageBound = false;
let eventListenersBound = false;
let cachedVapidPublicKey = "";

// =========================================================================
// 1. DETECÇÃO DE PLATAFORMA & HELPERS BASE64URL
// =========================================================================
export function detectNotificationPlatform(): NotificationPlatform {
  if (typeof window === "undefined") return "web";

  if (isNativeCapacitor()) {
    return getNativePlatform() === "ios" ? "native_ios" : "native_android";
  }

  const ua = navigator.userAgent || "";
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(ua);
  const isWindows = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua) && !isIOS;
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;

  if (isIOS) return isStandalone ? "ios_pwa" : "ios_web";
  if (isAndroid) return isStandalone ? "android_pwa" : "web";
  if (isStandalone) {
    if (isWindows) return "windows_pwa";
    if (isMac) return "macos_pwa";
    return "desktop_pwa";
  }
  return "web";
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function formatLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatLocalHHMM(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function subtractOneDay(dateStr: string): string | null {
  try {
    const [y, m, d] = dateStr.split("-").map(Number);
    if (!y || !m || !d) return null;
    const dt = new Date(y, m - 1, d - 1);
    return formatLocalDate(dt);
  } catch {
    return null;
  }
}

function parseLocalDateTime(dateStr: string, hhmm: string): Date | null {
  try {
    const [y, m, d] = dateStr.split("-").map(Number);
    const [hh, mm] = hhmm.split(":").map(Number);
    if (!y || !m || !d || Number.isNaN(hh) || Number.isNaN(mm)) return null;
    return new Date(y, m - 1, d, hh, mm, 0, 0);
  } catch {
    return null;
  }
}

export function buildDeterministicFiredKey(
  tipo: string,
  id: string,
  dateStr: string,
  hhmm: string
): string {
  return `${String(tipo || "ALERT").toUpperCase()}|${String(id || "0")}|${dateStr}|${hhmm}`;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function normalizeVapidKey(key: string): string {
  return String(key || "").trim().replace(/=+$/g, "");
}

function isUserMuted(): boolean {
  try {
    return localStorage.getItem("gm.notificationsMuted") === "true";
  } catch {
    return false;
  }
}

// =========================================================================
// 2. HISTÓRICO DE CHAVES DISPARADAS (Zero Duplicação + Limpeza 10 dias)
// =========================================================================
function getFiredKeysMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(FIRED_KEYS_STORAGE);
    const parsed = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const now = Date.now();
    const clean: Record<string, number> = {};
    let pruned = false;
    for (const [k, ts] of Object.entries(parsed)) {
      const nTs = Number(ts) || 0;
      if (now - nTs <= FIRED_KEY_TTL_MS) {
        clean[k] = nTs;
      } else {
        pruned = true;
      }
    }
    if (pruned) {
      localStorage.setItem(FIRED_KEYS_STORAGE, JSON.stringify(clean));
    }
    return clean;
  } catch {
    return {};
  }
}

function hasFiredKey(key: string): boolean {
  if (!key) return false;
  return Boolean(getFiredKeysMap()[key]);
}

function recordFiredKey(key: string) {
  if (!key) return;
  try {
    const map = getFiredKeysMap();
    map[key] = Date.now();
    localStorage.setItem(FIRED_KEYS_STORAGE, JSON.stringify(map));
    void postMessageToSW({ type: "MARK_FIRED_KEY", key });
  } catch {}
}

// =========================================================================
// 3. ADIAR 10 MINUTOS & CONCLUIR (Ações de Alarme)
// =========================================================================
function getStoredSnoozes(): SyncedReminder[] {
  try {
    const raw = localStorage.getItem(SNOOZE_STORAGE);
    const arr = raw ? (JSON.parse(raw) as SyncedReminder[]) : [];
    const now = Date.now();
    // Mantém apenas snoozes ativos ou recentes (até 90 min após disparo)
    const valid = arr.filter(
      (s) => s && s.active !== false && !s.completed && (!s.scheduledAt || now - s.scheduledAt <= 90 * 60 * 1000)
    );
    if (valid.length !== arr.length) {
      localStorage.setItem(SNOOZE_STORAGE, JSON.stringify(valid));
    }
    return valid;
  } catch {
    return [];
  }
}

function saveStoredSnoozes(list: SyncedReminder[]) {
  try {
    localStorage.setItem(SNOOZE_STORAGE, JSON.stringify(list));
  } catch {}
}

export function snoozeReminder10Min(item: {
  id: string;
  title: string;
  body: string;
  url?: string;
}): SyncedReminder {
  stopAlarmRingtone();
  const snoozeUntil = Date.now() + 10 * 60 * 1000;
  const entry: SyncedReminder = {
    id: `snooze-${item.id}-${snoozeUntil}`,
    sourceId: item.id,
    type: "SNOOZE",
    title: item.title.startsWith("⏰") ? item.title : `⏰ Adiado: ${item.title}`,
    body: item.body || "Lembrete adiado por 10 minutos.",
    priority: "critical",
    scheduledAt: snoozeUntil,
    url: item.url || "/",
    active: true,
    completed: false,
    actionable: true,
  };
  const current = getStoredSnoozes();
  saveStoredSnoozes([...current, entry]);
  void syncRemindersToAllLayers(true);
  return entry;
}

export function completeReminderAction(reminderId: string) {
  stopAlarmRingtone();
  if (!reminderId) return;
  try {
    markAlarmAsTriggered(reminderId);
  } catch {}
  const currentSnoozes = getStoredSnoozes();
  const nextSnoozes = currentSnoozes.filter((s) => s.id !== reminderId && s.sourceId !== reminderId);
  if (nextSnoozes.length !== currentSnoozes.length) {
    saveStoredSnoozes(nextSnoozes);
  }
  void syncRemindersToAllLayers(true);
}

/**
 * Permite que páginas (Despesas, Financeiro, Orçamentos) publiquem lembretes extras
 * como contas a vencer às 08:00 ou cadastros pendentes (09:00, 14:00, 19:00).
 */
export function setExtraDomainReminders(reminders: SyncedReminder[]) {
  try {
    localStorage.setItem(EXTRA_REMINDERS_STORAGE, JSON.stringify(reminders || []));
    void syncRemindersToAllLayers();
  } catch {}
}

function getExtraDomainReminders(): SyncedReminder[] {
  try {
    const raw = localStorage.getItem(EXTRA_REMINDERS_STORAGE);
    return raw ? (JSON.parse(raw) as SyncedReminder[]) : [];
  } catch {
    return [];
  }
}

export function collectAllReminders(): SyncedReminder[] {
  const list: SyncedReminder[] = [];
  const budgetRemindersEnabled = getBudgetRemindersEnabled();

  try {
    const rawAlarms = getAlarms();
    for (const a of rawAlarms) {
      if (!a || !a.active) continue;
      if (a.type === "BUDGET" && !budgetRemindersEnabled) continue;

      const isNote = a.type === "NOTE";
      const isExpense = a.type === "EXPENSE";
      const rType: SyncedReminder["type"] = isNote
        ? "NOTE"
        : isExpense
        ? "EXPENSE_DUE"
        : "BUDGET";

      const title = isNote
        ? `📝 Lembrete: ${a.clientName}`
        : isExpense
        ? `💰 Vencimento: ${a.clientName}`
        : `📋 Produção / Orçamento: ${a.clientName}`;

      const body = isNote
        ? `Nota programada para ${a.time}.`
        : isExpense
        ? `Conta programada para ${a.date || "hoje"} às ${a.time || "08:00"}.`
        : `Acompanhamento do orçamento de ${a.clientName} (${a.time}).`;

      const eveDate = a.date ? subtractOneDay(a.date) : null;

      list.push({
        id: a.id,
        sourceId: a.budgetId,
        type: rType,
        title,
        body,
        priority: isNote || isExpense ? "critical" : "normal",
        date: a.date || null,
        time: a.time || (isExpense ? "08:00" : "09:00"),
        slots: a.time ? [a.time] : isExpense ? ["08:00"] : RECURRING_DEFAULT_SLOTS,
        eveDate,
        eveTitle: eveDate ? `📅 Amanhã: ${a.clientName}` : undefined,
        eveBody: eveDate ? `Lembrete de véspera para amanhã (${a.date}).` : undefined,
        preStartEnabled: Boolean(a.date && a.time),
        preStartTitle: `⏳ Em 30 min: ${a.clientName}`,
        preStartBody: `Agendado para ${a.time}.`,
        url: isNote ? "/notes" : isExpense ? "/expenses" : "/budgets",
        active: true,
        completed: false,
        actionable: true,
      });
    }
  } catch {}

  const extras = getExtraDomainReminders();
  for (const e of extras) {
    if (e && e.active && !e.completed) list.push(e);
  }

  const snoozes = getStoredSnoozes();
  for (const s of snoozes) {
    if (s && s.active && !s.completed) list.push(s);
  }

  return list;
}

// =========================================================================
// 4. CAMADA 2 — SERVICE WORKER BRIDGE (SYNC_REMINDERS + bg-sync + periodicSync)
// =========================================================================
export async function getActiveSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    let reg = await navigator.serviceWorker.getRegistration("/");
    if (!reg) {
      reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    }
    return reg || (await navigator.serviceWorker.ready);
  } catch {
    return null;
  }
}

async function postMessageToSW(payload: Record<string, unknown>): Promise<boolean> {
  try {
    const reg = await getActiveSwRegistration();
    const target = reg?.active || navigator.serviceWorker?.controller;
    if (!target) return false;
    target.postMessage(payload);
    return true;
  } catch {
    return false;
  }
}

export async function registerBackgroundSyncChannels(): Promise<void> {
  const reg = await getActiveSwRegistration();
  if (!reg) return;

  // One-off Background Sync
  try {
    const syncMgr = (reg as unknown as { sync?: { register: (tag: string) => Promise<void> } }).sync;
    if (syncMgr && typeof syncMgr.register === "function") {
      await syncMgr.register("bg-sync");
    }
  } catch {}

  // Periodic Background Sync (alarms-sync 15 min + daily-check 60 min)
  try {
    const pSync = (
      reg as unknown as {
        periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
      }
    ).periodicSync;
    if (pSync && typeof pSync.register === "function") {
      await pSync.register("alarms-sync", { minInterval: 15 * 60 * 1000 });
      await pSync.register("daily-check", { minInterval: 60 * 60 * 1000 });
    }
  } catch {}
}

/**
 * Sincroniza lembretes para Camada 2 (Service Worker reminders-cache) e Camada 4 (Capacitor Native)
 * usando assinatura JSON para evitar envios redundantes.
 */
export async function syncRemindersToAllLayers(force = false): Promise<void> {
  const reminders = collectAllReminders();
  const muted = isUserMuted();
  const soundId = localStorage.getItem("gm.notificationSound") || "classic_chord";

  const signature = JSON.stringify({
    muted,
    soundId,
    r: reminders.map((x) => [x.id, x.type, x.date, x.time, x.scheduledAt, x.active, x.completed]),
  });

  if (!force && signature === lastSyncSignature) return;
  lastSyncSignature = signature;

  const firedKeys = getFiredKeysMap();

  // Camada 2: Service Worker
  await postMessageToSW({
    type: "SYNC_REMINDERS",
    reminders,
    muted,
    soundId,
    firedKeys,
  });

  // Camada 3: Servidor Web Push & Cron de App 100% Fechado (/api/push/sync-reminders + Supabase)
  let storedEndpoint = "";
  try {
    storedEndpoint = localStorage.getItem(PUSH_ENDPOINT_STORAGE) || "";
  } catch {}

  const nowSyncMs = Date.now();
  const lastServerSyncMs = (globalThis as unknown as { __gmLastServerPushSyncMs?: number }).__gmLastServerPushSyncMs || 0;
  const shouldSyncServer = force || nowSyncMs - lastServerSyncMs >= 3000;

  if (shouldSyncServer && (storedEndpoint || currentContext.userId)) {
    (globalThis as unknown as { __gmLastServerPushSyncMs?: number }).__gmLastServerPushSyncMs = nowSyncMs;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
    void getAuthHeaders()
      .then((headers) =>
        fetch("/api/push/sync-reminders", {
          method: "POST",
          headers,
          keepalive: true,
          body: JSON.stringify({
            endpoint: storedEndpoint || undefined,
            userId: currentContext.userId || undefined,
            tenantId: currentContext.tenantId || undefined,
            userEmail: currentContext.userEmail || undefined,
            timezone,
            muted,
            reminders: reminders.slice(0, 150),
            firedKeys,
          }),
        })
      )
      .catch(() => {});

    // Backup resiliente direto via Supabase (caso o dispositivo esteja conectado ao banco)
    if (storedEndpoint && currentContext.userId) {
      void Promise.resolve(
        supabase
          .from("push_subscriptions")
          .update({
            reminders_json: reminders.slice(0, 150),
            fired_keys_json: firedKeys,
            timezone,
            muted,
            updated_at: new Date().toISOString(),
          })
          .eq("endpoint", storedEndpoint)
      ).catch(() => {});
    }
  }

  // Camada 4: Nativo Android / iOS (Capacitor)
  if (isNativeCapacitor()) {
    await syncNativeAlarmsBatch(reminders);
  }
}

// =========================================================================
// 5. CAMADA 1 — MOTOR EM TEMPO REAL (rtAlarmTick + Web Worker 500ms)
// =========================================================================
function dispatchForegroundAlert(
  reminder: SyncedReminder,
  firedKey: string,
  overrideTitle?: string,
  overrideBody?: string,
  overrideCritical?: boolean
) {
  const title = overrideTitle || reminder.title;
  const body = overrideBody || reminder.body;
  const isCritical = overrideCritical ?? reminder.priority === "critical";
  const muted = isUserMuted();

  recordFiredKey(firedKey);

  // 1. Sino / histórico in-app
  addInAppNotificationItem({
    title,
    message: body,
    type: isCritical ? "alarm" : "system",
  });

  // 2. Modal / Toast em primeiro plano
  window.dispatchEvent(
    new CustomEvent<CriticalAlarmEventDetail>("gm_critical_alarm_fired", {
      detail: {
        id: reminder.id,
        type: reminder.type,
        title,
        body,
        priority: isCritical ? "critical" : "normal",
        url: reminder.url || "/",
        firedKey,
        timestamp: Date.now(),
      },
    })
  );

  // 3. Áudio (alarme crítico contínuo até 2 min; informativo 1 toque; respeita mudo)
  if (!muted) {
    if (isCritical) {
      startAlarmRingtone(undefined, 120000, false);
    } else {
      playNotificationSound();
    }
  }

  // 4. Vibração
  if (!muted && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(isCritical ? VIBRATE_CRITICAL : VIBRATE_INFO);
    } catch {}
  }

  // 5. Notificação do Sistema Operacional (sendAppSystemNotif)
  void sendAppSystemNotif({
    title,
    body,
    priority: isCritical ? "critical" : "normal",
    silent: muted && !isCritical,
    tag: `gm-fg-${reminder.type}-${reminder.id}`,
    url: reminder.url || "/",
    reminderId: reminder.id,
    reminderType: reminder.type,
    firedKey,
    actions:
      reminder.actionable !== false
        ? [
            { action: "complete", title: "✓ Concluir" },
            { action: "snooze_10", title: "⏰ Adiar 10 min" },
          ]
        : undefined,
  });

  // 6. Espelha via Web Push real para todos os outros dispositivos logados (mesmo fechados)
  if (currentContext.tenantId || currentContext.userId || currentContext.userEmail) {
    let excludeEndpoint = "";
    try {
      excludeEndpoint = localStorage.getItem(PUSH_ENDPOINT_STORAGE) || "";
    } catch {}
    void getAuthHeaders()
      .then((headers) =>
        fetch("/api/push/dispatch", {
          method: "POST",
          headers,
          keepalive: true,
          body: JSON.stringify({
            userId: currentContext.userId || undefined,
            tenantId: currentContext.tenantId || undefined,
            userEmail: currentContext.userEmail || undefined,
            excludeEndpoint: excludeEndpoint || undefined,
            title,
            body,
            priority: isCritical ? "critical" : "normal",
            silent: muted && !isCritical,
            tag: `gm-fg-${reminder.type}-${reminder.id}`,
            url: reminder.url || "/",
            reminderId: reminder.id,
            reminderType: reminder.type,
            firedKey,
          }),
        })
      )
      .catch(() => {});
  }
}

export function rtAlarmTick(bypassThrottle = false): void {
  if (typeof window === "undefined") return;

  const nowMs = Date.now();
  const minInterval = document.hidden ? 900 : 350;
  if (!bypassThrottle && nowMs - lastTickMs < minInterval) return;
  lastTickMs = nowMs;

  const reminders = collectAllReminders();
  if (reminders.length === 0) return;

  const now = new Date(nowMs);
  const todayStr = formatLocalDate(now);
  const currentTotalMin = now.getHours() * 60 + now.getMinutes();

  for (const r of reminders) {
    if (!r || !r.active || r.completed) continue;

    // A) Timestamp absoluto (ex: adiar 10 min)
    if (typeof r.scheduledAt === "number" && r.scheduledAt > 0) {
      const diffMs = nowMs - r.scheduledAt;
      if (diffMs >= 0 && diffMs <= 90 * 60 * 1000) {
        const dt = new Date(r.scheduledAt);
        const fKey = buildDeterministicFiredKey(r.type, r.id, formatLocalDate(dt), formatLocalHHMM(dt));
        if (!hasFiredKey(fKey)) {
          dispatchForegroundAlert(r, fKey);
          // Remove snooze já disparado
          if (r.type === "SNOOZE") {
            const remaining = getStoredSnoozes().filter((s) => s.id !== r.id);
            saveStoredSnoozes(remaining);
            void syncRemindersToAllLayers(true);
          }
        }
      }
      continue;
    }

    // B) Véspera (dia anterior a partir de 19:00)
    if (r.eveDate && r.eveDate === todayStr) {
      const diffMin = currentTotalMin - 19 * 60;
      if (diffMin >= 0 && diffMin <= 180) {
        const fKey = buildDeterministicFiredKey("VESPERA", r.id, todayStr, "19:00");
        if (!hasFiredKey(fKey)) {
          dispatchForegroundAlert(
            r,
            fKey,
            r.eveTitle || `📅 Amanhã: ${r.title}`,
            r.eveBody || r.body,
            false
          );
        }
      }
    }

    // C) Pré-início (30 min antes com tolerância de -5 min em 1º plano)
    if (r.preStartEnabled && r.date && r.time) {
      const startDt = parseLocalDateTime(r.date, r.time);
      if (startDt) {
        const minToStart = (startDt.getTime() - nowMs) / 60000;
        if (minToStart <= 30 && minToStart >= -5) {
          const fKey = buildDeterministicFiredKey("PRE30", r.id, r.date, r.time);
          if (!hasFiredKey(fKey)) {
            dispatchForegroundAlert(
              r,
              fKey,
              r.preStartTitle || `⏳ Em 30 min: ${r.title}`,
              r.preStartBody || `Começa às ${r.time}.`,
              true
            );
          }
        }
      }
    }

    // D) Contas / Recebimentos com vencimento no dia (a partir das 08:00 local)
    if ((r.type === "EXPENSE_DUE" || r.type === "RECEIVABLE_DUE") && r.date === todayStr) {
      const diffMin = currentTotalMin - 8 * 60;
      if (diffMin >= 0 && diffMin <= 90) {
        const fKey = buildDeterministicFiredKey(r.type, r.id, todayStr, "08:00");
        if (!hasFiredKey(fKey)) {
          dispatchForegroundAlert(r, fKey, r.title, r.body, r.type === "EXPENSE_DUE");
        }
      }
      continue;
    }

    // E) Slots recorrentes / horários configurados
    if (r.date && r.date !== todayStr) continue;
    const slots = Array.isArray(r.slots) && r.slots.length > 0 ? r.slots : r.time ? [r.time] : [];
    for (const slot of slots) {
      if (!/^\d{2}:\d{2}$/.test(slot)) continue;
      const [h, m] = slot.split(":").map(Number);
      const diffMin = currentTotalMin - (h * 60 + m);
      // Tolerância de 45 min em 1º plano (para abas recém-restauradas)
      if (diffMin >= 0 && diffMin <= 45) {
        const fKey = buildDeterministicFiredKey(r.type, r.id, todayStr, slot);
        if (!hasFiredKey(fKey)) {
          dispatchForegroundAlert(r, fKey);
          try {
            markAlarmAsTriggered(r.id);
          } catch {}
        }
      }
    }
  }
}

function startForegroundWorker() {
  if (typeof window === "undefined") return;

  // Web Worker dedicado de 500ms com revogação imediata da Blob URL
  if (!tickWorker && typeof Worker !== "undefined" && typeof Blob !== "undefined") {
    try {
      const workerCode = `
        var _t = setInterval(function(){ postMessage('tick'); }, 500);
        onmessage = function(e){ if (e.data === 'stop') { clearInterval(_t); close(); } };
      `;
      const blob = new Blob([workerCode], { type: "application/javascript" });
      const blobUrl = URL.createObjectURL(blob);
      tickWorker = new Worker(blobUrl);
      URL.revokeObjectURL(blobUrl); // Revoga imediatamente após instanciar
      tickWorker.onmessage = () => rtAlarmTick(false);
      tickWorker.onerror = () => {
        try {
          tickWorker?.terminate();
        } catch {}
        tickWorker = null;
      };
    } catch {
      tickWorker = null;
    }
  }

  // Fallback setInterval de 1000ms
  if (!fallbackIntervalId) {
    fallbackIntervalId = setInterval(() => rtAlarmTick(false), 1000);
  }

  // Eventos imediatos: visibilitychange, focus, pageshow e online
  if (!eventListenersBound) {
    eventListenersBound = true;
    const immediateCheck = () => rtAlarmTick(true);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        immediateCheck();
      } else {
        // Ao minimizar/fechar o app no celular ou desktop, garante que o servidor tem os alarmes atualizados
        void syncRemindersToAllLayers(false);
      }
    });
    window.addEventListener("pagehide", () => {
      void syncRemindersToAllLayers(false);
    });
    window.addEventListener("focus", immediateCheck);
    window.addEventListener("pageshow", immediateCheck);
    window.addEventListener("online", () => {
      immediateCheck();
      void syncRemindersToAllLayers(true);
    });
  }
}

function stopForegroundWorker() {
  if (tickWorker) {
    try {
      tickWorker.postMessage("stop");
      tickWorker.terminate();
    } catch {}
    tickWorker = null;
  }
  if (fallbackIntervalId) {
    clearInterval(fallbackIntervalId);
    fallbackIntervalId = null;
  }
}

// =========================================================================
// 6. CAMADA 3 — WEB PUSH REAL (VAPID + SUPABASE + ROTAÇÃO + AUTO-HEAL)
// =========================================================================
export async function fetchServerVapidPublicKey(): Promise<string> {
  if (cachedVapidPublicKey) return cachedVapidPublicKey;

  try {
    const res = await fetch("/api/push/vapid-public-key", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      if (data?.publicKey) {
        cachedVapidPublicKey = String(data.publicKey).trim();
        await postMessageToSW({ type: "SET_VAPID_KEY", publicKey: cachedVapidPublicKey });
        return cachedVapidPublicKey;
      }
    }
  } catch {}

  const envFallback = String(import.meta.env.VITE_VAPID_PUBLIC_KEY || "").trim();
  if (envFallback) {
    cachedVapidPublicKey = envFallback;
    await postMessageToSW({ type: "SET_VAPID_KEY", publicKey: cachedVapidPublicKey });
  }
  return cachedVapidPublicKey;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) headers["Authorization"] = `Bearer ${token}`;
  } catch {}
  return headers;
}

function resolveUserEmail(ctx: { userEmail?: string | null }): string | null {
  if (ctx.userEmail && ctx.userEmail.includes("@")) return ctx.userEmail.trim().toLowerCase();
  try {
    const stored = localStorage.getItem("gm_last_email") || localStorage.getItem("gm.last_email") || "";
    if (stored.includes("@")) return stored.trim().toLowerCase();
  } catch {}
  return null;
}

async function persistPushSubscription(
  subJson: PushSubscriptionJSON,
  ctx: { userId: string | null; tenantId: string | null; userEmail?: string | null },
  vapidKey: string
): Promise<boolean> {
  const endpoint = String(subJson.endpoint || "").trim();
  const p256dh = String(subJson.keys?.p256dh || "").trim();
  const auth = String(subJson.keys?.auth || "").trim();
  if (!endpoint || !p256dh || !auth) return false;

  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo";
  const platform = detectNotificationPlatform();
  const userAgent = navigator.userAgent || "unknown";
  const userEmail = resolveUserEmail(ctx);

  try {
    localStorage.setItem(PUSH_ENDPOINT_STORAGE, endpoint);
  } catch {}

  let serverOk = false;
  // 1. Persiste no servidor Web Push (/api/push/subscribe) com token do usuário para espelhar no Supabase
  try {
    const headers = await getAuthHeaders();
    const res = await fetch("/api/push/subscribe", {
      method: "POST",
      headers,
      body: JSON.stringify({
        endpoint,
        p256dh,
        auth,
        userId: ctx.userId,
        tenantId: ctx.tenantId,
        userEmail,
        timezone,
        platform,
        userAgent,
      }),
    });
    serverOk = res.ok;
  } catch {}

  // 2. Persiste por dispositivo no Supabase (tabela push_subscriptions)
  if (ctx.userId) {
    try {
      const upsertRow: Record<string, any> = {
        endpoint,
        p256dh,
        auth,
        user_id: ctx.userId,
        tenant_id: ctx.tenantId,
        user_email: userEmail,
        timezone,
        platform,
        user_agent: userAgent.slice(0, 300),
        vapid_public_key: vapidKey || null,
        active: true,
        updated_at: new Date().toISOString(),
      };
      const { error } = await supabase
        .from("push_subscriptions")
        .upsert(upsertRow, { onConflict: "endpoint" });

      if (error) {
        // Fallback caso a coluna user_email ainda não tenha sido adicionada no Supabase
        delete upsertRow.user_email;
        await supabase.from("push_subscriptions").upsert(upsertRow, { onConflict: "endpoint" });
      }
    } catch {
      // Tabela pode ainda não ter sido criada pelo usuário via SQL; não bloqueia o fluxo local/API
    }
  }

  return serverOk;
}

/**
 * Inscreve ou renova a assinatura Web Push real (compara VAPID key e re-inscreve se divergir),
 * e solicita navigator.storage.persist() para proteger reminders-cache.
 */
export async function subscribeRealWebPush(
  ctx: { userId: string | null; tenantId: string | null; userEmail?: string | null },
  requestPermissionIfNeeded = false
): Promise<{ ok: boolean; endpoint?: string; reason?: string }> {
  const platform = detectNotificationPlatform();
  if (platform === "ios_web") {
    return {
      ok: false,
      reason:
        "No iPhone/iPad, adicione o app à Tela de Início (Compartilhar → Adicionar à Tela de Início) para ativar Web Push.",
    };
  }

  if (typeof Notification === "undefined") {
    return { ok: false, reason: "Navegador não suporta API Notification." };
  }

  if (Notification.permission !== "granted") {
    if (!requestPermissionIfNeeded) {
      return { ok: false, reason: "Permissão de notificação não concedida." };
    }
    const perm = await Notification.requestPermission();
    if (perm !== "granted") {
      return { ok: false, reason: "Permissão negada pelo usuário." };
    }
  }

  // Solicita armazenamento persistente para evitar que o SO limpe reminders-cache
  try {
    await navigator.storage?.persist?.();
  } catch {}

  const reg = await getActiveSwRegistration();
  if (!reg || !("pushManager" in reg)) {
    return { ok: false, reason: "PushManager indisponível neste navegador." };
  }

  const vapidPublicKey = await fetchServerVapidPublicKey();
  if (!vapidPublicKey) {
    return { ok: false, reason: "Chave pública VAPID não configurada." };
  }

  try {
    let sub = await reg.pushManager.getSubscription();

    // Compara applicationServerKey existente com a chave atual do servidor
    if (sub) {
      const existingKey = normalizeVapidKey(arrayBufferToBase64Url(sub.options?.applicationServerKey || null));
      const serverKey = normalizeVapidKey(vapidPublicKey);
      if (existingKey && serverKey && existingKey !== serverKey) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });
    }

    const subJson = sub.toJSON();
    await persistPushSubscription(subJson, ctx, vapidPublicKey);
    await registerBackgroundSyncChannels();
    void syncRemindersToAllLayers(true);

    return { ok: true, endpoint: sub.endpoint };
  } catch (err: any) {
    return {
      ok: false,
      reason: err?.message || "Não foi possível assinar o Web Push neste navegador.",
    };
  }
}

async function processPendingRotatedSub(ctx: {
  userId: string | null;
  tenantId: string | null;
  userEmail?: string | null;
}) {
  try {
    const reg = await getActiveSwRegistration();
    const sw = reg?.active || navigator.serviceWorker?.controller;
    if (!sw) return;

    const pending = await new Promise<any>((resolve) => {
      const ch = new MessageChannel();
      const timeout = setTimeout(() => resolve(null), 1500);
      ch.port1.onmessage = (ev) => {
        clearTimeout(timeout);
        resolve(ev.data?.pending || null);
      };
      sw.postMessage({ type: "GET_PENDING_SUB" }, [ch.port2]);
    });

    if (pending?.subscription?.endpoint) {
      const vapidKey = await fetchServerVapidPublicKey();
      await persistPushSubscription(pending.subscription, ctx, vapidKey);
      await postMessageToSW({ type: "CLEAR_PENDING_SUB" });
    }
  } catch {}
}

function bindServiceWorkerMessageListener() {
  if (swMessageBound || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  swMessageBound = true;

  navigator.serviceWorker.addEventListener("message", async (event: MessageEvent) => {
    const msg = event.data || {};
    if (!msg || typeof msg !== "object") return;

    // 1. Push recebido enquanto o app estava aberto
    if (msg.t === "push_received" && msg.payload) {
      const p = msg.payload;
      const isCritical = p.priority === "critical";
      const muted = isUserMuted();

      addInAppNotificationItem({
        title: p.title || "CardDigital GM",
        message: p.body || "Nova notificação recebida.",
        type: isCritical ? "alarm" : "system",
      });

      if (!muted) {
        if (isCritical) startAlarmRingtone(undefined, 120000, false);
        else playNotificationSound();
      }

      if (isCritical) {
        window.dispatchEvent(
          new CustomEvent<CriticalAlarmEventDetail>("gm_critical_alarm_fired", {
            detail: {
              id: p.reminderId || `push-${Date.now()}`,
              type: p.reminderType || "PUSH",
              title: p.title || "Alarme · CardDigital GM",
              body: p.body || "",
              priority: "critical",
              url: p.url || "/",
              firedKey: p.firedKey || `PUSH|${Date.now()}`,
              timestamp: Date.now(),
            },
          })
        );
      }
      return;
    }

    // 2. Assinatura rotacionada pelo navegador (pushsubscriptionchange)
    if (msg.t === "push_rotated" && msg.sub?.endpoint) {
      const vapidKey = await fetchServerVapidPublicKey();
      await persistPushSubscription(msg.sub, currentContext, vapidKey);
      await postMessageToSW({ type: "CLEAR_PENDING_SUB" });
      return;
    }

    // 3. Ação clicada diretamente na notificação (✓ Concluir / ⏰ Adiar 10 min)
    if (msg.t === "notif_action") {
      if (msg.action === "complete") {
        completeReminderAction(String(msg.reminderId || ""));
        window.dispatchEvent(new CustomEvent("gm_critical_alarm_dismissed"));
      } else if (msg.action === "snooze_10") {
        snoozeReminder10Min({
          id: String(msg.reminderId || Date.now()),
          title: String(msg.title || "Lembrete"),
          body: String(msg.body || ""),
          url: String(msg.url || "/"),
        });
        window.dispatchEvent(new CustomEvent("gm_critical_alarm_dismissed"));
      }
    }
    // 4. Clique no corpo da notificação: navega imediatamente para a rota correta
    if (msg.t === "notif_open" && typeof msg.url === "string" && msg.url.trim()) {
      const target = msg.url.trim().startsWith("/") ? msg.url.trim() : `/${msg.url.trim()}`;
      if (window.location.pathname !== target) {
        window.history.pushState({}, "", target);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }
      return;
    }
  });
}

// =========================================================================
// 7. CICLO DE VIDA (LOGIN AUTO-HEAL + LOGOUT LIMPO)
// =========================================================================
export async function startNotificationEngine(ctx: {
  userId: string | null;
  tenantId: string | null;
  userEmail?: string | null;
}): Promise<void> {
  currentContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    userEmail: resolveUserEmail(ctx),
  };

  bindServiceWorkerMessageListener();
  startForegroundWorker();

  if (!engineStarted) {
    engineStarted = true;
    // Escuta eventos globais de mudança de alarmes para sincronizar automaticamente
    window.addEventListener("gm_alarms_changed", () => {
      void syncRemindersToAllLayers();
    });
  }

  // Camada 4: Re-sincroniza no retorno ao primeiro plano no Android/iOS nativo
  if (isNativeCapacitor() && !unbindNative) {
    unbindNative = bindNativeLifecycleListeners(
      () => {
        void syncRemindersToAllLayers(true);
      },
      (actionId, extra) => {
        if (actionId === "complete") {
          completeReminderAction(String(extra?.reminderId || ""));
        } else if (actionId === "snooze_10") {
          snoozeReminder10Min({
            id: String(extra?.reminderId || Date.now()),
            title: String(extra?.title || "Lembrete"),
            body: String(extra?.body || ""),
            url: String(extra?.url || "/"),
          });
        }
      }
    );
  }

  // Camada 2: Registra SW + Background Sync + sincroniza lembretes
  await registerBackgroundSyncChannels();
  await syncRemindersToAllLayers(true);

  // Auto-heal no login: se permissão já foi concedida, renova assinatura Push silenciosamente
  if (ctx.userId && typeof Notification !== "undefined" && Notification.permission === "granted") {
    await processPendingRotatedSub(ctx);
    const pushDisabledExplicitly = localStorage.getItem("gm.pushActive") === "false";
    if (!pushDisabledExplicitly) {
      await subscribeRealWebPush(ctx, false).catch(() => {});
    }
  }

  // Verificação imediata da Camada 1
  rtAlarmTick(true);
}

/**
 * Logout limpo: remove assinatura no servidor + Supabase pelo endpoint, faz unsubscribe(),
 * cancela todos os alarmes nativos e limpa caches sensíveis do Service Worker (reminders-cache).
 */
export async function cleanupNotificationsOnLogout(): Promise<void> {
  stopAlarmRingtone();
  stopForegroundWorker();

  if (unbindNative) {
    try {
      unbindNative();
    } catch {}
    unbindNative = null;
  }

  let endpointToRemove = "";
  try {
    endpointToRemove = localStorage.getItem(PUSH_ENDPOINT_STORAGE) || "";
  } catch {}

  try {
    const reg = await navigator.serviceWorker?.getRegistration?.("/");
    const sub = await reg?.pushManager?.getSubscription?.();
    if (sub) {
      endpointToRemove = sub.endpoint || endpointToRemove;
      await sub.unsubscribe().catch(() => {});
    }
  } catch {}

  if (endpointToRemove) {
    // Remove no servidor Web Push
    await fetch("/api/push/unsubscribe", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint: endpointToRemove }),
    }).catch(() => {});

    // Remove no Supabase
    try {
      await supabase.from("push_subscriptions").delete().eq("endpoint", endpointToRemove);
    } catch {}
  }

  // Cancela todos os alarmes nativos (Camada 4)
  await cancelAllNativeAlarms();

  // Limpa caches sensíveis do Service Worker (reminders-cache)
  await postMessageToSW({ type: "CLEAR_SENSITIVE_CACHES" });

  try {
    localStorage.removeItem(PUSH_ENDPOINT_STORAGE);
    localStorage.removeItem(SNOOZE_STORAGE);
    localStorage.removeItem(EXTRA_REMINDERS_STORAGE);
    localStorage.removeItem(FIRED_KEYS_STORAGE);
  } catch {}

  lastSyncSignature = "";
  currentContext = { userId: null, tenantId: null };
  engineStarted = false;
}

// =========================================================================
// 8. DIAGNÓSTICO COMPLETO & 3 FERRAMENTAS DE TESTE (CONFIGURAÇÕES)
// =========================================================================
export async function getNotificationEngineStatus(): Promise<NotificationEngineStatus> {
  const platform = detectNotificationPlatform();
  const isStandalone =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true);

  const notificationSupported = typeof Notification !== "undefined";
  const permission: NotificationPermission | "unsupported" = notificationSupported
    ? Notification.permission
    : "unsupported";

  let swRegistered = false;
  let pushSubscribed = false;
  let pushEndpoint: string | null = null;
  let storagePersisted = false;

  try {
    const reg = await navigator.serviceWorker?.getRegistration?.("/");
    if (reg) {
      swRegistered = true;
      const sub = await reg.pushManager?.getSubscription?.();
      if (sub) {
        pushSubscribed = true;
        pushEndpoint = sub.endpoint;
      }
    }
  } catch {}

  try {
    if (navigator.storage?.persisted) {
      storagePersisted = await navigator.storage.persisted();
    }
  } catch {}

  const nativeStatus = await getNativePermissionsStatus();

  return {
    platform,
    isIosWeb: platform === "ios_web",
    isStandalone,
    notificationSupported,
    permission,
    swRegistered,
    pushSubscribed,
    pushEndpoint,
    storagePersisted,
    muted: isUserMuted(),
    workerActive: Boolean(tickWorker),
    remindersCount: collectAllReminders().length,
    nativeStatus,
  };
}

/**
 * Ferramenta de Teste 1: Testar notificação (Push real pelo servidor + fallback SW local)
 */
export async function runTestNotification(ctx: {
  userId: string | null;
  tenantId: string | null;
  userEmail?: string | null;
}): Promise<{ ok: boolean; via: "server_push" | "sw_local" | "foreground"; message: string }> {
  await unlockAudioContext();

  const platform = detectNotificationPlatform();
  if (platform === "ios_web") {
    return {
      ok: false,
      via: "foreground",
      message:
        "No iPhone, instale o app via Safari → Compartilhar → Adicionar à Tela de Início para receber Push.",
    };
  }

  // Garante permissão e inscrição Push real
  const subResult = await subscribeRealWebPush(ctx, true);

  if (subResult.ok && subResult.endpoint) {
    try {
      const reg = await getActiveSwRegistration();
      const sub = await reg?.pushManager?.getSubscription?.();
      const headers = await getAuthHeaders();
      const res = await fetch("/api/push/send-test", {
        method: "POST",
        headers,
        body: JSON.stringify({
          endpoint: subResult.endpoint,
          subscription: sub?.toJSON?.(),
          userId: ctx.userId,
          tenantId: ctx.tenantId,
          userEmail: resolveUserEmail(ctx),
          priority: "normal",
          silent: isUserMuted(),
          title: "🔔 CardDigital GM · Teste de Push Real",
          body: "Entrega confirmada via servidor Web Push! Funciona em 1º plano, 2º plano e app fechado.",
          url: "/configuracoes",
        }),
      });
      if (res.ok) {
        return {
          ok: true,
          via: "server_push",
          message: "Notificação Push real enviada pelo servidor com sucesso!",
        };
      }
    } catch {}
  }

  // Fallback imediato via Service Worker local + notificação de sistema
  const sent = await sendAppSystemNotif({
    title: "🔔 CardDigital GM · Teste Local (SW)",
    body: "Notificação entregue via Service Worker (fallback ativo).",
    priority: "normal",
    silent: isUserMuted(),
    url: "/configuracoes",
  });

  if (!isUserMuted()) playNotificationSound();

  addInAppNotificationItem({
    title: "Teste de Notificação · CardDigital GM",
    message: "Notificação de teste entregue com sucesso.",
    type: "system",
  });

  return {
    ok: true,
    via: sent ? "sw_local" : "foreground",
    message: sent
      ? "Notificação entregue via Service Worker local (fallback)!"
      : "Notificação exibida no aplicativo. Autorize notificações no navegador para alertas fora do app.",
  };
}

/**
 * Ferramenta de Teste 2: Testar alarme (5s)
 * - Nativo: agenda alarme local de alta prioridade para 5s (allowWhileIdle)
 * - Web/PWA: agenda Push crítico de 5s no servidor + fallback SW de 5s
 */
export async function runTestAlarm5s(ctx: {
  userId: string | null;
  tenantId: string | null;
  userEmail?: string | null;
}): Promise<{ ok: boolean; via: "native" | "server_push" | "sw_scheduled"; message: string }> {
  await unlockAudioContext();

  if (isNativeCapacitor()) {
    const res = await scheduleNativeTestAlarm5s();
    return { ok: res.ok, via: "native", message: res.message };
  }

  const platform = detectNotificationPlatform();
  if (platform === "ios_web") {
    return {
      ok: false,
      via: "sw_scheduled",
      message:
        "No iPhone, adicione o app à Tela de Início (Compartilhar → Adicionar à Tela de Início) para testar alarmes.",
    };
  }

  const subResult = await subscribeRealWebPush(ctx, true);

  if (subResult.ok && subResult.endpoint) {
    try {
      const reg = await getActiveSwRegistration();
      const sub = await reg?.pushManager?.getSubscription?.();
      const headers = await getAuthHeaders();
      const res = await fetch("/api/push/send-test", {
        method: "POST",
        headers,
        keepalive: true,
        body: JSON.stringify({
          endpoint: subResult.endpoint,
          subscription: sub?.toJSON?.(),
          userId: ctx.userId,
          tenantId: ctx.tenantId,
          userEmail: resolveUserEmail(ctx),
          priority: "critical",
          delaySeconds: 5,
          title: "⏰ Alarme de Teste (5s) · CardDigital GM",
          body: "Alarme crítico disparado! Use Concluir ou Adiar 10 min direto na notificação.",
          url: "/configuracoes",
        }),
      });
      if (res.ok) {
        return {
          ok: true,
          via: "server_push",
          message:
            "Alarme crítico agendado para 5s via Push Real! Minimize ou bloqueie a tela agora para validar.",
        };
      }
    } catch {}
  }

  // Fallback via Service Worker SCHEDULE_TEST_NOTIFICATION (5s)
  const icon = getUserRegisteredLogo() || OFFICIAL_APP_FAVICON;
  const swOk = await postMessageToSW({
    type: "SCHEDULE_TEST_NOTIFICATION",
    delayMs: 5000,
    title: "⏰ Alarme de Teste (5s) · CardDigital GM",
    body: "Alarme crítico de 5 segundos disparado via Service Worker!",
    icon,
    badge: OFFICIAL_APP_FAVICON,
    critical: true,
    silent: false,
    url: "/configuracoes",
  });

  if (!swOk) {
    setTimeout(() => {
      dispatchForegroundAlert(
        {
          id: `test-alarm-5s-${Date.now()}`,
          type: "ALARM",
          title: "⏰ Alarme de Teste (5s) · CardDigital GM",
          body: "Alarme crítico disparado em tempo real!",
          priority: "critical",
          active: true,
          url: "/configuracoes",
          actionable: true,
        },
        `TEST5S|${Date.now()}`
      );
    }, 5000);
  }

  return {
    ok: true,
    via: "sw_scheduled",
    message:
      "Alarme de 5 segundos agendado! Minimize a janela ou troque de aba agora para conferir o disparo.",
  };
}

/**
 * Ferramenta de Teste 3: Testar som (desbloqueia AudioContext no gesto e toca o toque do alarme)
 */
export async function runTestSound(soundId?: string): Promise<{ ok: boolean; playing: boolean }> {
  await unlockAudioContext();
  const playing = startAlarmRingtone(soundId, 12000, true);
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(VIBRATE_INFO);
    } catch {}
  }
  return { ok: playing, playing };
}

export function stopTestSound(): void {
  stopAlarmRingtone();
}
