// components/notifications/CriticalAlarmModal.tsx
import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { BellRing, Check, Clock, VolumeX, X } from "lucide-react";
import {
  completeReminderAction,
  snoozeReminder10Min,
  type CriticalAlarmEventDetail,
} from "../../lib/notificationEngine";
import { stopAlarmRingtone } from "../../lib/audio";

export default function CriticalAlarmModal() {
  const [activeAlarm, setActiveAlarm] = useState<CriticalAlarmEventDetail | null>(null);

  useEffect(() => {
    const onFired = (ev: Event) => {
      const custom = ev as CustomEvent<CriticalAlarmEventDetail>;
      if (custom.detail) {
        setActiveAlarm(custom.detail);
      }
    };
    const onDismissed = () => {
      stopAlarmRingtone();
      setActiveAlarm(null);
    };

    window.addEventListener("gm_critical_alarm_fired", onFired);
    window.addEventListener("gm_critical_alarm_dismissed", onDismissed);
    return () => {
      window.removeEventListener("gm_critical_alarm_fired", onFired);
      window.removeEventListener("gm_critical_alarm_dismissed", onDismissed);
    };
  }, []);

  const handleComplete = () => {
    if (!activeAlarm) return;
    completeReminderAction(activeAlarm.id);
    setActiveAlarm(null);
  };

  const handleSnooze = () => {
    if (!activeAlarm) return;
    snoozeReminder10Min({
      id: activeAlarm.id,
      title: activeAlarm.title,
      body: activeAlarm.body,
      url: activeAlarm.url,
    });
    setActiveAlarm(null);
  };

  const handleSilence = () => {
    stopAlarmRingtone();
    setActiveAlarm(null);
  };

  return (
    <AnimatePresence>
      {activeAlarm && (
        <div className="fixed inset-0 z-[100020] flex items-end sm:items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <motion.div
            role="alertdialog"
            aria-modal="true"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ duration: 0.18 }}
            className="w-full max-w-md rounded-2xl border border-[var(--gm-primary)]/40 bg-[#121318] text-[#F8FAFC] p-5 sm:p-6 shadow-2xl space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[var(--gm-primary)]/18 border border-[var(--gm-primary)]/35 text-[var(--gm-primary)] flex items-center justify-center shrink-0">
                  <BellRing size={22} className="animate-bounce" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--gm-primary)] block">
                    {activeAlarm.priority === "critical" ? "Alarme Crítico" : "Lembrete"}
                  </span>
                  <h4 className="text-sm sm:text-base font-bold text-white leading-snug break-words">
                    {activeAlarm.title}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSilence}
                aria-label="Fechar alarme"
                className="w-8 h-8 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[#94A3B8] hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {activeAlarm.body && (
              <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed bg-[#0B0B0F] border border-white/[0.06] rounded-xl p-3.5">
                {activeAlarm.body}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleComplete}
                className="h-11 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#0B0B0C] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Check size={16} strokeWidth={2.6} />
                <span>Concluir</span>
              </button>

              <button
                type="button"
                onClick={handleSnooze}
                className="h-11 px-4 rounded-xl bg-[var(--gm-primary)]/18 hover:bg-[var(--gm-primary)]/28 border border-[var(--gm-primary)]/40 text-[var(--gm-primary)] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Clock size={16} />
                <span>Adiar 10 min</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleSilence}
              className="w-full h-9 rounded-lg border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] text-xs font-semibold text-[#94A3B8] hover:text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <VolumeX size={14} />
              <span>Silenciar toque</span>
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
