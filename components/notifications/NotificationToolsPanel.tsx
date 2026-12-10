// components/notifications/NotificationToolsPanel.tsx
import React, { useEffect, useState, useCallback } from "react";
import {
  Bell,
  Clock,
  Volume2,
  VolumeX,
  Smartphone,
  ShieldCheck,
  AlertTriangle,
  Share,
  PlusSquare,
  CheckCircle2,
  Loader2,
  BatteryCharging,
  AlarmClock,
} from "lucide-react";
import {
  getNotificationEngineStatus,
  runTestNotification,
  runTestAlarm5s,
  runTestSound,
  stopTestSound,
  subscribeRealWebPush,
  type NotificationEngineStatus,
} from "../../lib/notificationEngine";
import {
  requestNativeNotificationPermissions,
  openNativeExactAlarmSettings,
  openNativeBatterySettings,
} from "../../lib/nativeNotifications";

interface NotificationToolsPanelProps {
  userId: string | null;
  tenantId: string | null;
  activeSoundId?: string;
}

const PLATFORM_LABELS: Record<string, string> = {
  native_android: "Android Nativo (APK)",
  native_ios: "iOS Nativo",
  android_pwa: "Android PWA",
  ios_pwa: "iPhone / iPad PWA",
  ios_web: "iPhone Safari (Navegador)",
  windows_pwa: "Windows PWA",
  macos_pwa: "macOS PWA",
  desktop_pwa: "Desktop PWA",
  web: "Navegador Web",
};

export default function NotificationToolsPanel({
  userId,
  tenantId,
  activeSoundId,
}: NotificationToolsPanelProps) {
  const [status, setStatus] = useState<NotificationEngineStatus | null>(null);
  const [loadingNotif, setLoadingNotif] = useState(false);
  const [alarmCountdown, setAlarmCountdown] = useState<number>(0);
  const [soundPlaying, setSoundPlaying] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "warn"; text: string } | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const s = await getNotificationEngineStatus();
      setStatus(s);
    } catch {}
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    if (alarmCountdown <= 0) return;
    const t = setTimeout(() => setAlarmCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [alarmCountdown]);

  useEffect(() => {
    return () => stopTestSound();
  }, []);

  const handleTestNotif = async () => {
    setLoadingNotif(true);
    setFeedback(null);
    try {
      const res = await runTestNotification({ userId, tenantId });
      setFeedback({ kind: res.ok ? "ok" : "warn", text: res.message });
      await refreshStatus();
    } catch (err: any) {
      setFeedback({ kind: "warn", text: err?.message || "Falha ao testar notificação." });
    } finally {
      setLoadingNotif(false);
    }
  };

  const handleTestAlarm5s = async () => {
    if (alarmCountdown > 0) return;
    setFeedback(null);
    setAlarmCountdown(5);
    try {
      const res = await runTestAlarm5s({ userId, tenantId });
      setFeedback({ kind: res.ok ? "ok" : "warn", text: res.message });
      if (!res.ok) setAlarmCountdown(0);
      await refreshStatus();
    } catch (err: any) {
      setAlarmCountdown(0);
      setFeedback({ kind: "warn", text: err?.message || "Falha ao agendar alarme de 5s." });
    }
  };

  const handleTestSound = async () => {
    if (soundPlaying) {
      stopTestSound();
      setSoundPlaying(false);
      setFeedback({ kind: "ok", text: "Toque de alarme interrompido." });
      return;
    }
    setSoundPlaying(true);
    const res = await runTestSound(activeSoundId);
    setFeedback({
      kind: res.ok ? "ok" : "warn",
      text: res.ok
        ? "Áudio desbloqueado! Tocando toque de alarme (clique novamente para parar)."
        : "Não foi possível reproduzir o som neste dispositivo.",
    });
    setTimeout(() => {
      setSoundPlaying(false);
    }, 12200);
  };

  const handleActivatePush = async () => {
    setLoadingNotif(true);
    setFeedback(null);
    const res = await subscribeRealWebPush({ userId, tenantId }, true);
    setFeedback({
      kind: res.ok ? "ok" : "warn",
      text: res.ok
        ? "Web Push real ativado e sincronizado para este dispositivo!"
        : res.reason || "Não foi possível ativar o Web Push.",
    });
    await refreshStatus();
    setLoadingNotif(false);
  };

  const isIosWeb = status?.isIosWeb;
  const isNativeAndroid = status?.nativeStatus?.isNative && status.nativeStatus.platform === "android";

  return (
    <div className="w-full space-y-4">
      {/* Guia Obrigatório para iOS Safari fora do modo instalado */}
      {isIosWeb && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2.5 text-left">
          <div className="flex items-center gap-2.5 text-amber-300">
            <AlertTriangle size={18} className="shrink-0" />
            <h5 className="text-xs sm:text-sm font-black uppercase tracking-wide">
              Instale o App no iPhone para Receber Notificações
            </h5>
          </div>
          <p className="text-xs text-[#E2E8F0] leading-relaxed">
            No iOS (iPhone/iPad), o Safari só libera Web Push quando o aplicativo está aberto pela Tela de Início:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#F8FAFC]">
            <div className="flex items-center gap-2 rounded-lg bg-black/30 border border-white/10 px-3 py-2">
              <Share size={15} className="text-amber-300 shrink-0" />
              <span>1. Toque em <strong>Compartilhar</strong> na barra do Safari</span>
            </div>
            <div className="flex items-center gap-2 rounded-lg bg-black/30 border border-white/10 px-3 py-2">
              <PlusSquare size={15} className="text-amber-300 shrink-0" />
              <span>2. Escolha <strong>Adicionar à Tela de Início</strong> e abra o ícone</span>
            </div>
          </div>
        </div>
      )}

      {/* Checklist das 3 Permissões Críticas no Android Nativo (Capacitor) */}
      {isNativeAndroid && status?.nativeStatus && (
        <div className="rounded-xl border border-emerald-500/30 bg-[#0B0B0C] p-4 space-y-3 text-left">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Smartphone size={17} className="text-emerald-400" />
              <h5 className="text-xs sm:text-sm font-black text-white uppercase tracking-wide">
                Permissões Nativas Android (Alarmes Exatos)
              </h5>
            </div>
            <span className="text-[11px] font-bold text-emerald-400">
              {status.nativeStatus.scheduledCount} alarmes agendados (7 dias)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <button
              type="button"
              onClick={async () => {
                await requestNativeNotificationPermissions();
                await refreshStatus();
              }}
              className="p-3 rounded-lg border border-[#26262A] bg-[#131315] hover:border-[#3F3F46] text-left space-y-1 cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <Bell size={14} className="text-[var(--gm-primary)]" />
                <span className={status.nativeStatus.postNotifications === "granted" ? "text-emerald-400 font-bold" : "text-amber-400 font-bold"}>
                  {status.nativeStatus.postNotifications === "granted" ? "Ativa" : "Configurar"}
                </span>
              </div>
              <p className="font-bold text-white">Notificações</p>
              <p className="text-[11px] text-[#8B8B92]">POST_NOTIFICATIONS</p>
            </button>

            <button
              type="button"
              onClick={async () => {
                await openNativeExactAlarmSettings();
                await refreshStatus();
              }}
              className="p-3 rounded-lg border border-[#26262A] bg-[#131315] hover:border-[#3F3F46] text-left space-y-1 cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <AlarmClock size={14} className="text-[var(--gm-primary)]" />
                <span className={status.nativeStatus.exactAlarms === "granted" ? "text-emerald-400 font-bold" : "text-amber-400 font-bold"}>
                  {status.nativeStatus.exactAlarms === "granted" ? "Ativa" : "Liberar"}
                </span>
              </div>
              <p className="font-bold text-white">Alarmes Exatos</p>
              <p className="text-[11px] text-[#8B8B92]">Disparo exato em Doze</p>
            </button>

            <button
              type="button"
              onClick={async () => {
                await openNativeBatterySettings();
                await refreshStatus();
              }}
              className="p-3 rounded-lg border border-[#26262A] bg-[#131315] hover:border-[#3F3F46] text-left space-y-1 cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <BatteryCharging size={14} className="text-[var(--gm-primary)]" />
                <span className={status.nativeStatus.batteryOptimizationIgnored === "granted" ? "text-emerald-400 font-bold" : "text-amber-400 font-bold"}>
                  {status.nativeStatus.batteryOptimizationIgnored === "granted" ? "Livre" : "Ajustar"}
                </span>
              </div>
              <p className="font-bold text-white">Sem Restrição de Bateria</p>
              <p className="text-[11px] text-[#8B8B92]">Evita congelamento do SO</p>
            </button>
          </div>
        </div>
      )}

      {/* Resumo da Arquitetura 4 Camadas & Ativação Web Push */}
      <div className="rounded-lg border border-[#26262A] bg-[#0B0B0C] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#26262A] pb-3.5">
          <div className="flex items-center gap-3 text-left">
            <div className="w-9 h-9 rounded-md bg-[var(--gm-primary)]/15 border border-[var(--gm-primary)]/30 text-[var(--gm-primary)] flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h5 className="text-xs sm:text-sm font-black text-[#F2F2F3] uppercase tracking-wider">
                Ferramentas de Teste (4 Camadas)
              </h5>
              <p className="text-[11px] text-[#8B8B92]">
                Plataforma: <strong className="text-[#CBD5E1]">{PLATFORM_LABELS[status?.platform || "web"] || "Web"}</strong>
                {status?.pushSubscribed ? " · Web Push ativo" : ""}
                {status?.storagePersisted ? " · Armazenamento persistente" : ""}
              </p>
            </div>
          </div>

          {!isIosWeb && !status?.pushSubscribed && (
            <button
              type="button"
              disabled={loadingNotif}
              onClick={handleActivatePush}
              className="h-9 px-3.5 rounded-[6px] bg-[var(--gm-primary)] text-[#0B0B0C] font-black text-[11px] uppercase tracking-wider hover:brightness-110 transition-colors cursor-pointer shrink-0 self-start sm:self-auto"
            >
              Ativar Web Push Real
            </button>
          )}
        </div>

        {/* Os 3 Botões Obrigatórios de Teste */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* 1. Testar notificação */}
          <button
            type="button"
            disabled={loadingNotif}
            onClick={handleTestNotif}
            className="h-11 px-4 rounded-[8px] border border-[var(--gm-primary)]/40 bg-[var(--gm-primary)]/15 hover:bg-[var(--gm-primary)]/25 text-[#F2F2F3] text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98]"
          >
            {loadingNotif ? (
              <Loader2 size={15} className="animate-spin text-[var(--gm-primary)]" />
            ) : (
              <Bell size={15} className="text-[var(--gm-primary)]" />
            )}
            <span>Testar notificação</span>
          </button>

          {/* 2. Testar alarme (5s) */}
          <button
            type="button"
            disabled={alarmCountdown > 0}
            onClick={handleTestAlarm5s}
            className={`h-11 px-4 rounded-[8px] border text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98] ${
              alarmCountdown > 0
                ? "border-amber-500/50 bg-amber-500/20 text-amber-200"
                : "border-[#26262A] bg-[#131315] hover:bg-[#1B1B1E] hover:border-[#3F3F46] text-[#F2F2F3]"
            }`}
          >
            <Clock size={15} className={alarmCountdown > 0 ? "animate-spin text-amber-300" : "text-amber-400"} />
            <span>{alarmCountdown > 0 ? `Disparando em ${alarmCountdown}s...` : "Testar alarme (5s)"}</span>
          </button>

          {/* 3. Testar som */}
          <button
            type="button"
            onClick={handleTestSound}
            className={`h-11 px-4 rounded-[8px] border text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.98] ${
              soundPlaying
                ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-200"
                : "border-[#26262A] bg-[#131315] hover:bg-[#1B1B1E] hover:border-[#3F3F46] text-[#F2F2F3]"
            }`}
          >
            {soundPlaying ? (
              <>
                <VolumeX size={15} className="text-emerald-300" />
                <span>Parar som</span>
              </>
            ) : (
              <>
                <Volume2 size={15} className="text-emerald-400" />
                <span>Testar som</span>
              </>
            )}
          </button>
        </div>

        {/* Feedback instantâneo */}
        {feedback && (
          <div
            className={`rounded-lg px-3.5 py-2.5 text-xs flex items-center gap-2 border text-left ${
              feedback.kind === "ok"
                ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                : "bg-amber-500/10 border-amber-500/30 text-amber-300"
            }`}
          >
            {feedback.kind === "ok" ? (
              <CheckCircle2 size={15} className="shrink-0" />
            ) : (
              <AlertTriangle size={15} className="shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}
      </div>
    </div>
  );
}
