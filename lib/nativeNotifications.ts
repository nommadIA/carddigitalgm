// lib/nativeNotifications.ts
// Camada 4 — Notificações Nativas Android / iOS (Capacitor LocalNotifications)

export interface NativeReminderInput {
  id: string;
  type: string;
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
  active?: boolean;
  completed?: boolean;
}

export interface NativePermissionStatus {
  isNative: boolean;
  platform: "android" | "ios" | "web";
  postNotifications: "granted" | "denied" | "prompt" | "unknown";
  exactAlarms: "granted" | "denied" | "prompt" | "unknown";
  batteryOptimizationIgnored: "granted" | "denied" | "unknown";
  scheduledCount: number;
}

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    LocalNotifications?: {
      createChannel?: (opts: Record<string, unknown>) => Promise<void>;
      registerActionTypes?: (opts: Record<string, unknown>) => Promise<void>;
      checkPermissions?: () => Promise<{ display?: string }>;
      requestPermissions?: () => Promise<{ display?: string }>;
      checkExactNotificationSetting?: () => Promise<{ exact_alarm?: string }>;
      changeExactNotificationSetting?: () => Promise<{ exact_alarm?: string }>;
      getPending?: () => Promise<{ notifications: Array<{ id: number }> }>;
      cancel?: (opts: { notifications: Array<{ id: number }> }) => Promise<void>;
      schedule?: (opts: { notifications: Array<Record<string, unknown>> }) => Promise<void>;
      addListener?: (event: string, cb: (payload: any) => void) => Promise<{ remove: () => Promise<void> }>;
    };
    App?: {
      addListener?: (event: string, cb: (state: { isActive: boolean }) => void) => Promise<{ remove: () => Promise<void> }>;
    };
    BatteryOptimization?: {
      isBatteryOptimizationEnabled?: () => Promise<{ enabled: boolean }>;
      openBatteryOptimizationSettings?: () => Promise<void>;
    };
  };
}

const CHANNEL_CRITICAL = "gm-critical-alarms";
const CHANNEL_GENERAL = "gm-general-alerts";
const ACTION_TYPE_ALARM = "GM_ALARM_ACTIONS";
const MANUAL_TEST_MIN_ID = 990000;
const MAX_ANDROID_ALARMS = 60;
const SCHEDULE_HORIZON_DAYS = 7;

let _nativeSyncSeq = 0;
let _channelsInitialized = false;
let _lastScheduledCount = 0;

function getCap(): CapacitorBridge | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { Capacitor?: CapacitorBridge }).Capacitor) || null;
}

export function isNativeCapacitor(): boolean {
  try {
    const cap = getCap();
    return Boolean(cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform());
  } catch {
    return false;
  }
}

export function getNativePlatform(): "android" | "ios" | "web" {
  if (!isNativeCapacitor()) return "web";
  try {
    const p = String(getCap()?.getPlatform?.() || "").toLowerCase();
    if (p === "android") return "android";
    if (p === "ios") return "ios";
  } catch {}
  return "web";
}

function getLocalNotifs() {
  return getCap()?.Plugins?.LocalNotifications || null;
}

function hashToSafeNotificationId(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  // Mantém no intervalo [1000, 980000] para nunca colidir com IDs de teste manual (>= 990000)
  return 1000 + (Math.abs(h) % 979000);
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function formatDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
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

/**
 * Inicializa canais Android de prioridade máxima (importance: 5, visibility: 1) e botões de ação nativos.
 */
export async function ensureNativeNotificationChannels(): Promise<void> {
  if (!isNativeCapacitor() || _channelsInitialized) return;
  const ln = getLocalNotifs();
  if (!ln) return;

  try {
    if (getNativePlatform() === "android" && typeof ln.createChannel === "function") {
      await ln.createChannel({
        id: CHANNEL_CRITICAL,
        name: "Alarmes Críticos · CardDigital GM",
        description: "Alarmes de compromissos, prazos e lembretes prioritários",
        importance: 5,
        visibility: 1,
        sound: "default",
        vibration: true,
        lights: true,
        lightColor: "#FE540B",
      });
      await ln.createChannel({
        id: CHANNEL_GENERAL,
        name: "Notificações · CardDigital GM",
        description: "Avisos financeiros, véspera e atualizações do app",
        importance: 4,
        visibility: 1,
        sound: "default",
        vibration: true,
        lights: true,
      });
    }

    if (typeof ln.registerActionTypes === "function") {
      await ln.registerActionTypes({
        types: [
          {
            id: ACTION_TYPE_ALARM,
            actions: [
              { id: "complete", title: "✓ Concluir" },
              { id: "snooze_10", title: "⏰ Adiar 10 min" },
            ],
          },
        ],
      });
    }
    _channelsInitialized = true;
  } catch (err) {
    console.warn("[NativeNotif] Channel init skipped:", err);
  }
}

/**
 * Diagnóstico das 3 permissões críticas no Android (POST_NOTIFICATIONS, Exact Alarms, Bateria).
 */
export async function getNativePermissionsStatus(): Promise<NativePermissionStatus> {
  const native = isNativeCapacitor();
  const platform = getNativePlatform();
  if (!native) {
    return {
      isNative: false,
      platform: "web",
      postNotifications: "unknown",
      exactAlarms: "unknown",
      batteryOptimizationIgnored: "unknown",
      scheduledCount: 0,
    };
  }

  const ln = getLocalNotifs();
  let postNotifications: NativePermissionStatus["postNotifications"] = "unknown";
  let exactAlarms: NativePermissionStatus["exactAlarms"] = platform === "ios" ? "granted" : "unknown";
  let batteryOptimizationIgnored: NativePermissionStatus["batteryOptimizationIgnored"] =
    platform === "ios" ? "granted" : "unknown";

  try {
    const p = await ln?.checkPermissions?.();
    if (p?.display === "granted") postNotifications = "granted";
    else if (p?.display === "denied") postNotifications = "denied";
    else if (p?.display) postNotifications = "prompt";
  } catch {}

  if (platform === "android") {
    try {
      const exact = await ln?.checkExactNotificationSetting?.();
      if (exact?.exact_alarm === "granted") exactAlarms = "granted";
      else if (exact?.exact_alarm === "denied") exactAlarms = "denied";
      else if (exact?.exact_alarm) exactAlarms = "prompt";
    } catch {}

    try {
      const bat = await getCap()?.Plugins?.BatteryOptimization?.isBatteryOptimizationEnabled?.();
      if (bat && typeof bat.enabled === "boolean") {
        batteryOptimizationIgnored = bat.enabled ? "denied" : "granted";
      }
    } catch {}
  }

  return {
    isNative: true,
    platform,
    postNotifications,
    exactAlarms,
    batteryOptimizationIgnored,
    scheduledCount: _lastScheduledCount,
  };
}

export async function requestNativeNotificationPermissions(): Promise<NativePermissionStatus> {
  if (!isNativeCapacitor()) return getNativePermissionsStatus();
  const ln = getLocalNotifs();
  try {
    await ensureNativeNotificationChannels();
    await ln?.requestPermissions?.();
  } catch {}
  return getNativePermissionsStatus();
}

export async function openNativeExactAlarmSettings(): Promise<void> {
  try {
    await getLocalNotifs()?.changeExactNotificationSetting?.();
  } catch {}
}

export async function openNativeBatterySettings(): Promise<void> {
  try {
    await getCap()?.Plugins?.BatteryOptimization?.openBatteryOptimizationSettings?.();
  } catch {}
}

/**
 * Agenda em lote os próximos 7 dias (ordenados por data, máximo de 60 alarmes futuros)
 * com controle anti-corrida (_nativeSyncSeq) preservando IDs de testes manuais (>= 990000).
 */
export async function syncNativeAlarmsBatch(reminders: NativeReminderInput[]): Promise<number> {
  if (!isNativeCapacitor()) return 0;
  const ln = getLocalNotifs();
  if (!ln || typeof ln.schedule !== "function") return 0;

  const mySeq = ++_nativeSyncSeq;
  await ensureNativeNotificationChannels();

  const now = new Date();
  const nowMs = now.getTime();
  const horizonMs = nowMs + SCHEDULE_HORIZON_DAYS * 24 * 60 * 60 * 1000;

  interface Candidate {
    at: Date;
    id: number;
    title: string;
    body: string;
    critical: boolean;
    extra: Record<string, unknown>;
  }

  const candidates: Candidate[] = [];
  const usedIds = new Set<number>();

  const pushCandidate = (seed: string, at: Date, title: string, body: string, critical: boolean, extra: Record<string, unknown>) => {
    const ts = at.getTime();
    if (ts <= nowMs + 1500 || ts > horizonMs) return;
    let id = hashToSafeNotificationId(seed);
    while (usedIds.has(id)) id++;
    usedIds.add(id);
    candidates.push({ at, id, title, body, critical, extra });
  };

  for (const r of reminders) {
    if (!r || r.active === false || r.completed === true) continue;

    // 1. Timestamp absoluto (ex: adiar 10 min)
    if (typeof r.scheduledAt === "number" && r.scheduledAt > nowMs) {
      pushCandidate(
        `abs|${r.id}|${r.scheduledAt}`,
        new Date(r.scheduledAt),
        r.title,
        r.body,
        r.priority === "critical",
        { reminderId: r.id, reminderType: r.type, url: r.url || "/" }
      );
      continue;
    }

    // 2. Véspera (19:00 no dia anterior)
    if (r.eveDate) {
      const eveDt = parseLocalDateTime(r.eveDate, "19:00");
      if (eveDt) {
        pushCandidate(
          `vespera|${r.id}|${r.eveDate}`,
          eveDt,
          r.eveTitle || `📅 Amanhã: ${r.title}`,
          r.eveBody || r.body,
          false,
          { reminderId: r.id, reminderType: "VESPERA", url: r.url || "/" }
        );
      }
    }

    // 3. Pré-início (30 min antes)
    if (r.preStartEnabled && r.date && r.time) {
      const startDt = parseLocalDateTime(r.date, r.time);
      if (startDt) {
        const preDt = new Date(startDt.getTime() - 30 * 60 * 1000);
        pushCandidate(
          `pre30|${r.id}|${r.date}|${r.time}`,
          preDt,
          r.preStartTitle || `⏳ Em 30 min: ${r.title}`,
          r.preStartBody || `Compromisso marcado para ${r.time}.`,
          true,
          { reminderId: r.id, reminderType: "PRE30", url: r.url || "/" }
        );
      }
    }

    // 4. Vencimento do dia (08:00 local)
    if ((r.type === "EXPENSE_DUE" || r.type === "RECEIVABLE_DUE") && r.date) {
      const dueDt = parseLocalDateTime(r.date, "08:00");
      if (dueDt) {
        pushCandidate(
          `due|${r.id}|${r.date}`,
          dueDt,
          r.title,
          r.body,
          r.type === "EXPENSE_DUE",
          { reminderId: r.id, reminderType: r.type, url: r.url || "/#/despesas" }
        );
      }
      continue;
    }

    // 5. Slots recorrentes ou data específica nos próximos 7 dias
    const slots = Array.isArray(r.slots) && r.slots.length > 0 ? r.slots : r.time ? [r.time] : [];
    for (let dayOffset = 0; dayOffset < SCHEDULE_HORIZON_DAYS; dayOffset++) {
      const d = new Date(nowMs + dayOffset * 24 * 60 * 60 * 1000);
      const dStr = formatDateKey(d);
      if (r.date && r.date !== dStr) continue;
      for (const slot of slots) {
        if (!/^\d{2}:\d{2}$/.test(slot)) continue;
        const dt = parseLocalDateTime(dStr, slot);
        if (!dt) continue;
        pushCandidate(
          `slot|${r.id}|${dStr}|${slot}`,
          dt,
          r.title,
          r.body,
          r.priority === "critical",
          { reminderId: r.id, reminderType: r.type, url: r.url || "/" }
        );
      }
    }
  }

  // Ordena por data e limita ao máximo seguro de 60 alarmes futuros (Android AlarmManager)
  candidates.sort((a, b) => a.at.getTime() - b.at.getTime());
  const batch = candidates.slice(0, MAX_ANDROID_ALARMS);

  // Checa controle anti-corrida antes de cancelar/agendar
  if (mySeq !== _nativeSyncSeq) return _lastScheduledCount;

  try {
    const pending = await ln.getPending?.();
    const toCancel = (pending?.notifications || []).filter((n) => Number(n.id) < MANUAL_TEST_MIN_ID);
    if (toCancel.length > 0 && typeof ln.cancel === "function") {
      await ln.cancel({ notifications: toCancel });
    }
  } catch {}

  if (mySeq !== _nativeSyncSeq) return _lastScheduledCount;

  if (batch.length > 0) {
    try {
      await ln.schedule({
        notifications: batch.map((c) => ({
          id: c.id,
          title: c.title,
          body: c.body,
          schedule: { at: c.at, allowWhileIdle: true },
          channelId: c.critical ? CHANNEL_CRITICAL : CHANNEL_GENERAL,
          actionTypeId: ACTION_TYPE_ALARM,
          sound: "default",
          smallIcon: "ic_stat_icon_config_sample",
          extra: c.extra,
        })),
      });
    } catch (err) {
      console.warn("[NativeNotif] Batch schedule warning:", err);
    }
  }

  _lastScheduledCount = batch.length;
  return batch.length;
}

/**
 * Agenda alarme nativo de teste para daqui a 5 segundos (ID preservado >= 990000).
 */
export async function scheduleNativeTestAlarm5s(): Promise<{ ok: boolean; message: string }> {
  if (!isNativeCapacitor()) {
    return { ok: false, message: "Ambiente não nativo." };
  }
  const ln = getLocalNotifs();
  if (!ln || typeof ln.schedule !== "function") {
    return { ok: false, message: "Plugin Capacitor LocalNotifications indisponível." };
  }

  await ensureNativeNotificationChannels();
  const fireAt = new Date(Date.now() + 5000);

  try {
    await ln.schedule({
      notifications: [
        {
          id: 990005,
          title: "⏰ Alarme Nativo (5s) · CardDigital GM",
          body: "Alarme nativo de alta prioridade disparado com sucesso mesmo em modo Doze!",
          schedule: { at: fireAt, allowWhileIdle: true },
          channelId: CHANNEL_CRITICAL,
          actionTypeId: ACTION_TYPE_ALARM,
          sound: "default",
          extra: { reminderId: "native-test-5s", reminderType: "TEST_ALARM", url: "/#/configuracoes" },
        },
      ],
    });
    return {
      ok: true,
      message: "Alarme nativo agendado para 5 segundos! Pode bloquear a tela ou fechar o app.",
    };
  } catch (err: any) {
    return { ok: false, message: err?.message || "Erro ao agendar alarme nativo." };
  }
}

/**
 * Cancela TODOS os alarmes nativos (obrigatório no Logout limpo).
 */
export async function cancelAllNativeAlarms(): Promise<void> {
  if (!isNativeCapacitor()) return;
  const ln = getLocalNotifs();
  if (!ln) return;
  try {
    const pending = await ln.getPending?.();
    const list = pending?.notifications || [];
    if (list.length > 0 && typeof ln.cancel === "function") {
      await ln.cancel({ notifications: list });
    }
    _lastScheduledCount = 0;
  } catch {}
}

/**
 * Re-sincroniza automaticamente quando o app nativo retorna ao primeiro plano (appStateChange)
 * e escuta cliques nos botões de ação nativos (Concluir / Adiar 10 min).
 */
export function bindNativeLifecycleListeners(
  onResume: () => void,
  onAction?: (actionId: string, extra: Record<string, any>) => void
): () => void {
  if (!isNativeCapacitor()) return () => {};

  const removers: Array<() => void> = [];

  try {
    const appPlugin = getCap()?.Plugins?.App;
    appPlugin
      ?.addListener?.("appStateChange", (state) => {
        if (state?.isActive) onResume();
      })
      .then((handle) => {
        if (handle?.remove) removers.push(() => void handle.remove());
      })
      .catch(() => {});
  } catch {}

  try {
    const ln = getLocalNotifs();
    ln?.addListener?.("localNotificationActionPerformed", (ev: any) => {
      const actionId = String(ev?.actionId || "tap");
      const extra = ev?.notification?.extra || {};
      onAction?.(actionId, extra);
    })
      .then((handle) => {
        if (handle?.remove) removers.push(() => void handle.remove());
      })
      .catch(() => {});
  } catch {}

  return () => {
    removers.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
  };
}
