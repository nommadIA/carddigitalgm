/**
 * Avaliador determinístico de lembretes e alarmes no servidor (Camada 3 · App 100% Fechado).
 * Compartilhado entre Netlify Scheduled Function (push-cron.mts), Netlify Push API (push-api.mts)
 * e o servidor Node/Vite (server/pushEngine.ts).
 */

export interface ServerSyncedReminder {
  id: string;
  type: string;
  title: string;
  body: string;
  date?: string; // YYYY-MM-DD
  time?: string; // HH:MM
  slots?: string[];
  scheduledAt?: number; // epoch ms
  eveDate?: string; // YYYY-MM-DD
  eveTitle?: string;
  eveBody?: string;
  preStartEnabled?: boolean;
  preStartTitle?: string;
  preStartBody?: string;
  priority?: "normal" | "critical";
  active?: boolean;
  completed?: boolean;
  url?: string;
  actionable?: boolean;
}

export interface DuePushNotification {
  firedKey: string;
  title: string;
  body: string;
  priority: "normal" | "critical";
  critical: boolean;
  tag: string;
  url: string;
  reminderId: string;
  reminderType: string;
  actions?: Array<{ action: string; title: string }>;
}

const BATTERY_TOLERANCE_MS = 90 * 60 * 1000;
const FIRED_KEY_TTL_MS = 10 * 24 * 60 * 60 * 1000;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function normalizePushUrl(raw: unknown, fallback = "/"): string {
  const s = typeof raw === "string" ? raw.replace(/[\u0000-\u001F\u007F]/g, "").trim() : "";
  if (!s) return fallback;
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
  return s.startsWith("/") ? s.slice(0, 220) : `/${s.slice(0, 220)}`;
}

export function getLocalPartsInTimezone(
  nowMs: number,
  timeZone: string
): { dateStr: string; hhmm: string; totalMinutes: number; year: number; month: number; day: number; hour: number; minute: number } {
  let tz = (timeZone || "America/Sao_Paulo").trim();
  try {
    // Valida timezone
    Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    tz = "America/Sao_Paulo";
  }

  const dtf = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

  const parts = dtf.formatToParts(new Date(nowMs));
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const year = Number(map.year) || 2026;
  const month = Number(map.month) || 1;
  const day = Number(map.day) || 1;
  const rawHour = Number(map.hour) || 0;
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute) || 0;

  return {
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
    hhmm: `${pad2(hour)}:${pad2(minute)}`,
    totalMinutes: hour * 60 + minute,
    year,
    month,
    day,
    hour,
    minute,
  };
}

function buildFiredKey(tipo: string, id: string, dateStr: string, hhmm: string): string {
  return `${String(tipo || "ALERT").toUpperCase()}|${String(id || "0")}|${dateStr}|${hhmm}`;
}

export function pruneFiredKeys(raw: unknown, nowMs = Date.now()): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const ts = Number(v) || 0;
    if (ts > 0 && nowMs - ts <= FIRED_KEY_TTL_MS) {
      out[k] = ts;
    }
  }
  return out;
}

export function evaluateDueRemindersForTimezone(
  reminders: unknown,
  firedKeysInput: unknown,
  timeZone: string,
  nowMs = Date.now()
): { due: DuePushNotification[]; nextFiredKeys: Record<string, number> } {
  const list = Array.isArray(reminders) ? (reminders as ServerSyncedReminder[]) : [];
  const nextFiredKeys = pruneFiredKeys(firedKeysInput, nowMs);
  if (list.length === 0) return { due: [], nextFiredKeys };

  const localNow = getLocalPartsInTimezone(nowMs, timeZone);
  const due: DuePushNotification[] = [];

  for (const r of list) {
    if (!r || r.active === false || r.completed === true) continue;
    const id = String(r.id || "").trim();
    if (!id) continue;

    const rType = String(r.type || "ALARM").toUpperCase();
    const isCritical =
      r.priority === "critical" || rType === "ALARM" || rType === "SNOOZE" || rType === "PRE_START";
    const defaultActions =
      r.actionable !== false
        ? [
            { action: "complete", title: "✓ Concluir" },
            { action: "snooze_10", title: "⏰ Adiar 10 min" },
          ]
        : undefined;
    const url = normalizePushUrl(r.url, rType === "EXPENSE_DUE" ? "/expenses" : "/");

    // A) Alarme com timestamp absoluto (ex: snooze 10 min ou alarme pontual)
    if (typeof r.scheduledAt === "number" && r.scheduledAt > 0) {
      const diffMs = nowMs - r.scheduledAt;
      if (diffMs >= 0 && diffMs <= BATTERY_TOLERANCE_MS) {
        const targetParts = getLocalPartsInTimezone(r.scheduledAt, timeZone);
        const fKey = buildFiredKey(rType, id, targetParts.dateStr, targetParts.hhmm);
        if (!nextFiredKeys[fKey]) {
          nextFiredKeys[fKey] = nowMs;
          due.push({
            firedKey: fKey,
            title: String(r.title || "⏰ Lembrete · CardDigital GM").slice(0, 140),
            body: String(r.body || "Horário programado atingido.").slice(0, 320),
            priority: isCritical ? "critical" : "normal",
            critical: isCritical,
            tag: `gm-${rType}-${id}`,
            url,
            reminderId: id,
            reminderType: rType,
            actions: defaultActions,
          });
        }
      }
      continue;
    }

    // B) Lembrete de Véspera (dia anterior ao evento, 19:00..22:00 no fuso local)
    if (r.eveDate && r.eveDate === localNow.dateStr) {
      const diffMin = localNow.totalMinutes - 19 * 60;
      if (diffMin >= 0 && diffMin <= 180) {
        const fKey = buildFiredKey("VESPERA", id, localNow.dateStr, "19:00");
        if (!nextFiredKeys[fKey]) {
          nextFiredKeys[fKey] = nowMs;
          due.push({
            firedKey: fKey,
            title: String(r.eveTitle || `📅 Amanhã: ${r.title || "Compromisso"}`).slice(0, 140),
            body: String(r.eveBody || r.body || "Lembrete de véspera do seu agendamento.").slice(0, 320),
            priority: "normal",
            critical: false,
            tag: `gm-vespera-${id}`,
            url,
            reminderId: id,
            reminderType: "VESPERA",
          });
        }
      }
    }

    // C) Pré-início (30 min antes: janela +35 min antes até -15 min depois)
    if (r.preStartEnabled && r.date === localNow.dateStr && r.time && /^\d{2}:\d{2}$/.test(r.time)) {
      const [h, m] = r.time.split(":").map(Number);
      const startMin = h * 60 + m;
      const minToStart = startMin - localNow.totalMinutes;
      if (minToStart <= 35 && minToStart >= -15) {
        const fKey = buildFiredKey("PRE30", id, r.date, r.time);
        if (!nextFiredKeys[fKey]) {
          nextFiredKeys[fKey] = nowMs;
          due.push({
            firedKey: fKey,
            title: String(r.preStartTitle || `⏳ Em 30 min: ${r.title || "Compromisso"}`).slice(0, 140),
            body: String(r.preStartBody || `Começa às ${r.time}. Prepare-se!`).slice(0, 320),
            priority: "critical",
            critical: true,
            tag: `gm-pre30-${id}`,
            url,
            reminderId: id,
            reminderType: "PRE30",
            actions: defaultActions,
          });
        }
      }
    }

    // D) Contas / Recebimentos com vencimento no dia (08:00..09:30 local)
    if ((rType === "EXPENSE_DUE" || rType === "RECEIVABLE_DUE") && r.date === localNow.dateStr) {
      const diffMin = localNow.totalMinutes - 8 * 60;
      if (diffMin >= 0 && diffMin <= 90) {
        const fKey = buildFiredKey(rType, id, localNow.dateStr, "08:00");
        if (!nextFiredKeys[fKey]) {
          nextFiredKeys[fKey] = nowMs;
          due.push({
            firedKey: fKey,
            title: String(r.title || "💰 Vencimento Hoje · CardDigital GM").slice(0, 140),
            body: String(r.body || "Você possui um lançamento financeiro vencendo hoje.").slice(0, 320),
            priority: rType === "EXPENSE_DUE" ? "critical" : "normal",
            critical: rType === "EXPENSE_DUE",
            tag: `gm-due-${id}`,
            url: normalizePushUrl(r.url, "/expenses"),
            reminderId: id,
            reminderType: rType,
            actions: defaultActions,
          });
        }
      }
      continue;
    }

    // E) Slots recorrentes / horários configurados
    if (r.date && r.date !== localNow.dateStr) continue;
    const slots = Array.isArray(r.slots) && r.slots.length > 0 ? r.slots : r.time ? [r.time] : [];
    for (const rawSlot of slots) {
      const slot = String(rawSlot || "").trim();
      if (!/^\d{2}:\d{2}$/.test(slot)) continue;
      const [h, m] = slot.split(":").map(Number);
      const diffMin = localNow.totalMinutes - (h * 60 + m);
      if (diffMin >= 0 && diffMin <= 90) {
        const fKey = buildFiredKey(rType, id, localNow.dateStr, slot);
        if (!nextFiredKeys[fKey]) {
          nextFiredKeys[fKey] = nowMs;
          due.push({
            firedKey: fKey,
            title: String(r.title || "⏰ Alarme · CardDigital GM").slice(0, 140),
            body: String(r.body || `Lembrete programado para ${slot}.`).slice(0, 320),
            priority: isCritical ? "critical" : "normal",
            critical: isCritical,
            tag: `gm-slot-${id}-${slot}`,
            url,
            reminderId: id,
            reminderType: rType,
            actions: defaultActions,
          });
        }
      }
    }
  }

  return { due, nextFiredKeys };
}
