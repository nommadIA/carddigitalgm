
import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { checkAlarms, markAlarmAsTriggered } from "../../lib/alarmSystem";
import { Bell, X } from "lucide-react";
import { BudgetAlarm } from "../../types";
import { readSettingsLocal } from "../../lib/settings";
import {
  DEFAULT_OFFICIAL_APP_LOGO,
  isRenderableLogoUrl,
  readOfficialBrandingCache,
} from "../../lib/officialBranding";
import { triggerRealNotification } from "../../lib/realNotification";
import { broadcastAppNotification } from "../../lib/syncHub";
import { usePlanAccess } from "../../hooks/usePlanAccess";

// Fast typing effect for premium notifications
const TypewriterText = ({ text }: { text: string }) => {
  const [displayedText, setDisplayedText] = useState("");

  useEffect(() => {
    let active = true;
    let i = 0;
    setDisplayedText("");

    const interval = setInterval(() => {
      if (active) {
        if (i < text.length) {
          setDisplayedText(text.substring(0, i + 1));
          i++;
        } else {
          clearInterval(interval);
        }
      }
    }, 18); // Fluid 18ms speed

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [text]);

  return <span className="transition-all duration-150">{displayedText}</span>;
};

const AlarmToast = () => {
  const navigate = useNavigate();
  const { canAccess } = usePlanAccess();
  const alarmsAllowed = canAccess("alarms").allowed;
  const realtimeAllowed = canAccess("realtime_alarms").allowed;
  const [alarms, setAlarms] = useState<BudgetAlarm[]>([]);
  const triggeredIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!alarmsAllowed) {
      setAlarms([]);
      return;
    }

    // Solicita permissão para notifications do navegador
    if ("Notification" in window && Notification.permission === "default") {
      Notification.requestPermission();
    }

    const runAlarmCheck = () => {
      const alarm = checkAlarms();
      if (alarm) {
        if (triggeredIdsRef.current.has(alarm.id)) return;
        triggeredIdsRef.current.add(alarm.id);

        // Marca imediatamente como disparado antes dos efeitos assíncronos para bloquear concorrência/SW
        markAlarmAsTriggered(alarm.id);

        setAlarms([alarm]);

        // Dispara apenas UMA notificação única (com 1 som e tag única no SO)
        const text = getNotificationText(alarm);
        const currentSettings = readSettingsLocal();
        const userLogo = currentSettings?.company_logo_url || currentSettings?.avatar_url || undefined;
        triggerRealNotification({
          title: `⏰ CardDigital GM · Alarme (${alarm.time})`,
          body: text,
          icon: userLogo,
          inAppToast: false, // O AlarmToast já renderiza o card visual interno
          dedupeKey: `alarm_${alarm.id}`,
        }).catch(() => {});

        // Registra no sino e sincroniza com outros dispositivos SEM disparar som/SO duplicado neste dispositivo
        if (realtimeAllowed) {
          try {
            const tid = typeof localStorage !== "undefined" ? localStorage.getItem("tenant_id") : null;
            broadcastAppNotification(tid, {
              id: `alarm_${alarm.id}`,
              title: `⏰ Alarme (${alarm.time}): ${alarm.clientName}`,
              message: text,
              type: "alarm",
              icon: userLogo,
              url: alarm.type === "EXPENSE" ? "/expenses" : alarm.type === "NOTE" ? "/notes" : "/budgets",
              skipInAppToast: true,
              skipLocalSoundAndOs: true,
            });
          } catch (e) {}
        }
      }
    };

    // 1. Checagem imediata na montagem
    runAlarmCheck();

    // 2. Polling a cada 10 segundos
    const interval = setInterval(runAlarmCheck, 10000);

    // 3. Resiliência: checagem imediata quando a aba/janela volta de minimizado/segundo plano
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        runAlarmCheck();
      } else {
        // Quando entra em segundo plano, avisa o Service Worker para manter sincronização
        if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage({ type: "CHECK_BACKGROUND_ALARMS" });
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [alarmsAllowed, realtimeAllowed]);

  const dismiss = (id: string) => {
    setAlarms(prev => prev.filter(a => a.id !== id));
  };

  const getNotificationText = (alarm: BudgetAlarm) => {
    if (alarm.type === 'EXPENSE') {
      return `Lembrete: O pagamento da despesa de "${alarm.clientName}" está agendado para às ${alarm.time}.`;
    }
    if (alarm.type === 'NOTE') {
      return `Atenção: O lembrete da nota "${alarm.clientName}" está programado para às ${alarm.time}.`;
    }
    return `Olá! O orçamento "${alarm.clientName}" está em andamento. Lembre-se de concluir antes do prazo estipulado de ${alarm.deliveryDays || 5} dias.`;
  };

  if (!alarmsAllowed || alarms.length === 0) return null;

  const settings = readSettingsLocal();
  const companyName = settings?.company_name || "GM Edificação";
  const userRegisteredLogo = settings?.company_logo_url || settings?.avatar_url || null;
  const cachedOfficial = readOfficialBrandingCache();
  const officialAppLogo = isRenderableLogoUrl(cachedOfficial.favicon_url)
    ? cachedOfficial.favicon_url!
    : DEFAULT_OFFICIAL_APP_LOGO;

  return (
    <div 
      className="gm-alarm-host pointer-events-none fixed bottom-20 right-3 sm:bottom-6 sm:right-6 z-[99999] flex flex-col items-end gap-3"
      style={{
        background: "transparent",
        border: "none",
        boxShadow: "none",
        backdropFilter: "none",
        WebkitBackdropFilter: "none",
        padding: 0,
        margin: 0,
        pointerEvents: "none",
      }}
    >
      {alarms.map((alarm) => {
        const descriptionText = getNotificationText(alarm);

        return (
          <div
            key={alarm.id}
            style={{
              background: "#131315",
              borderRadius: "8px",
              border: "1px solid #26262A",
              boxShadow: "0 24px 48px -12px rgba(0, 0, 0, 0.88)",
            }}
            className="pointer-events-auto w-[380px] max-w-[calc(100vw-24px)] rounded-lg p-4 sm:p-5 animate-scale-up sm:animate-slide-up transition-all relative overflow-hidden group"
          >
            {/* Header: FIVE ICON (Logo Oficial do App CardDigital GM) + Identificação do Sistema */}
            <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-[#26262A] relative z-10">
              <div className="flex items-center gap-2.5 min-w-0">
                {/* FIVE ICON oficial do App CardDigital GM */}
                <div className="w-7 h-7 rounded-[4px] border border-[#26262A] flex items-center justify-center overflow-hidden bg-[#0B0B0C] shrink-0 !p-0">
                  <img
                    src={officialAppLogo}
                    alt="CardDigital GM Oficial"
                    className="w-full h-full object-cover scale-[1.3] transform"
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).src = "/logo.png";
                    }}
                  />
                </div>
                {/* Texto CardDigital GM */}
                <div className="flex items-center leading-none">
                  <span className="text-[14px] sm:text-[15px] font-bold text-white tracking-tight flex items-center" style={{ fontFamily: "'Funnel Display', sans-serif" }}>
                    CardDigital<span className="text-[#FE540B] font-black ml-1.5" style={{ fontFamily: "'Funnel Display', sans-serif", fontWeight: 800 }}>GM</span>
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-orange-500/15 border border-orange-500/35 text-[11px] font-bold uppercase tracking-wider text-orange-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-orange-500 animate-ping" />
                  AGORA
                </span>
              </div>
            </div>

            <div className="flex items-start gap-3.5 relative z-10">
              {/* Icon Box: LOGO CADASTRADO PELA CONTA DO USUÁRIO */}
              <div className="w-12 h-12 rounded-md bg-[#0B0B0C] border border-[#26262A] flex items-center justify-center shrink-0 relative overflow-hidden p-1">
                {userRegisteredLogo ? (
                  <img
                    src={userRegisteredLogo}
                    alt={companyName}
                    className="w-full h-full object-contain rounded-[4px]"
                  />
                ) : (
                  <>
                    <div className="absolute inset-0 bg-[var(--gm-primary)]/10" />
                    <Bell size={20} className="text-[var(--gm-primary)] relative z-10 animate-bell-ring" />
                  </>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="text-white font-bold text-[13px] tracking-tight uppercase leading-snug">
                    {alarm.type === 'EXPENSE' ? 'Lembrete de Despesa' : alarm.type === 'NOTE' ? 'Lembrete de Nota' : 'Orçamento Aprovado'}
                  </div>
                  <button
                    className="h-7 w-7 rounded-[4px] bg-[#1B1B1E] hover:bg-[#26262A] active:scale-95 text-[#8B8B92] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 -mt-0.5 border border-[#26262A]"
                    onClick={(e) => { e.stopPropagation(); dismiss(alarm.id); }}
                    type="button"
                    title="Fechar"
                  >
                    <X size={13} />
                  </button>
                </div>

                {/* Clean, fully left-aligned description with smooth Typewriter typing animation */}
                <div className="text-xs text-[#CBD5E1] leading-relaxed text-left font-normal">
                  <TypewriterText text={descriptionText} />
                </div>
              </div>
            </div>

            {/* Action Buttons: estilo sólido Forge UI */}
            <div className="flex items-center gap-2.5 mt-4 pt-0.5 relative z-10 w-full">
              <button
                className="flex-1 h-9 rounded-[6px] bg-[#1B1B1E] hover:bg-[#26262A] active:scale-[0.98] text-white text-[11px] font-bold uppercase tracking-wider transition-colors flex items-center justify-center border border-[#26262A] cursor-pointer whitespace-nowrap"
                onClick={(e) => { e.stopPropagation(); dismiss(alarm.id); }}
                type="button"
              >
                Entendido
              </button>

              <button
                className="flex-1 h-9 rounded-[6px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 active:scale-[0.98] text-[#0B0B0C] text-[11px] font-black uppercase tracking-wider transition-colors flex items-center justify-center cursor-pointer whitespace-nowrap"
                onClick={(e) => {
                  e.stopPropagation();
                  const targetId = alarm.budgetId;
                  const targetType = alarm.type;
                  let targetPath = '';
                  if (targetType === 'NOTE') {
                     targetPath = `/notes?id=${targetId}`;
                  } else if (targetType === 'EXPENSE') {
                     targetPath = `/expenses?id=${targetId}`;
                  } else {
                     targetPath = `/budgets?id=${targetId}`;
                  }

                  // Grava para detecção mesmo em caso de transição de rota ou recarregamento
                  try {
                    sessionStorage.setItem('gm_signal_item_id', targetId);
                    sessionStorage.setItem('gm_signal_item_type', targetType);
                  } catch (err) {}

                  // Dispara evento imediato para componentes já montados na tela
                  window.dispatchEvent(new CustomEvent('gm-signal-item', {
                    detail: { id: targetId, type: targetType }
                  }));

                  navigate(targetPath, { state: { signalId: targetId, timestamp: Date.now() } });
                  dismiss(alarm.id);
                }}
                type="button"
              >
                Visualizar
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default AlarmToast;
