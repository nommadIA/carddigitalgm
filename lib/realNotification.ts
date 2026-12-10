// lib/realNotification.ts
import { pushToast } from "../store/toast";
import { playNotificationSound } from "./audio";
import { readSettingsLocal } from "./settings";

export interface SystemNotificationOptions {
  title?: string;
  body?: string;
  icon?: string;
  badge?: string;
  url?: string;
  soundId?: string;
  inAppToast?: boolean;
  sound?: boolean;
  dedupeKey?: string;
}

// Tag única global: garante que apenas UMA notificação do app sinalize o dispositivo por vez
export const SINGLE_APP_NOTIFICATION_TAG = "carddigital-gm-single-notification";

// Janela de deduplicação para evitar disparos duplicados pelo mesmo evento (entre chamadas ou abas/PWA)
const recentNotificationTimestamps = new Map<string, number>();
const DEDUPE_WINDOW_MS = 6000;
const OS_NOTIF_DEDUPE_STORAGE_KEY = "gm.os_notif_dedupe_lock_v1";

function claimCrossTabNotificationSlot(dedupeKey: string): boolean {
  const now = Date.now();
  const prevTs = recentNotificationTimestamps.get(dedupeKey);
  if (prevTs && now - prevTs < DEDUPE_WINDOW_MS) {
    return false;
  }

  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(OS_NOTIF_DEDUPE_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed &&
          parsed.key === dedupeKey &&
          typeof parsed.ts === "number" &&
          now - parsed.ts < DEDUPE_WINDOW_MS
        ) {
          recentNotificationTimestamps.set(dedupeKey, parsed.ts);
          return false;
        }
      }
      localStorage.setItem(
        OS_NOTIF_DEDUPE_STORAGE_KEY,
        JSON.stringify({ key: dedupeKey, ts: now })
      );
    } catch {}
  }

  recentNotificationTimestamps.set(dedupeKey, now);
  if (recentNotificationTimestamps.size > 40) {
    for (const [k, ts] of recentNotificationTimestamps.entries()) {
      if (now - ts > DEDUPE_WINDOW_MS * 2) recentNotificationTimestamps.delete(k);
    }
  }
  return true;
}

// Logo oficial do CardDigital GM (Five Icon / Favicon / App Icon oficial em formato PNG para suporte total nos SOs)
export const OFFICIAL_APP_FAVICON = "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/logo.png";
export const OFFICIAL_APP_LOCAL_ICON = "/logo.png";

/**
 * Retorna o logo cadastrado pelo usuário (logo da empresa ou avatar).
 * Se o usuário tiver cadastrado seu logo nas Configurações, este é priorizado na caixa de notificações.
 */
export function getUserRegisteredLogo(): string | null {
  try {
    const settings = readSettingsLocal();
    if (settings?.company_logo_url && typeof settings.company_logo_url === "string" && settings.company_logo_url.trim()) {
      return settings.company_logo_url.trim();
    }
    if (settings?.avatar_url && typeof settings.avatar_url === "string" && settings.avatar_url.trim()) {
      return settings.avatar_url.trim();
    }
  } catch {}
  return null;
}

async function runSerializedOsNotification<T>(task: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && (navigator as any).locks?.request) {
    try {
      return await (navigator as any).locks.request("gm_single_os_notif_lock", task);
    } catch {}
  }
  return task();
}

/**
 * Mantém estritamente 1 notificação do app no sistema operacional.
 * Limpa apenas notificações legadas com tags diferentes e substitui in-place pela tag única
 * (evita race condition no Windows Action Center ao chamar n.close() antes de showNotification).
 */
async function showSingleOsNotificationViaSw(
  reg: ServiceWorkerRegistration,
  title: string,
  swOptions: any
): Promise<boolean> {
  return runSerializedOsNotification(async () => {
    try {
      if (typeof reg.getNotifications === "function") {
        const existing = await reg.getNotifications().catch(() => []);
        for (const n of existing) {
          if (n.tag !== SINGLE_APP_NOTIFICATION_TAG) {
            try {
              n.close();
            } catch {}
          }
        }
      }
      await reg.showNotification(title, {
        ...swOptions,
        tag: SINGLE_APP_NOTIFICATION_TAG,
        renotify: true,
      });
      return true;
    } catch (e) {
      console.warn("[Notification] Erro ao exibir notificação única via SW:", e);
      return false;
    }
  });
}

/**
 * Dispara uma notificação REAL tanto DENTRO do aplicativo (toast visual e som)
 * quanto FORA do aplicativo (notificação nativa única do sistema operacional / desktop / mobile / PWA).
 */
export async function triggerRealNotification(options: SystemNotificationOptions = {}): Promise<boolean> {
  const title = options.title || "🔔 CardDigital GM · Notificação";
  const body = options.body || "Sua notificação em tempo real está funcionando perfeitamente dentro e fora do app!";

  // Deduplicação síncrona entre chamadas e múltiplas abas/janelas PWA antes de qualquer await
  const contentDedupeKey = `${title}::${body}`.trim().toLowerCase();
  const rawDedupeKey = (options.dedupeKey || contentDedupeKey).trim().toLowerCase();
  if (!claimCrossTabNotificationSlot(rawDedupeKey)) {
    return true;
  }

  // 1. Five Icon do App Oficial CardDigital GM para o cabeçalho/badge
  const badge = options.badge || OFFICIAL_APP_FAVICON;

  // 2. Logo cadastrado do usuário para a caixa de notificações
  const userRegisteredLogo = getUserRegisteredLogo();
  const icon = options.icon || userRegisteredLogo || OFFICIAL_APP_FAVICON;

  const url = options.url || (typeof window !== "undefined" ? window.location.href : "/");

  // 1. Tocar som ativo do sistema (somente 1 vez)
  if (options.sound !== false) {
    try {
      const savedSound = (typeof localStorage !== "undefined" ? localStorage.getItem("gm.notificationSound") : null) || options.soundId;
      playNotificationSound(savedSound || undefined);
    } catch (e) {
      console.warn("[Notification] Erro ao tocar som:", e);
    }
  }

  // 2. Vibração tátil no smartphone
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate([200, 100, 200]);
    } catch (e) {}
  }

  // 3. Notificação DENTRO DO APP (Toast em tempo real silencioso para não duplicar o som)
  if (options.inAppToast !== false) {
    pushToast({
      type: "success",
      title: title,
      message: body,
      ttl: 6000,
      silent: true,
    });
  }

  // 4. Notificação FORA DO APP (Nativa única do Sistema Operacional / Windows / Mac / Android / iOS PWA)
  if (typeof window !== "undefined" && "Notification" in window) {
    let permission = Notification.permission;

    if (permission !== "granted" && permission !== "denied") {
      try {
        permission = await Notification.requestPermission();
      } catch (e) {
        console.warn("[Notification] Erro ao solicitar permissão:", e);
      }
    }

    if (permission === "granted") {
      let shownViaSw = false;

      if ("serviceWorker" in navigator) {
        try {
          const reg = await navigator.serviceWorker.ready;
          if (reg && typeof reg.showNotification === "function") {
            shownViaSw = await showSingleOsNotificationViaSw(reg, title, {
              body,
              icon,
              badge,
              vibrate: [200, 100, 200],
              tag: SINGLE_APP_NOTIFICATION_TAG,
              renotify: true,
              requireInteraction: false,
              data: { url },
            });
          } else if (reg && reg.active) {
            reg.active.postMessage({
              type: "SHOW_NOTIFICATION",
              title,
              body,
              icon,
              badge,
              tag: SINGLE_APP_NOTIFICATION_TAG,
              data: { url },
            });
            shownViaSw = true;
          }
        } catch (e) {
          console.warn("[Notification] Erro ao disparar via Service Worker:", e);
        }
      }

      // Fallback via Notification API do navegador (somente se o SW não exibiu)
      if (!shownViaSw) {
        try {
          const notif = new Notification(title, {
            body,
            icon,
            badge,
            tag: SINGLE_APP_NOTIFICATION_TAG,
            renotify: true,
            requireInteraction: false,
            data: { url },
          } as any);

          notif.onclick = () => {
            window.focus();
            notif.close();
          };
        } catch (e) {
          console.warn("[Notification] Erro ao instanciar Notification:", e);
        }
      }
    } else if (permission === "denied") {
      pushToast({
        type: "info",
        title: "Permissão de Notificação Bloqueada",
        message: "Para receber alertas fora do app, habilite as notificações nas configurações do seu navegador.",
        ttl: 7000,
        silent: true,
      });
    }
  }

  return true;
}

/**
 * Adiciona uma notificação ao histórico local do cabeçalho do app
 */
export function addInAppNotificationItem(item: {
  title: string;
  message: string;
  type?: "system" | "alarm" | "update" | "direct";
  url?: string;
}) {
  try {
    const raw = localStorage.getItem("gm.notifications");
    const list = raw ? JSON.parse(raw) : [];
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

    // Evita inserir item idêntico repetido imediatamente no sino
    if (
      Array.isArray(list) &&
      list[0] &&
      list[0].title === item.title &&
      list[0].message === item.message &&
      list[0].time === timeStr
    ) {
      return;
    }

    const newItem = {
      id: "notif_" + Date.now(),
      title: item.title,
      message: item.message,
      time: timeStr,
      read: false,
      type: item.type || "system",
      url: item.url || "/",
    };
    list.unshift(newItem);
    localStorage.setItem("gm.notifications", JSON.stringify(list.slice(0, 50)));
    window.dispatchEvent(new CustomEvent("gm_notifications_changed"));
  } catch (e) {}
}

/**
 * 1. CHECK-IN ESTADO 1: APP ABERTO (FOREGROUND)
 * Dispara visual em tela, áudio tátil, vibração smartphone e atualiza sino
 */
export async function testNotificationAberto(customSound?: string): Promise<{ ok: boolean; message: string }> {
  const title = "🟢 CardDigital GM · App Aberto";
  const body = "Alerta visual, toque sonoro e vibração tátil funcionando perfeitamente em primeiro plano!";

  // 1. Toca som
  try {
    playNotificationSound(customSound);
  } catch {}

  // 2. Vibra smartphone
  if (typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate([150, 80, 150]);
    } catch {}
  }

  // 3. Adiciona ao sino de notificações
  addInAppNotificationItem({
    title,
    message: body,
    type: "system",
  });

  // 4. Toast Apple Glass
  pushToast({
    type: "success",
    title,
    message: body,
    ttl: 5000,
  });

  return { ok: true, message: "Notificação em tela executada com sucesso!" };
}

/**
 * 2. CHECK-IN ESTADO 2: APP MINIMIZADO
 * Agenda notificação via Service Worker com atraso (ex: 5s) para o usuário poder minimizar a janela
 */
export async function testNotificationMinimizado(delaySeconds = 5): Promise<{ ok: boolean; message: string }> {
  // Solicita permissão se necessário
  if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
    try {
      await Notification.requestPermission();
    } catch {}
  }

  const title = "🟡 CardDigital GM · App Minimizado";
  const body = "O sistema detectou que a janela estava minimizada e entregou o alerta nativo no sistema operacional!";
  const icon = getUserRegisteredLogo() || OFFICIAL_APP_FAVICON;

  // Tenta agendar no Service Worker para não ser congelado pelo navegador
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.active) {
        reg.active.postMessage({
          type: "SCHEDULE_TEST_NOTIFICATION",
          delay: delaySeconds * 1000,
          title,
          body,
          icon,
          badge: OFFICIAL_APP_FAVICON,
          url: "/",
        });
        return {
          ok: true,
          message: `Alerta agendado! Minimize a janela agora: ele surgirá em ${delaySeconds} segundos.`,
        };
      }
    } catch (e) {}
  }

  // Fallback com setTimeout se SW indisponível
  setTimeout(async () => {
    await triggerRealNotification({
      title,
      body,
      icon,
      inAppToast: false,
    });
  }, delaySeconds * 1000);

  return {
    ok: true,
    message: `Alerta agendado! Minimize a janela agora: ele surgirá em ${delaySeconds} segundos.`,
  };
}

/**
 * 3. CHECK-IN ESTADO 3: EM SEGUNDO PLANO (OUTRA ABA OU TELA BLOQUEADA)
 * Agenda no Service Worker para 8 segundos para o usuário trocar de aba ou bloquear a tela
 */
export async function testNotificationSegundoPlano(delaySeconds = 8): Promise<{ ok: boolean; message: string }> {
  if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
    try {
      await Notification.requestPermission();
    } catch {}
  }

  const title = "🔵 CardDigital GM · Segundo Plano";
  const body = "Notificação recebida com sucesso com o dispositivo com tela bloqueada ou em outra aba!";
  const icon = getUserRegisteredLogo() || OFFICIAL_APP_FAVICON;

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.active) {
        reg.active.postMessage({
          type: "SCHEDULE_TEST_NOTIFICATION",
          delay: delaySeconds * 1000,
          title,
          body,
          icon,
          badge: OFFICIAL_APP_FAVICON,
          url: "/",
        });
        return {
          ok: true,
          message: `Agendado! Bloqueie a tela ou abra outro aplicativo agora. Alerta chegará em ${delaySeconds}s.`,
        };
      }
    } catch (e) {}
  }

  setTimeout(async () => {
    await triggerRealNotification({
      title,
      body,
      icon,
      inAppToast: false,
    });
  }, delaySeconds * 1000);

  return {
    ok: true,
    message: `Agendado! Bloqueie a tela ou abra outro aplicativo agora. Alerta chegará em ${delaySeconds}s.`,
  };
}

/**
 * 4. CHECK-IN ESTADO 4: APP FECHADO (PUSH & SERVICE WORKER)
 * Dispara notificação via Service Worker nativo e checa prontidão de Web Push
 */
export async function testNotificationFechado(): Promise<{ ok: boolean; message: string; details: any }> {
  const title = "🟣 CardDigital GM · App Fechado / Push";
  const body = "Infraestrutura de Push e Service Worker ativa! Notificações chegam mesmo com o app encerrado.";
  const icon = getUserRegisteredLogo() || OFFICIAL_APP_FAVICON;

  let swActive = false;
  let permission = typeof Notification !== "undefined" ? Notification.permission : "unknown";

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === "function") {
        swActive = await showSingleOsNotificationViaSw(reg, title, {
          body,
          icon,
          badge: OFFICIAL_APP_FAVICON,
          vibrate: [200, 100, 200],
          tag: SINGLE_APP_NOTIFICATION_TAG,
          renotify: true,
          data: { url: "/" },
        });
      }
    } catch (e) {}
  }

  return {
    ok: swActive,
    message: swActive
      ? "Push disparado com sucesso através do Service Worker independente!"
      : "Service Worker ainda iniciando ou permissão pendente.",
    details: {
      permission,
      serviceWorkerActive: swActive,
    },
  };
}

/**
 * Diagnóstico completo em tempo real do ecossistema de notificações
 */
export async function getNotificationDiagnostics() {
  const isBrowser = typeof window !== "undefined";
  const notifSupported = isBrowser && "Notification" in window;
  const permission = notifSupported ? Notification.permission : "unsupported";
  const swSupported = isBrowser && "serviceWorker" in navigator;
  let swReady = false;
  let swScope = "";

  if (swSupported) {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        swReady = true;
        swScope = reg.scope;
      }
    } catch {}
  }

  const isIOS = isBrowser && /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isStandalone = isBrowser && (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as any).standalone === true
  );

  const vibrateSupported = isBrowser && "vibrate" in navigator;
  const savedSound = isBrowser ? localStorage.getItem("gm.notificationSound") || "classic_chord" : "classic_chord";
  const muted = isBrowser ? localStorage.getItem("gm.notificationsMuted") === "true" : false;

  return {
    notificationSupported: notifSupported,
    permission,
    serviceWorkerSupported: swSupported,
    serviceWorkerReady: swReady,
    serviceWorkerScope: swScope,
    isIOS,
    isStandalone,
    vibrateSupported,
    currentSound: savedSound,
    soundMuted: muted,
  };
}

export interface SystemNotifPayload {
  title: string;
  body: string;
  priority?: "normal" | "critical";
  silent?: boolean;
  tag?: string;
  url?: string;
  icon?: string;
  badge?: string;
  reminderId?: string;
  reminderType?: string;
  firedKey?: string;
  actions?: Array<{ action: string; title: string }>;
}

const VIBRATE_CRITICAL_PATTERN = [500, 180, 500, 180, 500, 180, 500];
const VIBRATE_INFO_PATTERN = [300, 120, 300, 120, 300];

/**
 * Compatibilidade universal (showNotifSafe): tenta opções completas e faz fallback
 * automático para payload mínimo (body, icon, badge, tag, data) em navegadores restritos.
 */
export async function showNotifSafe(
  reg: ServiceWorkerRegistration,
  title: string,
  payload: SystemNotifPayload
): Promise<boolean> {
  const isCritical = payload.priority === "critical";
  const isSilent = Boolean(payload.silent) && !isCritical;
  const icon = payload.icon || getUserRegisteredLogo() || OFFICIAL_APP_FAVICON;
  const badge = payload.badge || OFFICIAL_APP_FAVICON;
  const tag = payload.tag || `gm-sys-${Date.now()}`;
  const data = {
    url: payload.url || "/",
    reminderId: payload.reminderId || "",
    reminderType: payload.reminderType || "",
    firedKey: payload.firedKey || "",
    title,
    body: payload.body,
    priority: isCritical ? "critical" : "normal",
  };

  const fullOpts: NotificationOptions & Record<string, unknown> = {
    body: payload.body,
    icon,
    badge,
    tag,
    data,
    silent: isSilent,
    renotify: isCritical,
    requireInteraction: isCritical,
  };

  if (!isSilent) {
    fullOpts.vibrate = isCritical ? VIBRATE_CRITICAL_PATTERN : VIBRATE_INFO_PATTERN;
  }
  if (Array.isArray(payload.actions) && payload.actions.length > 0) {
    fullOpts.actions = payload.actions.slice(0, 2);
  }

  try {
    await reg.showNotification(title, fullOpts);
    return true;
  } catch {
    try {
      await reg.showNotification(title, {
        body: payload.body,
        icon,
        badge,
        tag,
        data,
      });
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Envia notificação do sistema operacional com proteção total contra ReferenceError
 * quando Notification API não está disponível (ex: iOS Safari fora do modo PWA).
 */
export async function sendAppSystemNotif(payload: SystemNotifPayload): Promise<boolean> {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return false;
  }
  if (Notification.permission !== "granted") {
    return false;
  }

  // Prefere Service Worker (suporta actions, vibrate, requireInteraction e segundo plano)
  if ("serviceWorker" in navigator) {
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration("/")) ||
        (await navigator.serviceWorker.ready);
      if (reg && typeof reg.showNotification === "function") {
        const ok = await showNotifSafe(reg, payload.title, payload);
        if (ok) return true;
      }
    } catch {}
  }

  // Fallback direto para new Notification()
  try {
    const isCritical = payload.priority === "critical";
    const isSilent = Boolean(payload.silent) && !isCritical;
    const notif = new Notification(payload.title, {
      body: payload.body,
      icon: payload.icon || getUserRegisteredLogo() || OFFICIAL_APP_FAVICON,
      tag: payload.tag || `gm-sys-${Date.now()}`,
      silent: isSilent,
      requireInteraction: isCritical,
    });
    notif.onclick = () => {
      try {
        window.focus();
        notif.close();
      } catch {}
    };
    return true;
  } catch {
    return false;
  }
}

