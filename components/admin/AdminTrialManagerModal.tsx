import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Bell,
  Check,
  Clock,
  History,
  Lock,
  Minus,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  X,
  XCircle,
} from "lucide-react";
import type { RegisteredUserRecord } from "../../lib/adminUsersService";
import {
  fetchAdminUserTrialStatus,
  manageAdminUserTrial,
  type TrialAction,
  type TrialAuditLogEntry,
  type UserTrialStatusResponse,
} from "../../lib/adminTrialService";
import { ensureCrystalGlassEngine } from "../../lib/crystalGlassEngine";
import { sendRemoteUserNotification } from "../../lib/syncHub";
import { openWhatsapp } from "../../services/whatsApp";
import { pushToast } from "../../store/toast";
import { WhatsAppIcon } from "../ui/WhatsAppIcon";

interface AdminTrialManagerModalProps {
  userRecord: RegisteredUserRecord;
  adminEmail: string;
  onClose: () => void;
  onUpdated: () => void;
}

const DAY_MS = 86_400_000;

function formatPhoneBR(value: string) {
  const digits = (value || "").replace(/\D/g, "").slice(0, 11);
  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function formatDateCompactBR(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatDateShortBR(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "—";
  return d.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function getActionLabel(action: TrialAction): { label: string; tone: "emerald" | "amber" | "sky" | "rose" } {
  switch (action) {
    case "increase":
      return { label: "Aumentou", tone: "emerald" };
    case "decrease":
      return { label: "Diminuiu", tone: "amber" };
    case "set_days":
      return { label: "Definiu", tone: "sky" };
    case "zero":
      return { label: "Zerou", tone: "rose" };
    default:
      return { label: "Ajuste", tone: "sky" };
  }
}

const REASON_PRESETS: Record<TrialAction, Array<{ short: string; full: string }>> = {
  increase: [
    { short: "Extensão", full: "Extensão para avaliação" },
    { short: "Cortesia", full: "Cortesia comercial" },
    { short: "Suporte", full: "Compensação de suporte" },
  ],
  decrease: [
    { short: "Redução", full: "Redução administrativa do teste" },
    { short: "Correção", full: "Correção de período de teste" },
    { short: "Ajuste", full: "Ajuste de prazo promocional" },
  ],
  set_days: [
    { short: "Ajuste", full: "Ajuste manual administrativo" },
    { short: "Personalizado", full: "Período de teste personalizado" },
    { short: "Cortesia", full: "Cortesia comercial" },
  ],
  zero: [
    { short: "Encerramento", full: "Encerramento imediato do teste" },
    { short: "Solicitação", full: "Solicitação do usuário" },
    { short: "Uso indevido", full: "Uso indevido do período de teste" },
  ],
};

export default function AdminTrialManagerModal({
  userRecord,
  adminEmail,
  onClose,
  onUpdated,
}: AdminTrialManagerModalProps) {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const [activeTab, setActiveTab] = useState<"manage" | "audit">("manage");
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [serverStatus, setServerStatus] = useState<UserTrialStatusResponse | null>(null);

  const [action, setAction] = useState<TrialAction>("increase");
  const [daysInput, setDaysInput] = useState<string>("7");
  const [reason, setReason] = useState<string>(REASON_PRESETS.increase[0].full);
  const [reasonEditedManually, setReasonEditedManually] = useState<boolean>(false);

  const [sendSystemNotif, setSendSystemNotif] = useState<boolean>(true);
  const [sendWhatsAppNotif, setSendWhatsAppNotif] = useState<boolean>(false);
  const [phoneInput, setPhoneInput] = useState<string>(
    userRecord.phone ? formatPhoneBR(userRecord.phone) : ""
  );

  const [confirmStepOpen, setConfirmStepOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  useEffect(() => {
    ensureCrystalGlassEngine();
  }, []);

  const loadServerTrialStatus = async () => {
    setLoadingStatus(true);
    setStatusError(null);
    const res = await fetchAdminUserTrialStatus(userRecord.email);
    if (res.ok) {
      setServerStatus(res);
    } else {
      setStatusError(res.error || "Não foi possível consultar o servidor.");
    }
    setLoadingStatus(false);
  };

  useEffect(() => {
    void loadServerTrialStatus();
  }, [userRecord.email]);

  const handleModalPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = modalRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xPct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    el.style.setProperty("--cg-sheen-x", `${xPct.toFixed(1)}%`);
    el.style.setProperty("--cg-sheen-y", `${yPct.toFixed(1)}%`);
  };

  const effectiveStatus = serverStatus?.status || userRecord.status;
  const effectiveStartsAt = serverStatus?.startsAt ?? userRecord.trialStartsAt ?? userRecord.createdAt ?? null;
  const effectiveExpiresAt = serverStatus?.expiresAt ?? userRecord.expiresAt ?? null;
  const effectiveDaysRemaining =
    typeof serverStatus?.daysRemaining === "number"
      ? serverStatus.daysRemaining
      : typeof userRecord.daysRemaining === "number"
        ? userRecord.daysRemaining
        : 0;
  const hasActivePaidSubscription = Boolean(
    serverStatus?.hasActivePaidSubscription ?? userRecord.status === "ativo"
  );
  const isMaster = Boolean(serverStatus?.isMaster ?? userRecord.status === "adm");
  const auditLogs: TrialAuditLogEntry[] = serverStatus?.auditLogs || [];

  const parsedDays = useMemo(() => {
    if (action === "zero") return 0;
    const cleaned = daysInput.replace(/[^\d]/g, "");
    if (!cleaned) return NaN;
    return Number.parseInt(cleaned, 10);
  }, [action, daysInput]);

  const preview = useMemo(() => {
    const serverNowMs = serverStatus?.serverTime
      ? new Date(serverStatus.serverTime).getTime()
      : Date.now();
    const safeNowMs = Number.isFinite(serverNowMs) ? serverNowMs : Date.now();
    const currentExpMs = effectiveExpiresAt ? new Date(effectiveExpiresAt).getTime() : NaN;

    if (action === "zero") {
      return {
        valid: true,
        nextDays: 0,
        nextStatus: "expirado" as const,
        nextExpiresAt: new Date(safeNowMs).toISOString(),
      };
    }

    if (!Number.isInteger(parsedDays)) {
      return { valid: false, nextDays: effectiveDaysRemaining, nextStatus: "teste" as const, nextExpiresAt: null };
    }

    if (action === "increase") {
      if (parsedDays < 1 || parsedDays > 3650) {
        return { valid: false, nextDays: effectiveDaysRemaining, nextStatus: "teste" as const, nextExpiresAt: null };
      }
      const baseMs = Number.isFinite(currentExpMs) && currentExpMs > safeNowMs ? currentExpMs : safeNowMs;
      const nextExpMs = baseMs + parsedDays * DAY_MS;
      const nextDays = Math.max(1, Math.ceil((nextExpMs - safeNowMs) / DAY_MS));
      return {
        valid: true,
        nextDays,
        nextStatus: "teste" as const,
        nextExpiresAt: new Date(nextExpMs).toISOString(),
      };
    }

    if (action === "decrease") {
      if (parsedDays < 1 || parsedDays > 3650) {
        return { valid: false, nextDays: effectiveDaysRemaining, nextStatus: "teste" as const, nextExpiresAt: null };
      }
      if (!Number.isFinite(currentExpMs) || currentExpMs <= safeNowMs) {
        return {
          valid: true,
          nextDays: 0,
          nextStatus: "expirado" as const,
          nextExpiresAt: new Date(safeNowMs).toISOString(),
        };
      }
      const nextExpMs = currentExpMs - parsedDays * DAY_MS;
      if (nextExpMs <= safeNowMs) {
        return {
          valid: true,
          nextDays: 0,
          nextStatus: "expirado" as const,
          nextExpiresAt: new Date(safeNowMs).toISOString(),
        };
      }
      const nextDays = Math.max(0, Math.ceil((nextExpMs - safeNowMs) / DAY_MS));
      return {
        valid: true,
        nextDays,
        nextStatus: nextDays > 0 ? ("teste" as const) : ("expirado" as const),
        nextExpiresAt: new Date(nextExpMs).toISOString(),
      };
    }

    if (parsedDays < 0 || parsedDays > 3650) {
      return { valid: false, nextDays: effectiveDaysRemaining, nextStatus: "teste" as const, nextExpiresAt: null };
    }
    if (parsedDays === 0) {
      return {
        valid: true,
        nextDays: 0,
        nextStatus: "expirado" as const,
        nextExpiresAt: new Date(safeNowMs).toISOString(),
      };
    }
    return {
      valid: true,
      nextDays: parsedDays,
      nextStatus: "teste" as const,
      nextExpiresAt: new Date(safeNowMs + parsedDays * DAY_MS).toISOString(),
    };
  }, [action, parsedDays, serverStatus?.serverTime, effectiveExpiresAt, effectiveDaysRemaining]);

  const requiresConfirmation =
    action === "zero" ||
    action === "decrease" ||
    (action === "set_days" && preview.valid && (preview.nextDays === 0 || preview.nextDays < effectiveDaysRemaining));

  const handleSelectAction = (nextAction: TrialAction) => {
    setAction(nextAction);
    setConfirmStepOpen(false);
    if (!reasonEditedManually) {
      setReason(REASON_PRESETS[nextAction][0].full);
    }
    if (nextAction === "increase") {
      setDaysInput("7");
    } else if (nextAction === "decrease") {
      setDaysInput("3");
      setSendWhatsAppNotif(false);
    } else if (nextAction === "set_days") {
      setDaysInput("7");
    } else if (nextAction === "zero") {
      setDaysInput("0");
      setSendWhatsAppNotif(false);
    }
  };

  const executeTrialUpdate = async () => {
    if (hasActivePaidSubscription || isMaster) return;

    const cleanReason = reason.trim() || REASON_PRESETS[action][0].full;
    if (cleanReason.length < 3) {
      pushToast({
        title: "Motivo obrigatório",
        message: "Informe pelo menos 3 caracteres para registrar na auditoria.",
        type: "error",
      });
      return;
    }

    if (!preview.valid) {
      pushToast({
        title: "Valor inválido",
        message: "Informe uma quantidade válida de dias.",
        type: "error",
      });
      return;
    }

    setSubmitting(true);
    const result = await manageAdminUserTrial({
      targetEmail: userRecord.email,
      targetName: userRecord.name,
      targetUserId: userRecord.id,
      targetTenantId: userRecord.tenantId || null,
      action,
      days: action === "zero" ? 0 : parsedDays,
      reason: cleanReason,
    });
    setSubmitting(false);

    if (!result.ok) {
      pushToast({
        title:
          result.code === "paid_subscription_protected"
            ? "Assinatura Paga Protegida"
            : "Erro ao atualizar teste",
        message: result.error || "Não foi possível aplicar a alteração.",
        type: "error",
      });
      setConfirmStepOpen(false);
      return;
    }

    const finalDays = result.daysRemaining ?? 0;
    const isZeroed = result.status === "expirado" || finalDays === 0;

    if (sendSystemNotif) {
      try {
        await sendRemoteUserNotification({
          targetTenantId: userRecord.tenantId || null,
          targetEmail: userRecord.email,
          title: isZeroed ? "Período de Teste Encerrado" : "Período de Teste Atualizado",
          message: isZeroed
            ? "Seu período de teste no CardDigital GM foi encerrado. Acesse Planos para ativar uma assinatura."
            : `Seu período de teste foi ajustado para ${finalDays} ${finalDays === 1 ? "dia restante" : "dias restantes"} (até ${formatDateShortBR(result.expiresAt)}).`,
          type: "system",
          url: "/planos",
          createdBy: adminEmail || "gmedificacao@gmail.com",
        });
      } catch (err) {
        console.warn("Aviso ao enviar notificação no app:", err);
      }
    }

    if (sendWhatsAppNotif) {
      try {
        const appUrl = window.location.origin;
        const phoneTarget = (phoneInput || userRecord.phone || "").replace(/\D/g, "");
        const text = isZeroed
          ? `Olá, *${userRecord.name}*!\n\nSeu período de teste no *CardDigital GM* foi encerrado.\n\nAtive sua assinatura em:\n${appUrl}/planos`
          : `Olá, *${userRecord.name}*!\n\nSeu período de teste no *CardDigital GM* foi atualizado para *${finalDays} ${finalDays === 1 ? "dia restante" : "dias restantes"}* (até ${formatDateShortBR(result.expiresAt)}).\n\nAcesse: ${appUrl}`;
        openWhatsapp(phoneTarget || "5598984242784", text);
      } catch (err) {
        console.warn("Aviso ao abrir WhatsApp:", err);
      }
    }

    pushToast({
      title: isZeroed ? "Teste Zerado" : "Teste Atualizado",
      message: isZeroed
        ? `${userRecord.name}: 0d (acesso bloqueado).`
        : `${userRecord.name}: ${result.previousDays ?? effectiveDaysRemaining}d → ${finalDays}d.`,
      type: isZeroed ? "info" : "success",
    });

    setConfirmStepOpen(false);
    setReasonEditedManually(false);
    setReason(REASON_PRESETS[action][0].full);
    await loadServerTrialStatus();
    onUpdated();
  };

  const handlePrimaryClick = () => {
    if (hasActivePaidSubscription || isMaster) return;

    if (!preview.valid) {
      pushToast({
        title: "Valor inválido",
        message: "Informe uma quantidade válida de dias.",
        type: "error",
      });
      return;
    }

    if (requiresConfirmation && !confirmStepOpen) {
      setConfirmStepOpen(true);
      return;
    }

    void executeTrialUpdate();
  };

  const presets = [1, 3, 7, 15, 30];
  const statusLabel = hasActivePaidSubscription
    ? "Pago"
    : effectiveStatus === "expirado"
      ? "Expirado"
      : effectiveStatus === "solicitou_liberacao"
        ? "Pendente"
        : "Em teste";

  const statusTextToneClass = hasActivePaidSubscription
    ? "text-emerald-400"
    : effectiveStatus === "expirado" || effectiveDaysRemaining <= 0
      ? "text-rose-400"
      : effectiveStatus === "solicitou_liberacao"
        ? "text-amber-400"
        : "text-sky-400";

  return (
    <div
      className="fixed inset-0 z-[100000] flex items-end sm:items-center justify-center p-0 sm:p-4 gm-crystal-backdrop animate-fade-in"
      onClick={onClose}
    >
      <motion.div
        ref={modalRef}
        data-glass="modal"
        onPointerMove={handleModalPointerMove}
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gm-trial-modal-title"
        className="gm-adm-modal gm-crystal-modal gm-trial-static-modal overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Brilho especular CRYSTAL Liquid Glass */}
        <span aria-hidden="true" className="gm-crystal-modal-sheen" />

        {/* 1. CABEÇALHO PADRONIZADO (ALTURA FIXA 64px, CONTROLES UNIFORMES 36px / RAIO 11px) */}
        <div className="gm-crystal-modal-header gm-trial-static-header relative z-[2] shrink-0 flex items-center justify-between gap-3 px-5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="gm-crystal-emblem w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0">
              <Clock size={17} strokeWidth={2} className="text-sky-400" />
            </div>
            <h3
              id="gm-trial-modal-title"
              className="gm-adm-modal-title !text-[15.5px] !font-semibold tracking-[-0.015em] leading-none truncate"
            >
              Período de Teste
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Segmented Control (36px track, 28px tabs, raio interno matemático 8px) */}
            <div
              role="tablist"
              aria-label="Seções do período de teste"
              className="gm-crystal-segmented inline-flex items-center h-9 p-1 rounded-[11px] gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "manage"}
                onClick={() => setActiveTab("manage")}
                className={`h-7 px-3 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === "manage"
                    ? "gm-crystal-segmented-active"
                    : "gm-adm-muted hover:opacity-100 border border-transparent"
                }`}
              >
                <SlidersHorizontal size={14} strokeWidth={2} className="shrink-0" />
                <span>Ajustar</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "audit"}
                onClick={() => setActiveTab("audit")}
                className={`h-7 px-3 rounded-[8px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                  activeTab === "audit"
                    ? "gm-crystal-segmented-active"
                    : "gm-adm-muted hover:opacity-100 border border-transparent"
                }`}
              >
                <History size={14} strokeWidth={2} className="shrink-0" />
                <span>Histórico</span>
                <span className="tabular-nums opacity-70 text-[11.5px]">({auditLogs.length})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadServerTrialStatus()}
              disabled={loadingStatus}
              className="gm-adm-modal-close gm-crystal-circle-btn"
              title={serverStatus?.serverTime ? `Servidor: ${formatDateCompactBR(serverStatus.serverTime)}` : "Atualizar"}
              aria-label="Atualizar dados"
            >
              <RefreshCw size={15} strokeWidth={2} className={loadingStatus ? "animate-spin" : ""} />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="gm-adm-modal-close gm-crystal-circle-btn"
              aria-label="Fechar"
            >
              <X size={15} strokeWidth={2} />
            </button>
          </div>
        </div>

        {/* 2. FAIXA DE CONTEXTO DO USUÁRIO + MÉTRICAS DO SERVIDOR (ALTURA CONSISTENTE) */}
        <div className="gm-crystal-strip gm-trial-static-strip relative z-[2] shrink-0 px-5 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-[var(--gm-primary,#FE540B)] text-white font-semibold text-[13px] flex items-center justify-center shrink-0 tracking-wide">
              {(userRecord.name || userRecord.email).slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="gm-adm-title font-semibold text-[14px] leading-tight truncate">
                  {userRecord.name}
                </span>
                <span aria-hidden="true" className="gm-adm-muted text-[12px] opacity-45 shrink-0">
                  ·
                </span>
                <span className={`text-[12px] font-semibold whitespace-nowrap shrink-0 ${statusTextToneClass}`}>
                  {statusLabel}
                </span>
              </div>
              <span className="gm-adm-muted text-[12.5px] leading-tight truncate block mt-0.5">
                {userRecord.email}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 sm:gap-7 tabular-nums shrink-0 pt-2.5 sm:pt-0 border-t sm:border-t-0 border-white/[0.08]">
            <div className="min-w-0">
              <span className="gm-adm-muted block text-[11px] font-medium leading-tight">Restante</span>
              <span className={`font-semibold text-[13.5px] leading-snug mt-0.5 block whitespace-nowrap ${statusTextToneClass}`}>
                {loadingStatus
                  ? "..."
                  : hasActivePaidSubscription
                    ? `${effectiveDaysRemaining}d · Pago`
                    : `${effectiveDaysRemaining}d`}
              </span>
            </div>
            <div className="min-w-0">
              <span className="gm-adm-muted block text-[11px] font-medium leading-tight">Início</span>
              <span className="gm-adm-title font-semibold text-[13.5px] leading-snug mt-0.5 block whitespace-nowrap">
                {formatDateShortBR(effectiveStartsAt)}
              </span>
            </div>
            <div className="min-w-0">
              <span className="gm-adm-muted block text-[11px] font-medium leading-tight">Expira em</span>
              <span className="gm-adm-title font-semibold text-[13.5px] leading-snug mt-0.5 block whitespace-nowrap">
                {formatDateCompactBR(effectiveExpiresAt)}
              </span>
            </div>
          </div>
        </div>

        {/* 3. CORPO PRINCIPAL ESTÁTICO — PREENCHE EXATAMENTE O CONTAINER TRAVADO (ZERO SALTO) */}
        <div className="gm-trial-static-body relative z-[2] px-5 sm:px-6 py-5">
          {statusError && (
            <div className="mb-3 shrink-0 rounded-[11px] px-3.5 py-2.5 bg-rose-500/12 border border-rose-500/25 text-rose-400 text-[12.5px] font-medium flex items-center gap-2">
              <AlertTriangle size={15} strokeWidth={2} className="shrink-0" />
              <span className="truncate">{statusError}</span>
            </div>
          )}

          {activeTab === "manage" ? (
            hasActivePaidSubscription || isMaster ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center px-4">
                <div className="gm-crystal-emblem--emerald w-12 h-12 rounded-[14px] flex items-center justify-center mb-3.5">
                  <Lock size={20} strokeWidth={2} className="text-emerald-400" />
                </div>
                <p className="gm-adm-title font-semibold text-[15px] tracking-[-0.01em]">
                  {isMaster ? "Conta Master protegida" : "Assinatura paga ativa"}
                </p>
                <p className="gm-adm-muted text-[13px] leading-relaxed mt-1.5 max-w-[360px]">
                  {isMaster
                    ? "Contas Master têm acesso permanente e não podem ter o período de teste alterado."
                    : "O período de teste permanece bloqueado enquanto houver uma assinatura paga vigente."}
                </p>
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto sm:overflow-visible grid grid-cols-1 md:grid-cols-12 gap-5 items-stretch">
                {/* COLUNA ESQUERDA (7 cols): Operação + Dias + Prévia (ancorada no rodapé) */}
                <div className="md:col-span-7 flex flex-col justify-between gap-4">
                  <div className="space-y-4">
                    {/* Operação */}
                    <div className="space-y-2">
                      <span className="gm-adm-field-label !text-[12px] !font-semibold">Operação</span>
                      <div className="grid grid-cols-4 gap-2">
                        {[
                          { id: "increase" as const, label: "Aumentar", icon: Plus, tone: "sky" },
                          { id: "decrease" as const, label: "Diminuir", icon: Minus, tone: "amber" },
                          { id: "set_days" as const, label: "Definir", icon: SlidersHorizontal, tone: "primary" },
                          { id: "zero" as const, label: "Zerar", icon: XCircle, tone: "rose" },
                        ].map((op) => {
                          const Icon = op.icon;
                          const isSel = action === op.id;
                          return (
                            <button
                              key={op.id}
                              type="button"
                              data-glass="chip"
                              onClick={() => handleSelectAction(op.id)}
                              className={`gm-crystal-pill !rounded-[11px] flex items-center justify-center gap-1.5 h-10 px-2.5 whitespace-nowrap ${
                                isSel ? `is-selected is-tone-${op.tone}` : ""
                              }`}
                            >
                              <Icon size={14} strokeWidth={2} className="shrink-0" />
                              <span className="text-[12.5px] font-semibold">{op.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Quantidade de dias (bloco com altura consistente para Aumentar/Diminuir/Definir/Zerar) */}
                    <div className="space-y-2 min-h-[120px] flex flex-col justify-start">
                      <span className="gm-adm-field-label !text-[12px] !font-semibold">
                        {action === "zero" ? "Ação imediata" : "Quantidade de dias"}
                      </span>

                      {action !== "zero" ? (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-5 gap-2">
                            {presets.map((preset) => {
                              const isSel = Number(daysInput) === preset;
                              const prefix = action === "increase" ? "+" : action === "decrease" ? "-" : "";
                              const tone =
                                action === "decrease"
                                  ? "amber"
                                  : action === "set_days"
                                    ? "primary"
                                    : "sky";
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  data-glass="chip"
                                  onClick={() => {
                                    setDaysInput(String(preset));
                                    setConfirmStepOpen(false);
                                  }}
                                  className={`gm-crystal-tile !rounded-[11px] h-11 ${
                                    isSel ? `is-selected is-tone-${tone}` : ""
                                  }`}
                                >
                                  <span className="text-[13.5px] font-bold tabular-nums leading-none">
                                    {prefix}{preset}d
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="relative flex items-center">
                            <input
                              type="number"
                              min={action === "set_days" ? 0 : 1}
                              max={3650}
                              step={1}
                              inputMode="numeric"
                              value={daysInput}
                              onChange={(e) => {
                                setDaysInput(e.target.value);
                                setConfirmStepOpen(false);
                              }}
                              placeholder="Informe a quantidade..."
                              className="gm-adm-modal-input gm-crystal-input !h-10 !rounded-[11px] !text-[13px] !pr-14 tabular-nums"
                            />
                            <span className="gm-adm-muted text-[12px] font-medium pointer-events-none absolute right-3.5">
                              dias
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="gm-crystal-panel flex-1 rounded-[11px] px-4 py-3.5 !border-rose-500/35 flex items-center gap-3 text-[13px]">
                          <XCircle size={18} strokeWidth={2} className="text-rose-400 shrink-0" />
                          <span className="gm-adm-muted leading-relaxed">
                            Zera o período para <strong className="text-rose-400 font-semibold">0 dias</strong> e bloqueia o acesso do usuário imediatamente.
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Prévia fixa no rodapé da coluna esquerda (sempre ocupa 40px) */}
                  <div className="gm-crystal-preview-row h-10 px-3.5 rounded-[11px] flex items-center justify-between gap-3 text-[12.5px]">
                    {preview.valid ? (
                      <>
                        <span className="gm-adm-title font-semibold tabular-nums whitespace-nowrap">
                          {effectiveDaysRemaining}d → {preview.nextDays}d
                        </span>
                        <span
                          className={`font-semibold tabular-nums truncate ${
                            preview.nextStatus === "expirado"
                              ? "text-rose-400"
                              : action === "decrease"
                                ? "text-amber-400"
                                : "text-sky-400"
                          }`}
                        >
                          {preview.nextStatus === "expirado"
                            ? "Expirado · bloqueio imediato"
                            : `Válido até ${formatDateCompactBR(preview.nextExpiresAt)}`}
                        </span>
                      </>
                    ) : (
                      <span className="gm-adm-muted text-[12px]">
                        Informe um valor válido entre {action === "set_days" ? "0" : "1"} e 3650 dias.
                      </span>
                    )}
                  </div>
                </div>

                {/* COLUNA DIREITA (5 cols): Motivo + Notificação + Botões ancorados */}
                <div className="md:col-span-5 flex flex-col justify-between gap-4 gm-crystal-col-divider md:pl-5">
                  <div className="space-y-4">
                    {/* Motivo */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="gm-adm-field-label !text-[12px] !font-semibold">Motivo</label>
                        <div className="flex items-center gap-1">
                          {REASON_PRESETS[action].map((preset) => (
                            <button
                              key={preset.short}
                              type="button"
                              onClick={() => {
                                setReason(preset.full);
                                setReasonEditedManually(false);
                              }}
                              className={`h-6 px-2 rounded-[7px] text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer gm-crystal-reason-chip ${
                                reason === preset.full ? "is-active" : ""
                              }`}
                            >
                              {preset.short}
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="text"
                        maxLength={400}
                        value={reason}
                        onChange={(e) => {
                          setReason(e.target.value);
                          setReasonEditedManually(true);
                        }}
                        placeholder="Motivo da alteração..."
                        className="gm-adm-modal-input gm-crystal-input !h-10 !rounded-[11px] !text-[13px]"
                      />
                    </div>

                    {/* Notificação + slot fixo para telefone WhatsApp (evita salto vertical) */}
                    <div className="space-y-2">
                      <span className="gm-adm-field-label !text-[12px] !font-semibold">Notificação</span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setSendSystemNotif((v) => !v)}
                          className={`gm-crystal-toggle h-10 px-3 rounded-[11px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                            sendSystemNotif ? "is-on" : ""
                          }`}
                        >
                          <Bell size={15} strokeWidth={2} className={sendSystemNotif ? "text-sky-400 shrink-0" : "opacity-65 shrink-0"} />
                          <span>No app</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSendWhatsAppNotif((v) => !v)}
                          className={`gm-crystal-toggle h-10 px-3 rounded-[11px] text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                            sendWhatsAppNotif ? "is-on-green" : ""
                          }`}
                        >
                          <WhatsAppIcon size={15} className={sendWhatsAppNotif ? "text-[#25D366] shrink-0" : "opacity-65 shrink-0"} />
                          <span>WhatsApp</span>
                        </button>
                      </div>

                      <div className="h-10 flex items-center">
                        {sendWhatsAppNotif ? (
                          <input
                            type="tel"
                            value={phoneInput}
                            onChange={(e) => setPhoneInput(formatPhoneBR(e.target.value))}
                            placeholder="Telefone WhatsApp (DDD + número)"
                            className="gm-adm-modal-input gm-crystal-input !h-10 !rounded-[11px] !text-[13px] tabular-nums"
                          />
                        ) : (
                          <p className="gm-adm-muted text-[12px] leading-snug">
                            {sendSystemNotif
                              ? "O usuário receberá um aviso automático no aplicativo."
                              : "Alteração silenciosa, sem aviso ao usuário."}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Barra de Ação / Confirmação na altura exata (40px — troca no lugar, sem saltar) */}
                  <div className="h-10 flex items-center">
                    {confirmStepOpen ? (
                      <div className="w-full grid grid-cols-5 gap-2">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setConfirmStepOpen(false)}
                          className="col-span-2 gm-adm-modal-btn-cancel gm-crystal-btn-cancel !h-10 !rounded-[11px] !text-[13px] !px-3"
                        >
                          Voltar
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void executeTrialUpdate()}
                          className="col-span-3 gm-adm-modal-btn-confirm gm-adm-modal-btn-confirm--rose !h-10 !rounded-[11px] !text-[13px] !px-3"
                        >
                          <AlertTriangle size={15} strokeWidth={2.2} className="shrink-0" />
                          <span className="truncate">
                            {submitting ? "Salvando..." : `Confirmar ${preview.nextDays}d`}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="w-full grid grid-cols-5 gap-2">
                        <button
                          type="button"
                          onClick={onClose}
                          className="col-span-2 gm-adm-modal-btn-cancel gm-crystal-btn-cancel !h-10 !rounded-[11px] !text-[13px] !px-3"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={submitting || loadingStatus || !preview.valid}
                          onClick={handlePrimaryClick}
                          className={`col-span-3 gm-adm-modal-btn-confirm !h-10 !rounded-[11px] !text-[13px] !px-3 ${
                            action === "zero" || preview.nextDays === 0
                              ? "gm-adm-modal-btn-confirm--rose"
                              : action === "decrease"
                                ? "gm-crystal-btn-amber"
                                : action === "increase"
                                  ? "gm-crystal-btn-sky"
                                  : "gm-adm-modal-btn-confirm--primary"
                          }`}
                        >
                          <Check size={15} strokeWidth={2.5} className="shrink-0" />
                          <span className="truncate">
                            {submitting
                              ? "Salvando..."
                              : action === "zero"
                                ? "Zerar teste"
                                : action === "decrease"
                                  ? `Diminuir -${Number.isFinite(parsedDays) ? parsedDays : 0}d`
                                  : action === "increase"
                                    ? `Aplicar +${Number.isFinite(parsedDays) ? parsedDays : 0}d`
                                    : `Definir ${Number.isFinite(parsedDays) ? parsedDays : 0}d`}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          ) : (
            /* ABA DE HISTÓRICO — MESMA ALTURA FIXA DO CORPO (ZERO SALTO) */
            <div className="flex-1 min-h-0 flex flex-col">
              {auditLogs.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center px-4">
                  <div className="gm-crystal-emblem--neutral w-12 h-12 rounded-[14px] flex items-center justify-center mb-3.5">
                    <History size={20} strokeWidth={2} className="gm-adm-muted opacity-80" />
                  </div>
                  <p className="gm-adm-title text-[15px] font-semibold tracking-[-0.01em]">
                    Sem alterações registradas
                  </p>
                  <p className="gm-adm-muted text-[13px] leading-relaxed mt-1.5 max-w-[340px]">
                    Os ajustes feitos no período de teste desta conta aparecerão aqui com data e responsável.
                  </p>
                </div>
              ) : (
                <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
                  {auditLogs.map((log) => {
                    const meta = getActionLabel(log.action);
                    const toneTextClass =
                      meta.tone === "emerald"
                        ? "text-emerald-400"
                        : meta.tone === "amber"
                          ? "text-amber-400"
                          : meta.tone === "rose"
                            ? "text-rose-400"
                            : "text-sky-400";

                    return (
                      <div
                        key={log.id}
                        className="gm-crystal-panel rounded-[12px] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[12.5px]"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <span className={`font-semibold whitespace-nowrap ${toneTextClass}`}>
                            {meta.label}
                          </span>
                          <span className="gm-adm-title font-semibold tabular-nums whitespace-nowrap">
                            {log.previous_days}d → {log.new_days}d
                          </span>
                          <span aria-hidden="true" className="gm-adm-muted opacity-50">
                            ·
                          </span>
                          <span className="gm-adm-muted truncate">{log.reason}</span>
                        </div>

                        <div className="flex items-center gap-3 gm-adm-muted text-[12px] tabular-nums shrink-0">
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldCheck size={13} strokeWidth={2} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                            <span className="truncate max-w-[180px]">{log.admin_email}</span>
                          </span>
                          <span className="whitespace-nowrap">
                            {formatDateCompactBR(log.server_time || log.created_at)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
