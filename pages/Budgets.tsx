
import React, { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Page } from "../components/ui/Page";
import { Card } from "../components/ui/Card";
import { Grid } from "../components/ui/Grid";
import { cn } from "../lib/utils";
import { supabase } from "../lib/supabase";
import { fetchSettingsSupabase, readSettingsLocal } from "../lib/settings";
import { readBudgetsLocal, writeBudgetsLocal } from "../lib/budgetsCache";
import { softDelete as softDeleteApi, restore as restoreApi } from "../lib/trash";
import { useAuth } from "../store/AuthContext";
import { scheduleApprovedBudgetReminders, removeAlarmsForBudget, getBudgetRemindersEnabled, getBudgetReminderTimes, syncAlarmsWithBudgets } from "../lib/alarmSystem";
import { broadcastAppNotification } from "../lib/syncHub";
import { buildWhatsappMessage, openWhatsapp } from "../services/whatsApp";
import { useLocation, useNavigate } from "react-router-dom";
import NewBudgetModal from "./budgets/NewBudgetModal";
import ReminderConfigModal from "../components/budgets/ReminderConfigModal";
import ExpandedBudgetRow from "../components/budgets/ExpandedBudgetRow";
import BudgetDeliveryModal from "../components/budgets/BudgetDeliveryModal";
import { SignalBottomGradient } from "../components/ui/SignalBottomGradient";
import { ForgeSpecCard } from "../components/ui/ForgeSpecCard";
import { AnimatedNumber } from "../components/ui/AnimatedNumber";
import { usePlanAccess } from "../hooks/usePlanAccess";
import PlanLockedNotice from "../components/plans/PlanLockedNotice";
import { PlanId } from "../lib/subscriptionPlans";
import { pushToast } from "../store/toast";
import { BannerSlotIcon, TopBannerBackground } from "../components/banners/GlobalBannerOverlay";
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Share2,
  FileDown,
  Calendar,
  Clock,
  RotateCcw,
  ShieldAlert,
  Bell,
  Copy,
  Mail,
  X,
  ChevronDown,
  ChevronUp,
  Zap,
  FileText,
  LayoutGrid,
  List,
  CheckCircle2,
  Lock,
  CloudDownload,
  CloudUpload,
  Send,
} from "lucide-react";
import { WhatsAppIcon } from "../components/ui/WhatsAppIcon";
import {
  buildDeliveryShareMessage,
  buildTelegramShareUrl,
  copyDeliveryBannerImageToClipboard,
  DEFAULT_DELIVERY_HEADLINE,
  getPublicDeliveryUrl,
  isMobileDevice,
  normalizeExternalDownloadUrl,
  readBudgetDeliveryLocal,
  resolvePublicDeliveryUrl,
  shareDeliveryWithCardFile,
} from "../lib/budgetDelivery";
import { SectionDivider } from "../components/ui/SectionDivider";
import { BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell, LabelList } from "recharts";
import SafeResponsive from "../components/ui/SafeResponsive";

// ✅ Componente para Scroll por Arrastre (Mouse/Touch) sem barra visível
const DraggableScroll = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => {
  const ref = React.useRef<HTMLDivElement>(null);
  const [isDown, setIsDown] = useState(false);
  const [startX, setStartX] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);

  const onMouseDown = (e: React.MouseEvent) => {
    if (!ref.current) return;
    setIsDown(true);
    setStartX(e.pageX - ref.current.offsetLeft);
    setScrollLeft(ref.current.scrollLeft);
  };

  const onMouseLeave = () => setIsDown(false);
  const onMouseUp = () => setIsDown(false);

  const onMouseMove = (e: React.MouseEvent) => {
    if (!isDown || !ref.current) return;
    e.preventDefault();
    const x = e.pageX - ref.current.offsetLeft;
    const walk = (x - startX) * 2; // velocidade do scroll
    ref.current.scrollLeft = scrollLeft - walk;
  };

  return (
    <div
      ref={ref}
      onMouseDown={onMouseDown}
      onMouseLeave={onMouseLeave}
      onMouseUp={onMouseUp}
      onMouseMove={onMouseMove}
      className={`flex gap-2 overflow-x-auto no-scrollbar pb-1 snap-x scroll-smooth items-center rounded-xl p-1 cursor-grab active:cursor-grabbing ${className}`}
      style={{ WebkitOverflowScrolling: "touch" }}
    >
      {children}
    </div>
  );
};

const CURRENCY = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const ORANGE = "rgba(255,122,0,1)"; // ✅ sem azul

type BudgetRow = {
  id: string;
  tenant_id: string;
  client_name: string;
  title?: string | null;
  status?: string | null;
  total_amount: number;
  created_at?: string;
  due_days?: number | null;
  delivery_days?: number | null;
  validity_days?: number | null;
  deleted_at?: string | null;
  budget_type?: string | null;
  type?: string | null;
  delivery_link?: string | null;
  delivery_card_url?: string | null;
  delivery_message?: string | null;
};

// ✅ Status oficiais
const STATUS_OPTIONS = [
  { value: "AGUARDANDO", label: "AGUARDANDO", shortLabel: "AGUARD." },
  { value: "APROVADO", label: "APROVADO", shortLabel: "APROV." },
  { value: "CONCLUIDO", label: "CONCLUÍDOS", shortLabel: "CONCL." },
  { value: "CANCELADO", label: "CANCELADOS", shortLabel: "CANC." },
];

type TabKey = "AGUARDANDO" | "APROVADO" | "CONCLUIDOS" | "CANCELADOS" | "LIXEIRA";

const BUDGET_TABS: Array<{ key: TabKey; label: string; dotColor: string }> = [
  { key: "AGUARDANDO", label: "AGUARDANDO", dotColor: "bg-slate-400" },
  { key: "APROVADO", label: "APROVADO", dotColor: "bg-amber-500" },
  { key: "CONCLUIDOS", label: "CONCLUÍDOS", dotColor: "bg-[var(--gm-primary,#FE540B)]" },
  { key: "CANCELADOS", label: "CANCELADOS", dotColor: "bg-rose-500" },
  { key: "LIXEIRA", label: "LIXEIRA", dotColor: "bg-zinc-400" },
];

const ELASTIC_SPRING = {
  type: "spring" as const,
  stiffness: 340,
  damping: 24,
  mass: 0.8,
};

function normalizeStatus(s?: string | null) {
  const v = (s || "AGUARDANDO").toString().toUpperCase().trim();
  if (v.includes("CONCL")) return "CONCLUIDO";
  if (v.includes("APRO")) return "APROVADO";
  if (v.includes("CANC")) return "CANCELADO";
  if (v.includes("AGUAR")) return "AGUARDANDO";
  return v;
}

// ✅ cores semânticas de cápsula por status (adaptáveis ao Modo Claro e Escuro)
function pillClass(status: string) {
  switch (status) {
    case "AGUARDANDO":
      return "gm-status-capsule--active-aguardando";
    case "APROVADO":
    case "PRODUCAO":
      return "gm-status-capsule--active-aprovado";
    case "CONCLUIDO":
      return "gm-status-capsule--active-concluido";
    case "CANCELADO":
      return "gm-status-capsule--active-cancelado";
    default:
      return "gm-status-capsule--inactive";
  }
}

function useIsMobile(breakpoint = 768) {
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < breakpoint);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < breakpoint);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [breakpoint]);
  return isMobile;
}

const MONTHS = [
  { key: 0, label: "JAN", full: "Janeiro" },
  { key: 1, label: "FEV", full: "Fevereiro" },
  { key: 2, label: "MAR", full: "Março" },
  { key: 3, label: "ABR", full: "Abril" },
  { key: 4, label: "MAI", full: "Maio" },
  { key: 5, label: "JUN", full: "Junho" },
  { key: 6, label: "JUL", full: "Julho" },
  { key: 7, label: "AGO", full: "Agosto" },
  { key: 8, label: "SET", full: "Setembro" },
  { key: 9, label: "OUT", full: "Outubro" },
  { key: 10, label: "NOV", full: "Novembro" },
  { key: 11, label: "DEZ", full: "Dezembro" },
];

function VirtualizedBudgetList({
  items,
  highlightedId,
  expandedRows,
  toggleRow,
  tab,
  updateStatusInstant,
  setEditId,
  setDuplicateId,
  handleShare,
  sharing,
  softDelete,
  restore,
  confirmHardDelete,
  setReminderConfigOpen,
  stopSignal,
  handlePdf,
}: {
  items: BudgetRow[];
  highlightedId: string | null;
  expandedRows: Set<string>;
  toggleRow: (id: string) => void;
  tab: TabKey;
  updateStatusInstant: (id: string, status: string) => void;
  setEditId: (id: string) => void;
  setDuplicateId?: (id: string) => void;
  handleShare: (r: BudgetRow) => void;
  sharing: string | null;
  softDelete: (id: string) => void;
  restore: (id: string) => void;
  confirmHardDelete: (id: string) => void;
  setReminderConfigOpen?: (open: boolean) => void;
  stopSignal?: (id: string) => void;
  handlePdf?: (id: string, tenant_id: string) => void;
}) {
  const listBtnClass = (tone: "neutral" | "green" | "red" | "orange" = "orange") => {
    const base = "gm-budget-action-btn gm-grid-action-btn w-8 h-8 !p-0 flex items-center justify-center shrink-0 rounded-[10px] transition-all duration-150 cursor-pointer border shadow-none";
    if (tone === "green") return `${base} text-[var(--gm-primary,#FE540B)]`;
    if (tone === "red") return `${base} gm-budget-action-btn--red text-rose-500`;
    return `${base} text-[var(--gm-primary,#FE540B)]`;
  };

  if (!items || items.length === 0) {
    return (
      <div className="w-full rounded-lg border border-[#26262A] p-10 sm:p-14 md:p-16 min-h-[220px] sm:min-h-[260px] flex flex-col items-center justify-center text-center gap-4 bg-[#131315] shadow-none select-none">
        <p className="text-sm sm:text-base text-slate-200 font-semibold leading-relaxed">
          Nenhum orçamento para exibir nesta lista.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 w-full pb-10">
      {/* CABEÇALHO DO MODO LISTA NO DESKTOP (GRID FLUIDO — SEM ROLAGEM HORIZONTAL EM NOTEBOOKS) */}
      <div className="hidden lg:grid lg:grid-cols-[minmax(210px,1.25fr)_minmax(272px,auto)_minmax(115px,0.55fr)_minmax(144px,auto)] xl:grid-cols-[minmax(260px,1.35fr)_minmax(316px,auto)_minmax(132px,0.6fr)_minmax(164px,auto)] items-center gap-3 xl:gap-4 w-full px-4 py-2.5 text-[11px] font-black uppercase tracking-[0.07em] select-none bg-[#131315] border border-[#26262A] rounded-lg">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-7 text-center text-slate-400 shrink-0">EXP.</span>
          <span className="w-[78px] text-left text-[var(--gm-primary)] font-black shrink-0">EMISSÃO</span>
          <span className="text-left text-[var(--gm-primary)] font-black truncate">CLIENTE</span>
        </div>
        <div className="text-left">
          <span className="text-[var(--gm-primary)] font-black">STATUS DO ORÇAMENTO</span>
        </div>
        <div className="text-right">
          <span className="text-[var(--gm-primary)] font-black">VALOR TOTAL</span>
        </div>
        <div className="text-right pr-1">
          <span className="text-[var(--gm-primary)] font-black">AÇÕES</span>
        </div>
      </div>

      {items.map((r) => {
        if (!r || !r.id) return null;
        const created = r.created_at ? new Date(r.created_at) : null;
        const isValidDate = created && !isNaN(created.getTime());
        const formattedDate = isValidDate ? created.toLocaleDateString("pt-BR") : "-";

        const isHighlighted = r.id === highlightedId;
        const isExpanded = Boolean(expandedRows && typeof expandedRows.has === "function" && expandedRows.has(r.id));

        const clientDisplayName = typeof r.client_name === "string" && r.client_name.trim()
          ? r.client_name.trim()
          : (r.client_name && typeof r.client_name === "object" ? ((r.client_name as any).name || "CLIENTE") : String(r.client_name || "CLIENTE"));

        const budgetTitle = r.title || "Orçamento";
        const totalFormatted = CURRENCY.format(Number(r.total_amount || 0));

        const currentStatus = normalizeStatus(r.status);
        const isConcluido = currentStatus === "CONCLUIDO";

        const renderActionButtons = (mobileMode = false) => {
          const btnExtra = mobileMode ? "!w-full !h-10 !min-h-[40px] gap-1.5 text-[11.5px] font-bold" : "";
          if (tab === "LIXEIRA") {
            return (
              <>
                <button
                  className={`${listBtnClass("green")} ${btnExtra}`}
                  title="Restaurar Orçamento"
                  aria-label={`Restaurar orçamento de ${clientDisplayName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    restore(r.id);
                  }}
                  type="button"
                >
                  <RotateCcw size={15} />
                  {mobileMode && <span>Restaurar</span>}
                </button>

                <button
                  className={`${listBtnClass("red")} ${btnExtra}`}
                  title="Excluir Definitivamente"
                  aria-label={`Excluir definitivamente orçamento de ${clientDisplayName}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    confirmHardDelete(r.id);
                  }}
                  type="button"
                >
                  <Trash2 size={15} />
                  {mobileMode && <span>Excluir</span>}
                </button>
              </>
            );
          }

          if (isConcluido || tab === "CONCLUIDOS") {
            return (
              <>
                {setDuplicateId && (
                  <button
                    className={`${listBtnClass("orange")} ${btnExtra}`}
                    title="Usar como modelo para novo orçamento"
                    aria-label="Usar como modelo"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDuplicateId(r.id);
                    }}
                    type="button"
                  >
                    <Copy size={15} />
                  </button>
                )}

                {handlePdf && (
                  <button
                    className={`${listBtnClass("orange")} ${btnExtra}`}
                    title="Baixar PDF"
                    aria-label="Baixar PDF"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePdf(r.id, r.tenant_id);
                    }}
                    type="button"
                  >
                    <FileDown size={15} />
                  </button>
                )}

                <button
                  className={`${listBtnClass("green")} ${btnExtra}`}
                  title="Enviar via WhatsApp / Compartilhar"
                  aria-label="Enviar via WhatsApp"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleShare(r);
                  }}
                  type="button"
                  disabled={sharing === r.id}
                >
                  {sharing === r.id ? (
                    <div className="w-3.5 h-3.5 border-2 border-[var(--gm-primary,#FE540B)] border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <WhatsAppIcon size={15} />
                  )}
                </button>

                <button
                  className={`${listBtnClass("red")} ${btnExtra}`}
                  title="Mover para Lixeira"
                  aria-label="Mover para Lixeira"
                  onClick={(e) => {
                    e.stopPropagation();
                    softDelete(r.id);
                  }}
                  type="button"
                >
                  <Trash2 size={15} />
                </button>
              </>
            );
          }

          return (
            <>
              <button
                className={`${listBtnClass("orange")} ${btnExtra}`}
                title="Editar Orçamento"
                aria-label={`Editar orçamento de ${clientDisplayName}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setEditId(r.id);
                }}
                type="button"
              >
                <Pencil size={15} />
              </button>

              <button
                className={`${listBtnClass("orange")} ${btnExtra}`}
                title="Enviar via WhatsApp / Compartilhar"
                aria-label="Enviar via WhatsApp"
                onClick={(e) => {
                  e.stopPropagation();
                  handleShare(r);
                }}
                type="button"
                disabled={sharing === r.id}
              >
                {sharing === r.id ? (
                  <div className="w-3.5 h-3.5 border-2 border-[var(--gm-primary,#FE540B)] border-t-transparent rounded-full animate-spin" />
                ) : (
                  <WhatsAppIcon size={15} />
                )}
              </button>

              {handlePdf && (
                <button
                  className={`${listBtnClass("orange")} ${btnExtra}`}
                  title="Baixar PDF"
                  aria-label="Baixar PDF"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePdf(r.id, r.tenant_id);
                  }}
                  type="button"
                >
                  <FileDown size={15} />
                </button>
              )}

              {setReminderConfigOpen && (
                <button
                  className={`${listBtnClass("orange")} ${btnExtra}`}
                  title="Lembretes / Programar"
                  aria-label="Programar lembretes"
                  onClick={(e) => {
                    e.stopPropagation();
                    setReminderConfigOpen(true);
                  }}
                  type="button"
                >
                  <Bell size={15} />
                </button>
              )}

              <button
                className={`${listBtnClass("red")} ${btnExtra}`}
                title="Mover para Lixeira"
                aria-label="Mover para Lixeira"
                onClick={(e) => {
                  e.stopPropagation();
                  softDelete(r.id);
                }}
                type="button"
              >
                <Trash2 size={15} />
              </button>
            </>
          );
        };

        return (
          <div
            key={r.id}
            id={`budget-row-${r.id}`}
            onMouseEnter={() => stopSignal?.(r.id)}
            onTouchStart={() => stopSignal?.(r.id)}
            onClick={() => stopSignal?.(r.id)}
            className={`gm-budget-row bg-[#131315] rounded-xl lg:rounded-lg px-3.5 sm:px-4 py-3 lg:py-2.5 transition-all duration-200 relative border border-[#26262A] hover:border-[#3F3F46] hover:bg-[#1B1B1E] !min-h-0 min-h-0 h-auto !h-auto ${
              isHighlighted ? "gm-signal-bottom-container" : ""
            }`}
          >
            <SignalBottomGradient
              active={isHighlighted}
              onDismiss={() => stopSignal?.(r.id)}
            />

            {/* LAYOUT MOBILE & TABLET (< lg): CARD EMPILHADO LIMPO SEM ROLAGEM HORIZONTAL */}
            <div className="lg:hidden flex flex-col gap-3 w-full min-w-0">
              <div className="flex items-start justify-between gap-2.5 min-w-0">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleRow(r.id);
                    }}
                    className={`w-9 h-9 !w-9 !h-9 !p-0 p-0 rounded-[10px] flex items-center justify-center transition-all duration-200 border cursor-pointer shrink-0 mt-0.5 ${
                      isExpanded
                        ? "bg-[var(--gm-primary)] text-white border-[var(--gm-primary)]"
                        : "bg-[#1B1B1E] text-[var(--gm-primary)] border-[#26262A]"
                    } active:scale-95`}
                    title={isExpanded ? "Recolher detalhes" : "Expandir detalhes"}
                    aria-expanded={isExpanded}
                  >
                    <ChevronDown
                      size={16}
                      className={`transition-transform duration-200 stroke-[2.5] ${isExpanded ? "rotate-180" : ""}`}
                    />
                  </button>

                  <div
                    onClick={() => toggleRow(r.id)}
                    className="min-w-0 flex-1 cursor-pointer select-none"
                  >
                    <div className="text-[14.5px] font-extrabold text-white uppercase tracking-tight truncate leading-snug">
                      {clientDisplayName}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-white/55 font-mono tabular-nums">
                      <span>{formattedDate}</span>
                      {budgetTitle && budgetTitle !== "Orçamento" && (
                        <>
                          <span className="text-white/25">•</span>
                          <span className="truncate font-sans font-medium">{budgetTitle}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div
                  onClick={() => toggleRow(r.id)}
                  className="text-right shrink-0 cursor-pointer select-none pl-1"
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-white/45">Total</div>
                  <div className="text-[15.5px] font-black tabular-nums text-white leading-tight whitespace-nowrap">
                    {totalFormatted}
                  </div>
                </div>
              </div>

              {/* CÁPSULAS DE STATUS COM QUEBRA SUAVE E ALVO DE TOQUE CONFORTÁVEL */}
              <div className="flex flex-wrap items-center gap-1.5">
                {STATUS_OPTIONS.map((opt) => {
                  const isActive = currentStatus === opt.value;
                  const activeCls = pillClass(opt.value);
                  const inactiveCls = "gm-status-capsule--inactive";
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateStatusInstant(r.id, opt.value);
                      }}
                      className={`gm-status-capsule h-8 px-3 rounded-full text-[11.5px] font-extrabold tracking-tight transition-all flex items-center justify-center border cursor-pointer shrink-0 text-center whitespace-nowrap ${
                        isActive ? activeCls : inactiveCls
                      }`}
                      title={`Alterar status para ${opt.label}`}
                    >
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* BARRA DE AÇÕES MOBILE COM ALVOS >= 40PX */}
              <div
                className={`grid gap-2 pt-2.5 border-t border-white/[0.07] ${
                  tab === "LIXEIRA"
                    ? "grid-cols-2"
                    : isConcluido || tab === "CONCLUIDOS"
                    ? "grid-cols-4"
                    : "grid-cols-5"
                }`}
              >
                {renderActionButtons(true)}
              </div>
            </div>

            {/* LAYOUT DESKTOP (lg+): GRID FLUIDO ALINHADO AO CABEÇALHO — ZERO OVERFLOW HORIZONTAL */}
            <div className="hidden lg:grid lg:grid-cols-[minmax(210px,1.25fr)_minmax(272px,auto)_minmax(115px,0.55fr)_minmax(144px,auto)] xl:grid-cols-[minmax(260px,1.35fr)_minmax(316px,auto)_minmax(132px,0.6fr)_minmax(164px,auto)] items-center gap-3 xl:gap-4 w-full min-h-0 py-0.5">
              {/* COLUNA 1: EXPANSÃO + EMISSÃO + CLIENTE */}
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleRow(r.id);
                  }}
                  className={`w-7 h-7 !w-7 !h-7 !p-0 p-0 rounded-[6px] flex items-center justify-center transition-all duration-200 border cursor-pointer shrink-0 ${
                    isExpanded
                      ? "bg-[var(--gm-primary)] text-white border-[var(--gm-primary)] scale-105"
                      : "bg-[#1B1B1E] text-[var(--gm-primary)] border-[#26262A] hover:border-[var(--gm-primary)] hover:bg-[var(--gm-primary)]/15 hover:text-white"
                  } active:scale-95`}
                  title={isExpanded ? "Recolher informações do orçamento" : `Expandir detalhes: ${clientDisplayName} • ${budgetTitle}`}
                  aria-expanded={isExpanded}
                >
                  <ChevronDown
                    size={15}
                    className={`transition-transform duration-300 stroke-[2.5] ${isExpanded ? "rotate-180" : ""}`}
                  />
                </button>

                <span
                  onClick={() => toggleRow(r.id)}
                  className="w-[78px] shrink-0 text-[12px] font-mono tabular-nums font-semibold text-white/80 cursor-pointer select-none whitespace-nowrap"
                  title={`Data de Emissão: ${formattedDate}`}
                >
                  {formattedDate}
                </span>

                <div
                  onClick={() => toggleRow(r.id)}
                  className="min-w-0 flex-1 cursor-pointer select-none"
                  title={`Cliente: ${clientDisplayName}${budgetTitle ? ` — ${budgetTitle}` : ""}`}
                >
                  <span className="block text-[12.5px] xl:text-[13px] font-extrabold text-white uppercase tracking-tight truncate">
                    {clientDisplayName}
                  </span>
                </div>
              </div>

              {/* COLUNA 2: CÁPSULAS DE STATUS */}
              <div className="flex items-center justify-start gap-1 xl:gap-1.5 flex-nowrap">
                {STATUS_OPTIONS.map((opt) => {
                  const isActive = currentStatus === opt.value;
                  const activeCls = pillClass(opt.value);
                  const inactiveCls = "gm-status-capsule--inactive";
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateStatusInstant(r.id, opt.value);
                      }}
                      className={`gm-status-capsule h-7 px-2.5 xl:px-3 rounded-full text-[10.5px] xl:text-[11px] font-extrabold tracking-tight transition-all flex items-center justify-center border cursor-pointer shrink-0 text-center whitespace-nowrap ${
                        isActive ? activeCls : inactiveCls
                      }`}
                      title={`Alterar status para ${opt.label}`}
                    >
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* COLUNA 3: VALOR TOTAL */}
              <div
                onClick={() => toggleRow(r.id)}
                className="flex items-center justify-end whitespace-nowrap cursor-pointer select-none"
                title="Valor Total"
              >
                <span className="text-[13.5px] xl:text-[15px] font-black tabular-nums text-white leading-none">
                  {totalFormatted}
                </span>
              </div>

              {/* COLUNA 4: BOTÕES DE AÇÃO */}
              <div className="flex items-center gap-1 xl:gap-1.5 flex-nowrap justify-end shrink-0">
                {renderActionButtons(false)}
              </div>
            </div>

            {/* PAINEL DE EXPANSÃO DETALHADO */}
            {isExpanded && (
              <div className="mt-3 pt-3 border-t border-white/10 animate-in fade-in duration-200">
                <ExpandedBudgetRow
                  budgetId={r.id}
                  initialRow={r}
                  tab={tab}
                  onEdit={() => setEditId(r.id)}
                  onShare={() => handleShare(r)}
                  onPdf={handlePdf ? () => handlePdf(r.id, r.tenant_id) : undefined}
                  onDuplicate={setDuplicateId ? () => setDuplicateId(r.id) : undefined}
                  onReminder={setReminderConfigOpen ? () => setReminderConfigOpen(true) : undefined}
                  onDelete={() => softDelete(r.id)}
                  onRestore={() => restore(r.id)}
                  onConfirmHardDelete={() => confirmHardDelete(r.id)}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function VirtualizedBudgetGrid({
  items,
  highlightedId,
  tab,
  updateStatusInstant,
  setEditId,
  setDuplicateId,
  handleShare,
  sharing,
  handlePdf,
  setReminderConfigOpen,
  softDelete,
  restore,
  confirmHardDelete,
  isMobile,
  stopSignal,
  onSendFiles,
}: {
  items: BudgetRow[];
  highlightedId: string | null;
  tab: TabKey;
  updateStatusInstant: (id: string, status: string) => void;
  setEditId: (id: string) => void;
  setDuplicateId?: (id: string) => void;
  handleShare: (r: BudgetRow) => void;
  sharing: string | null;
  handlePdf: (id: string, tenant_id: string) => void;
  setReminderConfigOpen: (open: boolean) => void;
  softDelete: (id: string) => void;
  restore: (id: string) => void;
  confirmHardDelete: (id: string) => void;
  isMobile: boolean;
  stopSignal?: (id: string) => void;
  onSendFiles: (r: BudgetRow) => void;
}) {
  return (
    <div className="gm-budget-grid-stack md:grid md:grid-cols-2 md:gap-4 pb-8 sm:pb-4">
      {items.map((r, idx) => {
        const created = r.created_at ? new Date(r.created_at) : null;
        const currentStatus = normalizeStatus(r.status);

        const sortedOptions = [
          ...STATUS_OPTIONS.filter((o) => o.value === currentStatus),
          ...STATUS_OPTIONS.filter((o) => o.value !== currentStatus),
        ];

        const isHighlighted = r.id === highlightedId;

        const folderHeaderClass =
          currentStatus === "CONCLUIDO"
            ? "gm-budget-folder-head gm-budget-folder-head--concluido"
            : currentStatus === "APROVADO" || currentStatus === "PRODUCAO"
            ? "gm-budget-folder-head gm-budget-folder-head--aprovado"
            : currentStatus === "CANCELADO"
            ? "gm-budget-folder-head gm-budget-folder-head--cancelado"
            : "gm-budget-folder-head gm-budget-folder-head--aguardando";

        const folderDotClass =
          currentStatus === "CONCLUIDO"
            ? "gm-budget-dot gm-budget-dot--concluido"
            : currentStatus === "APROVADO" || currentStatus === "PRODUCAO"
            ? "gm-budget-dot gm-budget-dot--aprovado"
            : currentStatus === "CANCELADO"
            ? "gm-budget-dot gm-budget-dot--cancelado"
            : "gm-budget-dot gm-budget-dot--aguardando";

        const folderBorderClass =
          currentStatus === "CONCLUIDO"
            ? "gm-budget-card--concluido"
            : currentStatus === "APROVADO" || currentStatus === "PRODUCAO"
            ? "gm-budget-card--aprovado"
            : currentStatus === "CANCELADO"
            ? "gm-budget-card--cancelado"
            : "gm-budget-card--aguardando";

        const stackStyle = {
          "--budget-stack-top": `calc(70px + env(safe-area-inset-top, 0px) + ${Math.min(idx, 3) * 42}px)`,
          "--budget-stack-z": 10 + idx,
        } as React.CSSProperties;

        return (
          <div
            key={r.id}
            id={`budget-card-${r.id}`}
            style={stackStyle}
            onMouseEnter={() => stopSignal?.(r.id)}
            onTouchStart={() => stopSignal?.(r.id)}
            onClick={() => stopSignal?.(r.id)}
            className={`gm-card gm-budget-card gm-budget-grid-card border rounded-[20px] flex flex-col justify-between !p-0 overflow-hidden transition-all duration-300 relative ${folderBorderClass} ${
              isHighlighted ? "gm-signal-bottom-container" : ""
            }`}
          >
            <SignalBottomGradient
              active={isHighlighted}
              onDismiss={() => stopSignal?.(r.id)}
            />

            {/* ABA SUPERIOR DE PASTA (SEMPRE VISÍVEL AO EMPILHAR NO MODO GRADE MOBILE) */}
            <div className={`min-h-[44px] px-3.5 sm:px-4 py-2.5 border-b flex items-center justify-between gap-2 ${folderHeaderClass}`}>
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${folderDotClass}`} />
                <span className="gm-budget-client-name font-extrabold truncate text-xs sm:text-sm tracking-tight uppercase">
                  {(r.client_name || "CLIENTE").toUpperCase()}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                <span className="gm-budget-price font-black text-xs sm:text-sm leading-none">
                  {CURRENCY.format(Number(r.total_amount || 0))}
                </span>
              </div>
            </div>

            <div className="p-3.5 sm:p-4 flex flex-col justify-between flex-1 relative z-10">
              {/* SUBHEADER estruturado e equilibrado */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="gm-budget-title text-xs sm:text-sm truncate font-bold">
                    {r.title || "Orçamento"}
                  </div>

                  <div className="flex items-center gap-1.5 sm:gap-2 mt-2 flex-wrap">
                    <div className="gm-budget-meta-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[9px] text-[11px] sm:text-xs font-semibold tabular-nums">
                      <Calendar size={12} className="text-[var(--gm-primary)] shrink-0" />
                      <span>{created ? created.toLocaleDateString("pt-BR") : "-"}</span>
                    </div>
                    <div className="gm-budget-meta-chip inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[9px] text-[11px] sm:text-xs font-semibold tabular-nums">
                      <Clock size={12} className="text-[var(--gm-primary)] shrink-0" />
                      <span>{r.delivery_days ?? 5} dias úteis</span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0 pl-1">
                  <div className="gm-budget-index text-[10.5px] font-bold uppercase tracking-wider tabular-nums">
                    #{String(idx + 1).padStart(2, "0")} · Total
                  </div>
                </div>
              </div>

              {/* FOOTER: cápsulas + botões uniformes (mesma altura, curvatura e espaçamento) */}
              <div className="gm-budget-footer mt-3.5 pt-3 border-t flex flex-col gap-2">
                {/* Botões de status uniformes */}
                <div className="grid grid-cols-4 gap-2 w-full">
                  {sortedOptions.map((opt) => {
                    const isActive = currentStatus === opt.value;
                    const activeCls = pillClass(opt.value);
                    const inactiveCls = "gm-status-capsule--inactive";

                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          updateStatusInstant(r.id, opt.value);
                        }}
                        className={`gm-status-capsule w-full h-[38px] min-h-[38px] px-2 rounded-[12px] text-[10px] sm:text-[10.5px] font-extrabold tracking-tight transition-all flex items-center justify-center border cursor-pointer whitespace-nowrap ${
                          isActive ? activeCls : inactiveCls
                        }`}
                        title={opt.label}
                      >
                        <span className="sm:hidden">{opt.shortLabel}</span>
                        <span className="hidden sm:inline">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                {/* BOTÕES DE AÇÃO */}
                {(tab as any) !== "LIXEIRA" ? (() => {
                  const rawType = String(r.budget_type || r.type || "").toLowerCase();
                  const isPrintBudget =
                    rawType.includes("print") ||
                    rawType.includes("graf") ||
                    rawType.includes("impres");
                  const localDel = !isPrintBudget ? readBudgetDeliveryLocal(r.id) : null;
                  const hasDeliveryLink = Boolean(
                    (r.delivery_link && String(r.delivery_link).trim()) ||
                      (localDel?.deliveryLink && localDel.deliveryLink.trim())
                  );

                  if (isPrintBudget) {
                    return (
                      <div className="grid grid-cols-6 gap-2 w-full">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDuplicateId?.(r.id);
                          }}
                          className="gm-grid-action-btn btn-modelo active:scale-95"
                          title="Modelo"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Copy size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Mod</span>
                            <span className="hidden sm:inline">Modelo</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditId(r.id);
                          }}
                          className="gm-grid-action-btn btn-editar active:scale-95"
                          title="Editar"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Pencil size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Edit</span>
                            <span className="hidden sm:inline">Editar</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleShare(r);
                          }}
                          disabled={sharing === r.id}
                          className="gm-grid-action-btn btn-whatsapp active:scale-95 disabled:opacity-50"
                          title="WhatsApp"
                        >
                          <span className="gm-grid-icon-wrap">
                            {sharing === r.id ? (
                              <div className="w-4 h-4 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <WhatsAppIcon size={16} className="shrink-0" />
                            )}
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Zap</span>
                            <span className="hidden sm:inline">WhatsApp</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePdf(r.id, r.tenant_id);
                          }}
                          className="gm-grid-action-btn btn-baixar active:scale-95"
                          title="Baixar PDF"
                        >
                          <span className="gm-grid-icon-wrap">
                            <FileDown size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">PDF</span>
                            <span className="hidden sm:inline">Baixar</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReminderConfigOpen(true);
                          }}
                          className="gm-grid-action-btn btn-programar active:scale-95"
                          title="Programar"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Bell size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Prog</span>
                            <span className="hidden sm:inline">Programar</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            softDelete(r.id);
                          }}
                          className="gm-grid-action-btn btn-lixeira active:scale-95"
                          title="Lixeira"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Trash2 size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Lixo</span>
                            <span className="hidden sm:inline">Lixeira</span>
                          </span>
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div className="flex flex-col gap-2 w-full">
                      {/* 5 botões pequenos superiores */}
                      <div className="grid grid-cols-5 gap-2 w-full">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDuplicateId?.(r.id);
                          }}
                          className="gm-grid-action-btn btn-modelo active:scale-95"
                          title="Modelo"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Copy size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Mod</span>
                            <span className="hidden sm:inline">Modelo</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditId(r.id);
                          }}
                          className="gm-grid-action-btn btn-editar active:scale-95"
                          title="Editar"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Pencil size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Edit</span>
                            <span className="hidden sm:inline">Editar</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleShare(r);
                          }}
                          disabled={sharing === r.id}
                          className="gm-grid-action-btn btn-whatsapp active:scale-95 disabled:opacity-50"
                          title="WhatsApp"
                        >
                          <span className="gm-grid-icon-wrap">
                            {sharing === r.id ? (
                              <div className="w-4 h-4 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <WhatsAppIcon size={16} className="shrink-0" />
                            )}
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Zap</span>
                            <span className="hidden sm:inline">WhatsApp</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePdf(r.id, r.tenant_id);
                          }}
                          className="gm-grid-action-btn btn-baixar active:scale-95"
                          title="Baixar PDF"
                        >
                          <span className="gm-grid-icon-wrap">
                            <FileDown size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">PDF</span>
                            <span className="hidden sm:inline">Baixar</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setReminderConfigOpen(true);
                          }}
                          className="gm-grid-action-btn btn-programar active:scale-95"
                          title="Programar"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Bell size={16} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Prog</span>
                            <span className="hidden sm:inline">Programar</span>
                          </span>
                        </button>
                      </div>

                      {/* Linha inferior grande: Enviar Arquivos (esquerda) + Lixeira (direita) */}
                      <div className="grid grid-cols-5 gap-2 w-full">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSendFiles(r);
                          }}
                          className={`gm-grid-send-files-btn col-span-4 active:scale-[0.98] ${
                            hasDeliveryLink ? "is-ready" : ""
                          }`}
                          title="Enviar arquivos com card 1080×1080 e link do Google Drive"
                        >
                          <CloudUpload size={17} className="gm-send-files-ico shrink-0" />
                          <span className="gm-send-files-text truncate">Enviar Arquivos</span>
                          {hasDeliveryLink && (
                            <span
                              className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 shadow-[0_0_8px_rgba(52,211,153,0.85)]"
                              title="Link de entrega configurado"
                            />
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            softDelete(r.id);
                          }}
                          className="gm-grid-action-btn btn-lixeira gm-grid-trash-large-btn col-span-1 active:scale-95"
                          title="Lixeira"
                        >
                          <span className="gm-grid-icon-wrap">
                            <Trash2 size={17} className="shrink-0" />
                          </span>
                          <span className="gm-grid-label-wrap">
                            <span className="sm:hidden">Lixo</span>
                            <span className="hidden sm:inline">Lixeira</span>
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })() : (
                  <div className="grid grid-cols-2 gap-2 w-full">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        restore(r.id);
                      }}
                      className="h-[38px] min-h-[38px] rounded-[12px] text-[12.5px] font-bold tracking-tight flex items-center justify-center gap-2 bg-[var(--gm-primary,#FE540B)]/12 hover:bg-[var(--gm-primary,#FE540B)]/20 text-[var(--gm-primary,#FE540B)] border border-[var(--gm-primary,#FE540B)]/35 transition-all cursor-pointer active:scale-95 whitespace-nowrap"
                      title="Restaurar orçamento"
                    >
                      <RotateCcw size={16} />
                      <span>Restaurar</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        confirmHardDelete(r.id);
                      }}
                      className="h-[38px] min-h-[38px] rounded-[12px] text-[12.5px] font-bold tracking-tight flex items-center justify-center gap-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/30 transition-all cursor-pointer active:scale-95 whitespace-nowrap"
                      title="Excluir definitivamente"
                    >
                      <Trash2 size={16} />
                      <span>Excluir Definitivo</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Budgets() {
  const { tenantId } = useAuth();
  const { subscription, canAccess, checkQuota, isExpired } = usePlanAccess();
  const location = useLocation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const [rows, setRows] = useState<BudgetRow[]>(() => (readBudgetsLocal(tenantId) as BudgetRow[]) || []);
  const [loading, setLoading] = useState(false);
  const [lockModal, setLockModal] = useState<{
    title: string;
    reason?: string;
    requiredPlan?: PlanId;
  } | null>(null);

  const [tab, setTabState] = useState<TabKey>(() => {
    const saved = localStorage.getItem("gm_budgets_tab");
    if (saved && ["AGUARDANDO", "APROVADO", "CONCLUIDOS", "CANCELADOS", "LIXEIRA"].includes(saved)) {
      return saved as TabKey;
    }
    return "CONCLUIDOS";
  });

  const setTab = (newTab: TabKey) => {
    setTabState(newTab);
    localStorage.setItem("gm_budgets_tab", newTab);
  };

  const [q, setQ] = useState("");

  const currentCalMonth = useMemo(() => new Date().getMonth(), []);
  const [selectedMonth, setSelectedMonthState] = useState<number | "TODOS">(() => {
    const saved = localStorage.getItem("gm_budgets_month");
    if (saved === "TODOS") return "TODOS";
    if (saved !== null && !isNaN(Number(saved))) return Number(saved);
    return new Date().getMonth();
  });

  const setSelectedMonth = (m: number | "TODOS") => {
    setSelectedMonthState(m);
    localStorage.setItem("gm_budgets_month", String(m));
  };

  const [newOpen, setNewOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);
  const [reminderConfigOpen, setReminderConfigOpen] = useState(false);
  const [deliveryModalBudget, setDeliveryModalBudget] = useState<BudgetRow | null>(null);
  const [shareData, setShareData] = useState<{
    budget: BudgetRow;
    message: string;
    deliveryShare?: {
      shareUrl: string;
      publicOgUrl?: string | null;
      deliveryLink: string;
      cardUrl: string;
      customMessage: string;
      fullMessage: string;
      telegramUrl: string;
      clientPhone?: string;
    } | null;
  } | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);

  const monthlyBudgetsCount = useMemo(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();
    return rows.filter((r) => {
      if (r.deleted_at) return false;
      const d = r.created_at ? new Date(r.created_at) : now;
      return d.getMonth() === curMonth && d.getFullYear() === curYear;
    }).length;
  }, [rows]);

  const budgetQuota = checkQuota("budgets_monthly", monthlyBudgetsCount);

  const openNewBudgetWithCheck = () => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove para criar novos orçamentos.",
        requiredPlan: "basico",
      });
      return;
    }
    const qCheck = checkQuota("budgets_monthly", monthlyBudgetsCount);
    if (!qCheck.allowed) {
      setLockModal({
        title: "Limite Mensal de Orçamentos Atingido",
        reason: qCheck.reason,
        requiredPlan: qCheck.requiredPlan || "intermediario",
      });
      return;
    }
    setNewOpen(true);
  };

  const requestDuplicateBudget = (id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove para duplicar orçamentos.",
        requiredPlan: "basico",
      });
      return;
    }
    const qCheck = checkQuota("budgets_monthly", monthlyBudgetsCount);
    if (!qCheck.allowed) {
      setLockModal({
        title: "Limite Mensal de Orçamentos Atingido",
        reason: qCheck.reason,
        requiredPlan: qCheck.requiredPlan || "intermediario",
      });
      return;
    }
    setDuplicateId(id);
  };

  const requestReminderConfigOpen = (open: boolean) => {
    if (open) {
      const alarmCheck = canAccess("alarms");
      if (!alarmCheck.allowed) {
        setLockModal({
          title: "Alarmes Programados Bloqueados",
          reason: alarmCheck.reason,
          requiredPlan: alarmCheck.requiredPlan || "intermediario",
        });
        return;
      }
    }
    setReminderConfigOpen(open);
  };
  
  // Hard delete confirmation state
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  // Modo de visualização (Grade ou Lista)
  const [viewMode, setViewMode] = useState<"grid" | "list">(() => {
    try {
      const saved = localStorage.getItem("gm_budgets_view_mode");
      if (saved === "grid" || saved === "list") return saved;
    } catch {}
    return "grid";
  });

  const handleSetViewMode = (mode: "grid" | "list") => {
    setViewMode(mode);
    try {
      localStorage.setItem("gm_budgets_view_mode", mode);
    } catch {}
  };

  const toggleRow = (id: string) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openNewBudgetRef = React.useRef(openNewBudgetWithCheck);
  openNewBudgetRef.current = openNewBudgetWithCheck;

  useEffect(() => {
    const onOpenNewBudgetEvent = () => {
      openNewBudgetRef.current();
    };
    window.addEventListener("gm:open-new-budget", onOpenNewBudgetEvent);
    return () => {
      window.removeEventListener("gm:open-new-budget", onOpenNewBudgetEvent);
    };
  }, []);

  useEffect(() => {
    const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const params = new URLSearchParams(location.search || window.location.search || hashQuery);
    const shouldOpenFromState = Boolean((location.state as { openNew?: unknown } | null)?.openNew);
    if (params.get("new") === "true" || shouldOpenFromState) {
      openNewBudgetRef.current();
      if (params.has("new")) {
        params.delete("new");
      }
      const remaining = params.toString();
      navigate(
        {
          pathname: location.pathname,
          search: remaining ? `?${remaining}` : "",
        },
        { replace: true, state: null }
      );
    }
    const viewParam = (params.get("view") || params.get("mode") || "").toLowerCase();
    if (viewParam === "list" || viewParam === "lista" || viewParam === "listas") {
      handleSetViewMode("list");
    } else if (viewParam === "grid" || viewParam === "grade") {
      handleSetViewMode("grid");
    }
  }, [location.pathname, location.search, location.key, location.state, navigate]);

  // Interrompe a sinalização quando o usuário passa o mouse ou clica no orçamento
  const stopSignal = (budgetId: string) => {
    if (highlightedId === budgetId) {
      setHighlightedId(null);
      try {
        sessionStorage.removeItem("gm_signal_item_id");
        sessionStorage.removeItem("gm_signal_item_type");
      } catch {}
      const currentHash = window.location.hash;
      if (currentHash.includes('?')) {
        const [base, query] = currentHash.split('?');
        const p = new URLSearchParams(query);
        if (p.has("id")) {
          p.delete("id");
          const remaining = p.toString();
          window.location.hash = remaining ? `${base}?${remaining}` : base;
        }
      }
      
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has("id")) {
        urlParams.delete("id");
        const remaining = urlParams.toString();
        navigate(
          {
            pathname: location.pathname,
            search: remaining ? `?${remaining}` : "",
          },
          { replace: true }
        );
      }
    }
  };

  // Leva o usuário até o orçamento e ativa a sinalização de degradê inferior contínua
  const processHighlight = (id: string) => {
    if (!id || rows.length === 0) return;
    const budget = rows.find(r => r.id === id);
    if (budget) {
      if (budget.deleted_at) {
        setTab("LIXEIRA");
      } else {
        const norm = normalizeStatus(budget.status);
        if (norm === "AGUARDANDO") {
          setTab("AGUARDANDO");
        } else if (norm === "APROVADO") {
          setTab("APROVADO");
        } else if (norm === "CONCLUIDO") {
          setTab("CONCLUIDOS");
        } else if (norm === "CANCELADO") {
          setTab("CANCELADOS");
        } else {
          setTab("AGUARDANDO");
        }
      }
      
      // Ativa a sinalização (permanece até clique ou hover do mouse)
      setHighlightedId(id);

      // Leva o usuário suavemente até o container do orçamento centralizado no visor
      const scrollToBudget = () => {
        const element = document.getElementById(`budget-card-${id}`) || document.getElementById(`budget-row-${id}`);
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      };

      setTimeout(scrollToBudget, 100);
      setTimeout(scrollToBudget, 300);
      setTimeout(scrollToBudget, 650);
    }
  };

  // Escuta evento imediato disparado pelo botão 'Visualizar' na notificação
  useEffect(() => {
    const handleSignal = (e: any) => {
      const detail = e.detail;
      if (detail && detail.id && (detail.type === 'BUDGET' || !detail.type)) {
        processHighlight(detail.id);
      }
    };
    window.addEventListener("gm-signal-item", handleSignal);
    return () => window.removeEventListener("gm-signal-item", handleSignal);
  }, [rows]);

  // Escuta query parameter 'id' e sessionStorage ao entrar ou mudar rota
  useEffect(() => {
    const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const params = new URLSearchParams(location.search || window.location.search || hashQuery);
    let id = params.get("id");
    if (!id) {
      try {
        const stored = sessionStorage.getItem("gm_signal_item_id");
        const type = sessionStorage.getItem("gm_signal_item_type");
        if (stored && (type === "BUDGET" || !type)) id = stored;
      } catch {}
    }
    if (id && rows.length > 0) {
      processHighlight(id);
    }
  }, [location.search, location.state, rows]);

  const handleCloseEdit = () => {
    setEditId(null);
    const hashQuery = window.location.hash.includes('?') ? window.location.hash.split('?')[1] : '';
    const params = new URLSearchParams(location.search || window.location.search || hashQuery);
    if (params.has("id")) {
      params.delete("id");
      const search = params.toString();
      if (window.location.hash.includes('?id=')) {
        const baseHash = window.location.hash.split('?')[0];
        window.location.hash = search ? `${baseHash}?${search}` : baseHash;
      } else {
        navigate(
          {
            pathname: location.pathname,
            search: search ? `?${search}` : "",
          },
          { replace: true }
        );
      }
    }
  };

  useEffect(() => {
    if (!shareData && !deleteConfirmId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShareData(null);
        setDeleteConfirmId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shareData, deleteConfirmId]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel("budgets-live")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "budgets",
          ...(tenantId ? { filter: `tenant_id=eq.${tenantId}` } : {}),
        } as any,
        () => load()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  async function load() {
    setLoading(rows.length === 0);
    try {
      let query = supabase.from("budgets").select("*").order("created_at", { ascending: false });
      if (tenantId) query = query.eq("tenant_id", tenantId);
      const { data, error } = await query;

      if (error) {
        const errorMsg = error?.message || String(error);
        const isQuiet = errorMsg.includes("Failed to fetch") || errorMsg.includes("tenant_memberships") || errorMsg.includes("42501");
        if (!isQuiet) {
          console.warn("[Budgets] Erro ao carregar orçamentos remotos:", errorMsg);
        }
        // Fallback para cache local
        const local = readBudgetsLocal(tenantId);
        if (local && local.length > 0) {
          setRows(local as BudgetRow[]);
          syncAlarmsWithBudgets(local);
        }
        return;
      }

      if (data) {
        setRows(data as BudgetRow[]);
        writeBudgetsLocal(data as BudgetRow[], tenantId);
        syncAlarmsWithBudgets(data);
      }
    } catch (e: any) {
      const errorMsg = e?.message || String(e);
      const isQuiet = errorMsg.includes("Failed to fetch") || errorMsg.includes("tenant_memberships") || errorMsg.includes("42501");
      if (!isQuiet) {
        console.warn("[Budgets] Erro no carregamento:", errorMsg);
      }
      const local = readBudgetsLocal(tenantId);
      if (local && local.length > 0) {
        setRows(local as BudgetRow[]);
      }
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();

    const isTrash = tab === "LIXEIRA";
    const isBudgetDeleted = (r: any) =>
      Boolean(r?.deleted_at) || r?.is_deleted === true || String(r?.status || "").toLowerCase() === "lixeira";
    const base = rows.filter((r) => (isTrash ? isBudgetDeleted(r) : !isBudgetDeleted(r)));

    let byTab = (() => {
      if (isTrash) return base;
      if (tab === "AGUARDANDO") return base.filter((r) => normalizeStatus(r.status) === "AGUARDANDO");
      if (tab === "APROVADO") return base.filter((r) => normalizeStatus(r.status) === "APROVADO");
      if (tab === "CONCLUIDOS") return base.filter((r) => normalizeStatus(r.status) === "CONCLUIDO");
      if (tab === "CANCELADOS") return base.filter((r) => normalizeStatus(r.status) === "CANCELADO");
      return base;
    })();

    if (selectedMonth !== "TODOS") {
      byTab = byTab.filter((r) => {
        const dateStr = r.created_at || (r as any).updated_at;
        if (!dateStr) return false;
        const d = new Date(dateStr);
        return d.getMonth() === selectedMonth;
      });
    }

    if (!needle) return byTab;

    return byTab.filter((r) => {
      const blob = [r.client_name, r.title, r.id, r.status]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return blob.includes(needle);
    });
  }, [rows, tab, q, selectedMonth]);

  // Total geral de orçamentos na aba ativa (sem filtro de mês)
  const totalInCurrentTab = useMemo(() => {
    const isTrash = tab === "LIXEIRA";
    const base = rows.filter((r) => (isTrash ? !!r.deleted_at : !r.deleted_at));
    if (isTrash) return base.length;
    if (tab === "AGUARDANDO") return base.filter((r) => normalizeStatus(r.status) === "AGUARDANDO").length;
    if (tab === "APROVADO") return base.filter((r) => normalizeStatus(r.status) === "APROVADO").length;
    if (tab === "CONCLUIDOS") return base.filter((r) => normalizeStatus(r.status) === "CONCLUIDO").length;
    if (tab === "CANCELADOS") return base.filter((r) => normalizeStatus(r.status) === "CANCELADO").length;
    return base.length;
  }, [rows, tab]);

  // Resumo por status (todos os orçamentos não excluídos) — usado no gráfico do topo
  const statusSummary = useMemo(() => {
    const active = rows.filter((r) => !r.deleted_at);
    const groups: Record<string, { count: number; total: number }> = {
      AGUARDANDO: { count: 0, total: 0 },
      APROVADO: { count: 0, total: 0 },
      CONCLUIDO: { count: 0, total: 0 },
      CANCELADO: { count: 0, total: 0 },
    };
    active.forEach((r) => {
      const status = normalizeStatus(r.status);
      if (!groups[status]) groups[status] = { count: 0, total: 0 };
      groups[status].count += 1;
      groups[status].total += Number(r.total_amount || 0);
    });

    const colorFor = (status: string) => {
      if (status === "CONCLUIDO") return "var(--gm-primary, #FE540B)";
      if (status === "APROVADO") return "#F59E0B";
      if (status === "CANCELADO") return "#E11D48";
      return "#64748B"; // AGUARDANDO
    };

    const labelFor = (status: string) => {
      if (status === "AGUARDANDO") return "Aguard.";
      if (status === "APROVADO") return "Aprov.";
      if (status === "CONCLUIDO") return "Concl.";
      if (status === "CANCELADO") return "Cancel.";
      return status;
    };

    const fullNameFor = (status: string) => {
      if (status === "AGUARDANDO") return "Aguardando";
      if (status === "APROVADO") return "Aprovado";
      if (status === "CONCLUIDO") return "Concluídos";
      if (status === "CANCELADO") return "Cancelados";
      return status;
    };

    return {
      chartData: Object.entries(groups).map(([status, v]) => ({
        name: labelFor(status),
        fullName: fullNameFor(status),
        value: v.total,
        count: v.count,
        color: colorFor(status),
      })),
      totalAtivo: groups.AGUARDANDO.total + groups.APROVADO.total,
      countAtivo: groups.AGUARDANDO.count + groups.APROVADO.count,
      totalConcluido: groups.CONCLUIDO.total,
      countConcluido: groups.CONCLUIDO.count,
      totalBudgetsCount: active.length,
    };
  }, [rows]);

  const updateStatusInstant = async (id: string, next: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove para atualizar status.",
        requiredPlan: "basico",
      });
      return;
    }
    const nextNorm = normalizeStatus(next);

    // UI otimista
    setRows((cur) => cur.map((r) => (r.id === id ? { ...r, status: nextNorm } : r)));

    const updatePayload: any = { status: nextNorm };
    if (nextNorm === "CONCLUIDO") {
      updatePayload.completed_at = new Date().toISOString();
    }

    const { error } = await supabase.from("budgets").update(updatePayload).eq("id", id);
    if (error) {
      pushToast({ title: "Erro ao atualizar", message: "Não foi possível atualizar o status do orçamento.", type: "error" });
      load();
      return;
    }

    // ✅ lembretes quando APROVADO (mantém até CONCLUÍDO ou desativar manual)
    try {
      const row = rows.find((r) => r.id === id);
      const enabled = getBudgetRemindersEnabled();
      const alarmsAllowed = canAccess("alarms").allowed;

      if ((nextNorm === "APROVADO" || nextNorm === "PRODUCAO") && enabled && alarmsAllowed && row) {
        scheduleApprovedBudgetReminders(id, row.client_name || "Cliente", row.delivery_days || 5);
      }

      if (nextNorm === "CONCLUIDO" || nextNorm === "CANCELADO" || nextNorm === "LIXEIRA" || nextNorm === "AGUARDANDO") {
        removeAlarmsForBudget(id);
      }

      // Notificação simultânea nos 2 dispositivos
      if (nextNorm === "APROVADO") {
        broadcastAppNotification(tenantId, {
          title: "✅ Orçamento Aprovado",
          message: `${row?.client_name || "Cliente"} • R$ ${Number(row?.total_amount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`,
          type: "budget",
          url: "/budgets",
        });
      } else if (nextNorm === "CONCLUIDO") {
        broadcastAppNotification(tenantId, {
          title: "🎉 Orçamento Concluído",
          message: `${row?.client_name || "Cliente"} foi finalizado com sucesso!`,
          type: "budget",
          url: "/budgets",
        });
      }
    } catch {}
  };

  const handlePdf = async (id: string, tenant_id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove para gerar PDFs.",
        requiredPlan: "basico",
      });
      return;
    }
    try {
      const { data: fullBudget, error } = await supabase
        .from("budgets")
        .select("*, items:budget_items(*)")
        .eq("id", id)
        .single();
      if (error) throw error;

      const settings = await fetchSettingsSupabase(tenant_id);
      const hasTimbradoAccess = canAccess("pdf_timbrado").allowed;

      const items = (fullBudget.items || []).map((i: any) => ({
        titulo: i.description,
        qtd: i.quantity,
        valor_unit: i.unit_price,
        width: i.width,
        height: i.height,
        isPrint: String(i.service_type || "").toUpperCase().includes("IMP"),
      }));

      const { generateOrcamentoPdf } = await import("../services/pdfService");
      await generateOrcamentoPdf(
        {
          id: fullBudget.id,
          cliente_nome: fullBudget.client_name,
          total: fullBudget.total_amount,
          subtotal: fullBudget.subtotal,
          discount: fullBudget.discount,
          created_at: fullBudget.created_at,
          dueLabel: fullBudget.delivery_days ? `${fullBudget.delivery_days} dias úteis` : undefined,
          delivery_days: fullBudget.delivery_days,
          validity_days: fullBudget.validity_days,
          payment_method: fullBudget.payment_method,
          payment_link: fullBudget.payment_link,
          installments: fullBudget.installments,
          interestRate: fullBudget.interest_rate,
        },
        items,
        settings!,
        { simpleMode: !hasTimbradoAccess }
      );

      if (!hasTimbradoAccess) {
        pushToast({
          title: "PDF Simples Gerado",
          message: "O Papel Timbrado A4 Oficial está disponível a partir do Plano Criador.",
          type: "info",
        });
      }
    } catch (err: any) {
      pushToast({ title: "Erro ao gerar PDF", message: err?.message || "Não foi possível gerar o PDF.", type: "error" });
    }
  };

  const handleShare = async (r: BudgetRow) => {
    const whatsappAccess = canAccess("whatsapp");
    if (!whatsappAccess.allowed) {
      setLockModal({
        title: "Compartilhamento Bloqueado",
        reason: whatsappAccess.reason,
        requiredPlan: whatsappAccess.requiredPlan || "basico",
      });
      return;
    }
    setSharing(r.id);
    try {
      const { data: fullBudget } = await supabase
        .from("budgets")
        .select("*, items:budget_items(*)")
        .eq("id", r.id)
        .single();

      const settings = await fetchSettingsSupabase(r.tenant_id);

      const items = (fullBudget?.items || []).map((i: any) => ({
        titulo: i.description,
        qtd: i.quantity,
        valor_unit: i.unit_price,
        width: i.width,
        height: i.height,
        isPrint: String(i.service_type || "").toUpperCase().includes("IMP"),
      }));

      const msg = buildWhatsappMessage({
        clienteNome: r.client_name,
        orcamentoId: r.id,
        total: r.total_amount,
        subtotal: fullBudget.subtotal,
        discount: fullBudget.discount,
        payment_method: fullBudget.payment_method,
        payment_link: fullBudget.payment_link,
        installments: fullBudget.installments,
        interest_rate: fullBudget.interest_rate,
        settings: settings!,
        items,
        delivery_days: r.delivery_days,
        validity_days: r.validity_days,
      });

      const rawTypeStr = String(fullBudget?.budget_type || fullBudget?.type || "").toLowerCase();
      const hasPrintItem = (fullBudget?.items || []).some(
        (i: any) =>
          String(i.service_type || "").toUpperCase().includes("IMP") ||
          String(i.service_type || "").toUpperCase().includes("GRÁF") ||
          Number(i.width_cm ?? i.width ?? 0) > 0
      );
      const isAgencyBudget =
        !rawTypeStr.includes("print") &&
        !rawTypeStr.includes("graf") &&
        !rawTypeStr.includes("impres") &&
        !hasPrintItem;

      const localDel = readBudgetDeliveryLocal(r.id);
      const resolvedDelLink = normalizeExternalDownloadUrl(
        fullBudget?.delivery_link || localDel?.deliveryLink || ""
      );
      const resolvedDelCard = String(
        fullBudget?.delivery_card_url ||
          localDel?.deliveryCardUrl ||
          (settings as any)?.delivery_card_url ||
          (settings as any)?.bio_config?.agency_delivery_defaults?.cardUrl ||
          ""
      ).trim();
      const resolvedDelMsg = String(
        fullBudget?.delivery_message ??
          localDel?.deliveryMessage ??
          (settings as any)?.delivery_custom_message ??
          (settings as any)?.bio_config?.agency_delivery_defaults?.customMessage ??
          ""
      ).trim();

      let clientPhone = "";
      if (fullBudget?.client_id) {
        const { data: cl } = await supabase
          .from("clients")
          .select("whatsapp, phone")
          .eq("id", fullBudget.client_id)
          .maybeSingle();
        clientPhone = String(cl?.whatsapp || cl?.phone || "");
      }

      const publicOgUrl = await resolvePublicDeliveryUrl(r.id);
      const shareUrl = publicOgUrl || getPublicDeliveryUrl(r.id);
      const deliveryShare =
        isAgencyBudget && resolvedDelLink
          ? {
              shareUrl,
              publicOgUrl,
              deliveryLink: resolvedDelLink,
              cardUrl: resolvedDelCard,
              customMessage: resolvedDelMsg,
              fullMessage: buildDeliveryShareMessage({
                shareUrl,
                deliveryLink: resolvedDelLink,
                customMessage: resolvedDelMsg,
                clientName: r.client_name,
                projectTitle: r.title,
              }),
              telegramUrl: buildTelegramShareUrl({
                shareUrl,
                cardUrl: resolvedDelCard,
                deliveryLink: resolvedDelLink,
                customMessage: resolvedDelMsg,
              }),
              clientPhone,
            }
          : null;

      setShareData({ budget: r, message: msg, deliveryShare });
    } catch (e) {
      console.error(e);
      pushToast({ title: "Erro ao compartilhar", message: "Não foi possível preparar o compartilhamento.", type: "error" });
    } finally {
      setSharing(null);
    }
  };

  const requestEditBudget = (id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para editar orçamentos.",
        requiredPlan: "intermediario",
      });
      return;
    }
    setEditId(id);
  };

  const softDelete = async (id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para mover orçamentos.",
        requiredPlan: "intermediario",
      });
      return;
    }
    try {
      await softDeleteApi("budgets", id);
      load();
    } catch (e: any) {
      pushToast({ title: "Erro ao excluir", message: e?.message || "Não foi possível mover para a lixeira.", type: "error" });
    }
  };

  const restore = async (id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para restaurar orçamentos.",
        requiredPlan: "intermediario",
      });
      return;
    }
    try {
      await restoreApi("budgets", id);
      load();
    } catch (e: any) {
      pushToast({ title: "Erro ao restaurar", message: e?.message || "Não foi possível restaurar o orçamento.", type: "error" });
    }
  };

  const confirmHardDelete = (id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para excluir orçamentos.",
        requiredPlan: "intermediario",
      });
      return;
    }
    setDeleteConfirmId(id);
  };

  const hardDelete = async () => {
    if (isExpired) {
      setDeleteConfirmId(null);
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para continuar.",
        requiredPlan: "intermediario",
      });
      return;
    }
    if (!deleteConfirmId) return;
    try {
      await supabase.from("budget_items").delete().eq("budget_id", deleteConfirmId);
      await supabase.from("budgets").delete().eq("id", deleteConfirmId);
      setDeleteConfirmId(null);
      load();
    } catch (e: any) {
      pushToast({ title: "Erro ao excluir", message: e?.message || "Erro ao excluir definitivamente.", type: "error" });
    }
  };

  // botões compactos
  const iconBtn = (tone: "neutral" | "green" | "red" | "orange" = "neutral") => {
    const base = "gm-btn gm-budget-action-btn flex-1 h-10 flex items-center justify-center gap-2";
    if (tone === "orange" || tone === "green") return `${base} gm-btn-soft text-[var(--gm-primary)]`;
    if (tone === "red") return `${base} gm-btn-soft text-rose-500`;
    return `${base} gm-btn-soft`;
  };

  return (
    <Page>
      {/* HERO BANNER PADRONIZADO (MESMO TAMANHO DO DASHBOARD NO MOBILE) */}
      <section
        aria-label="Cabeçalho de Orçamentos"
        className="gm-enf-hero gm-page-hero relative overflow-hidden mb-3 md:mb-6"
      >
        <TopBannerBackground slotId="hero_budgets" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 sm:gap-5 w-full">
          <div className="gm-hero-brand-row flex items-center gap-3 sm:gap-5 min-w-0 pr-7 sm:pr-0">
            <div className="gm-hero-icon-box w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] rounded-[15px] sm:rounded-[18px] flex items-center justify-center shrink-0 overflow-hidden">
              <BannerSlotIcon
                slotId="hero_budgets"
                fallback={
                  <FileText size={22} strokeWidth={2.1} className="sm:w-[27px] sm:h-[27px]" />
                }
              />
            </div>
            <div className="min-w-0 flex-1 flex flex-col items-start justify-center text-left">
              <h1 className="truncate max-w-full">
                Orçamentos
              </h1>
              <span className="gm-hero-kicker leading-tight mt-0.5">
                Gestão Comercial
              </span>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2">
                <span className="gm-hero-badge-dark inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-extrabold tabular-nums leading-snug">
                  {statusSummary.totalBudgetsCount} cadastrados
                </span>
                <span className="gm-hero-badge-glass inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-bold tabular-nums leading-snug">
                  {statusSummary.countAtivo} em aberto
                </span>
                {budgetQuota.limit !== null && (
                  <span
                    className={`hidden sm:inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-bold tabular-nums leading-snug ${
                      budgetQuota.allowed
                        ? "gm-hero-badge-glass"
                        : "bg-[#111216] border border-white/25 text-rose-300"
                    }`}
                  >
                    Cota do mês: {monthlyBudgetsCount}/{budgetQuota.limit}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* DESKTOP: Botão Novo Orçamento integrado ao lado direito do banner */}
          <div className="gm-hero-desktop-actions hidden md:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={openNewBudgetWithCheck}
              className="gm-primary-solid-btn h-11 px-4 font-bold text-[14px] tracking-[-0.01em] inline-flex items-center justify-center gap-2 transition-all active:scale-[0.97] cursor-pointer whitespace-nowrap group"
              title="Criar novo orçamento"
            >
              <span className="gm-plus-icon-wrapper inline-flex items-center justify-center shrink-0">
                <Plus size={18} strokeWidth={2.5} className="w-[18px] h-[18px] shrink-0" />
              </span>
              <span>Novo Orçamento</span>
            </button>
          </div>
        </div>
      </section>

      {/* MOBILE: Botão Novo Orçamento posicionado abaixo do banner principal */}
      <div className="md:hidden gm-mobile-hero-actions w-full mb-4">
        <button
          type="button"
          onClick={openNewBudgetWithCheck}
          className="gm-primary-solid-btn gm-budgets-mobile-cta w-full h-[46px] px-5 rounded-full font-extrabold text-[14px] tracking-[-0.015em] inline-flex items-center justify-center gap-2 shadow-[0_12px_26px_-10px_rgba(254,84,11,0.52)] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap group"
          title="Criar novo orçamento"
        >
          <span className="gm-plus-icon-wrapper inline-flex items-center justify-center shrink-0">
            <Plus size={18} strokeWidth={2.7} className="shrink-0" />
          </span>
          <span>Novo Orçamento</span>
        </button>
      </div>

      {isExpired && (
        <div className="mb-4 sm:mb-6">
          <PlanLockedNotice
            variant="inline"
            title="Assinatura Expirada — Ações Bloqueadas"
            reason="Sua assinatura ou período de teste expirou. Renove ou escolha um plano na tela de Planos para criar, editar, alterar status ou exportar orçamentos."
            requiredPlan="intermediario"
            currentPlanName={subscription.planName}
            isExpired={true}
          />
        </div>
      )}

      {/* ✅ Resumo geral */}
      <div className="mb-5 sm:mb-6 space-y-3 sm:space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="w-[3.5px] h-4 sm:h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
          <h2 className="gm-section-heading text-[15px] sm:text-[16px] font-bold text-white tracking-[-0.02em]">Resumo Financeiro</h2>
        </div>

        <div className="gm-metrics-stack gm-metrics-grid lg:grid lg:grid-cols-3 lg:gap-5 items-stretch">
          <ForgeSpecCard
            id="01"
            title="Em Aberto"
            status="Fila ativa"
            statusLive={true}
            eyebrow="Aguardando + Aprovado"
            figure={CURRENCY.format(statusSummary.totalAtivo)}
            headerSummary={CURRENCY.format(statusSummary.totalAtivo)}
            animationKey={tab}
            className="gm-metric-folder-card gm-metric-folder-card--1 h-full !rounded-[22px]"
            tags={[
              { label: <><AnimatedNumber value={statusSummary.countAtivo} replayKey={tab} /> orçamento(s)</>, accent: true }
            ]}
            onClick={() => setTab("AGUARDANDO")}
          />

          <ForgeSpecCard
            id="02"
            title="Concluídos"
            status="Pago"
            statusLive={false}
            eyebrow="Finalizados com sucesso"
            figure={CURRENCY.format(statusSummary.totalConcluido)}
            headerSummary={CURRENCY.format(statusSummary.totalConcluido)}
            animationKey={tab}
            className="gm-metric-folder-card gm-metric-folder-card--2 h-full gm-surface-alt !rounded-[22px]"
            tags={[
              { label: <><AnimatedNumber value={statusSummary.countConcluido} replayKey={tab} /> orçamento(s)</>, accent: false }
            ]}
            onClick={() => { setTab("CONCLUIDOS"); setSelectedMonth("TODOS"); }}
          />

          <div className="forge-spec gm-metric-folder-card gm-metric-folder-card--3 h-full md:col-span-2 lg:col-span-1 !rounded-[22px]">
            <div className="forge-spec__bar">
              <span className="forge-spec__id">03</span>
              <span className="forge-spec__title">Valor por Status</span>
              <span className="forge-spec__status forge-spec__status--live tabular-nums">
                <AnimatedNumber value={statusSummary.totalBudgetsCount} replayKey={tab} /> total
              </span>
            </div>
            <div className="forge-spec__body flex-1 flex flex-col justify-center !py-3 !px-3.5">
              <div className="h-[152px] relative w-full">
                <SafeResponsive height={152}>
                  <BarChart
                    data={statusSummary.chartData}
                    barSize={30}
                    margin={{ top: 28, right: 10, left: 10, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 4"
                      vertical={false}
                      stroke="var(--color-border-default, rgba(148,163,184,0.22))"
                      strokeOpacity={0.65}
                    />
                    <XAxis
                      dataKey="name"
                      interval={0}
                      height={26}
                      tickLine={false}
                      axisLine={{ stroke: "var(--color-border-default, rgba(148,163,184,0.25))" }}
                      tick={{ fill: "var(--gm-subtitle, #94A3B8)", fontSize: 12, fontWeight: 600 }}
                    />
                    <YAxis
                      hide
                      domain={[0, (dataMax: number) => (dataMax > 0 ? Math.ceil(dataMax * 1.38) : 100)]}
                    />
                    <Tooltip
                      cursor={{ fill: "rgba(254,84,11,0.08)", radius: 8 }}
                      labelFormatter={(_label: any, payload: any) =>
                        payload?.[0]?.payload?.fullName || _label
                      }
                      formatter={(val: any, _name: any, props: any) => {
                        const count = props?.payload?.count ?? 0;
                        return [
                          `${CURRENCY.format(Number(val || 0))} (${count} ${count === 1 ? "orçamento" : "orçamentos"})`,
                          "Total",
                        ];
                      }}
                      contentStyle={{
                        backgroundColor: "var(--gm-surface, #111216)",
                        border: "1px solid var(--color-border-default, #26262A)",
                        borderRadius: "14px",
                        color: "var(--gm-title, #f4f4f6)",
                        fontSize: 12.5,
                        padding: "10px 14px",
                        boxShadow: "none",
                      }}
                      itemStyle={{ color: "var(--gm-title, #f4f4f6)", fontWeight: 700 }}
                      labelStyle={{ color: "var(--gm-primary, #FE540B)", fontWeight: 700, marginBottom: 3 }}
                    />
                    <Bar
                      dataKey="value"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={34}
                      minPointSize={8}
                      isAnimationActive={true}
                      animationDuration={420}
                      animationEasing="ease-out"
                    >
                      {statusSummary.chartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                      ))}
                      <LabelList
                        dataKey="value"
                        content={(props: any) => {
                          const { x = 0, y = 0, width = 0, value } = props || {};
                          const n = Number(value || 0);
                          if (!n || n <= 0) return null;
                          const label =
                            n >= 1000
                              ? `R$${(n / 1000).toFixed(1).replace(".", ",")}k`
                              : `R$${Math.round(n)}`;
                          return (
                            <text
                              x={Number(x) + Number(width) / 2}
                              y={Math.max(13, Number(y) - 9)}
                              textAnchor="middle"
                              fill="var(--gm-title, #F4F4F6)"
                              stroke="none"
                              fontSize={11.5}
                              fontWeight={700}
                              style={{ pointerEvents: "none" }}
                            >
                              {label}
                            </text>
                          );
                        }}
                      />
                    </Bar>
                  </BarChart>
                </SafeResponsive>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ✅ Tabs + Busca + Divisor Mensal */}
      <div className="mb-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
          <h2 className="text-[16px] font-bold text-white tracking-[-0.02em]">Filtros e Período</h2>
        </div>

        {/* ✅ Tabs de Status */}
        <div className="forge-tabs w-full overflow-x-auto no-scrollbar">
          {BUDGET_TABS.map((item, index) => {
            const isActive = tab === item.key;
            const num = String(index + 1).padStart(2, "0");
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={cn(
                  "forge-tabs__tab shrink-0 select-none",
                  isActive && "is-active"
                )}
              >
                <span className="forge-tabs__num">{num}</span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* ✅ Divisor Mensal de Busca (JAN a DEZ) padronizado com o Dashboard */}
        <div className="forge-spec !rounded-[20px] sm:!rounded-[22px] p-3.5 sm:p-5 space-y-3 sm:space-y-3.5 w-full relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-xs font-bold text-zinc-300 px-0.5">
            <span className="flex items-center gap-2 text-white font-bold text-[13.5px] sm:text-[14px] tracking-[-0.01em]">
              <span className="w-8 h-8 rounded-[10px] bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/35 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                <Calendar size={15} />
              </span>
              Filtrar por Mês
            </span>
            {selectedMonth !== "TODOS" ? (
              <span className="text-[var(--gm-accent,#FF7A38)] font-bold flex items-center gap-1.5 text-[12px] sm:text-[12.5px]">
                {MONTHS.find((m) => m.key === selectedMonth)?.full}
                {selectedMonth === currentCalMonth && (
                  <span className="text-[10.5px] sm:text-[11px] uppercase px-2 py-0.5 rounded-full bg-[var(--gm-primary,#FE540B)]/20 text-[var(--gm-accent,#FF7A38)] border border-[var(--gm-primary,#FE540B)]/35 font-bold whitespace-nowrap">
                    Mês Atual
                  </span>
                )}
              </span>
            ) : (
              <span className="text-[var(--color-text-secondary,#a1a1aa)] font-medium text-[11.5px] sm:text-[12px]">
                Exibindo todos os meses
              </span>
            )}
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-7 xl:grid-cols-13 gap-1.5 sm:gap-2 w-full">
            {MONTHS.map((m) => {
              const isSelected = selectedMonth === m.key;
              const isCurrent = currentCalMonth === m.key;

              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setSelectedMonth(m.key)}
                  className={cn(
                    "gm-month-pill-btn relative w-full h-9.5 sm:h-10 rounded-full text-[12px] sm:text-[12.5px] tracking-tight flex items-center justify-center gap-1 cursor-pointer select-none transition-colors duration-150 border",
                    isSelected
                      ? "is-selected border-transparent bg-transparent text-white font-extrabold"
                      : isCurrent
                      ? "is-current bg-[var(--gm-primary,#FE540B)]/12 border-[var(--gm-primary,#FE540B)]/45 text-[var(--gm-accent,#FF7A38)] font-bold hover:bg-[var(--gm-primary,#FE540B)]/18"
                      : "bg-[#0d0e12] border-white/[0.08] text-zinc-300 font-semibold hover:border-white/[0.2] hover:text-white hover:bg-[#181922]"
                  )}
                  title={`${m.full}${isCurrent ? " (Mês Atual no Calendário)" : ""}`}
                >
                  {isSelected && (
                    <motion.div
                      layoutId="active-month-capsule"
                      className="gm-month-pill-capsule absolute inset-0 rounded-full bg-[var(--gm-primary,#FE540B)] pointer-events-none"
                      initial={false}
                      transition={ELASTIC_SPRING}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1">
                    <span>{m.label}</span>
                    {isCurrent && (
                      <span
                        className={cn(
                          "w-1.5 h-1.5 rounded-full shrink-0 transition-all duration-150",
                          isSelected
                            ? "bg-white"
                            : "bg-[var(--gm-primary,#FE540B)]"
                        )}
                      />
                    )}
                  </span>
                </button>
              );
            })}

            {/* Opção TODOS os meses */}
            <button
              type="button"
              onClick={() => setSelectedMonth("TODOS")}
              className={cn(
                "gm-month-pill-btn relative col-span-4 sm:col-span-6 lg:col-span-2 xl:col-span-1 w-full h-10 rounded-full text-[12.5px] tracking-tight flex items-center justify-center cursor-pointer select-none transition-colors duration-150 border",
                selectedMonth === "TODOS"
                  ? "is-selected border-transparent bg-transparent text-white font-extrabold"
                  : "bg-[#0d0e12] border-white/[0.08] text-zinc-300 font-semibold hover:border-white/[0.2] hover:text-white hover:bg-[#181922]"
              )}
            >
              {selectedMonth === "TODOS" && (
                <motion.div
                  layoutId="active-month-capsule"
                  className="gm-month-pill-capsule absolute inset-0 rounded-full bg-[var(--gm-primary,#FE540B)] pointer-events-none"
                  initial={false}
                  transition={ELASTIC_SPRING}
                />
              )}
              <span className="relative z-10">TODOS</span>
            </button>
          </div>
        </div>

        {/* ✅ Busca com Visual Padrão Glass Desfocado */}
        <div className="gm-search-apple-glass !rounded-[16px]">
          <Search className="gm-search-icon" size={18} />
          <input
            type="text"
            placeholder={
              tab === "CONCLUIDOS"
                ? "Buscar orçamentos concluídos..."
                : "Buscar por cliente ou valor..."
            }
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
              className="gm-search-clear gm-search-apple-glass-clear"
              title="Limpar busca"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* ✅ Divisor de Seção dos Orçamentos */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2.5">
          <span className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
          <h2 className="text-[16px] font-bold text-white tracking-[-0.02em]">Orçamentos Cadastrados</h2>
        </div>
        <span className="px-3 py-1 rounded-full bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/35 text-[var(--gm-accent,#FF7A38)] text-[12px] font-bold tabular-nums">
          {filtered.length} {filtered.length === 1 ? "resultado" : "resultados"}
        </span>
      </div>

      {/* ✅ Barra de Status & Modo Compacto Padronizada */}
      <div className="mb-5 grid grid-cols-1 md:grid-cols-2 gap-3 w-full text-xs text-slate-400">
        {/* CÁPSULA 1: MÊS SELECIONADO */}
        <div
          onClick={() => {
            if (selectedMonth !== "TODOS") {
              setSelectedMonth("TODOS");
            }
          }}
          className={`gm-bg-glass-card w-full px-4 py-3 min-h-[48px] rounded-[16px] bg-[var(--color-surface-raised,#111216)] border border-[var(--color-border-default)] flex items-center justify-between select-none ${
            selectedMonth !== "TODOS"
              ? "cursor-pointer hover:border-[var(--gm-primary,#FE540B)]/55 hover:bg-[#171820] transition-colors"
              : ""
          }`}
          title={selectedMonth !== "TODOS" ? "Clique para exibir todos os orçamentos" : "Filtrado por mês"}
        >
          <div className="flex items-center gap-2.5">
            <Calendar size={16} className="text-[var(--gm-primary,#FE540B)]" />
            <span className="text-[12.5px] font-semibold text-[var(--color-text-secondary,#a1a1aa)]">
              Período:{" "}
              <strong className="text-white font-bold">
                {selectedMonth === "TODOS" ? "Todos os meses" : (MONTHS.find((m) => m.key === selectedMonth)?.full || "Atual")}
              </strong>
            </span>
          </div>

          {selectedMonth !== "TODOS" ? (
            <span className="text-[11.5px] font-bold text-[var(--gm-accent,#FF7A38)] px-3 py-1 rounded-full bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/35 hover:bg-[var(--gm-primary,#FE540B)]/25 transition-colors tabular-nums">
              Ver todos ({totalInCurrentTab})
            </span>
          ) : (
            <span className="text-[11.5px] font-semibold text-[var(--color-text-secondary,#a1a1aa)] px-3 py-1 rounded-full bg-white/[0.05] border border-white/[0.08] tabular-nums">
              {totalInCurrentTab} na aba
            </span>
          )}
        </div>

        {/* CÁPSULA 2: GRADE E LISTA */}
        <div className="w-full grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => handleSetViewMode("grid")}
            aria-pressed={viewMode === "grid"}
            data-selected={viewMode === "grid"}
            className={`w-full !h-12 !min-h-[48px] !px-5 !rounded-[16px] text-[13.5px] font-bold tracking-[-0.01em] inline-flex items-center justify-center gap-2.5 active:scale-[0.97] transition-[transform,background-color,border-color,box-shadow] duration-150 cursor-pointer select-none ${
              viewMode === "grid"
                ? "gm-viewmode-btn-active text-white"
                : "gm-viewmode-btn-inactive"
            }`}
            title="Visualização em Grade de Cards"
          >
            <LayoutGrid size={18} className={viewMode === "grid" ? "shrink-0 text-white" : "shrink-0"} />
            <span>Grade</span>
          </button>
          <button
            type="button"
            onClick={() => handleSetViewMode("list")}
            aria-pressed={viewMode === "list"}
            data-selected={viewMode === "list"}
            className={`w-full !h-12 !min-h-[48px] !px-5 !rounded-[16px] text-[13.5px] font-bold tracking-[-0.01em] inline-flex items-center justify-center gap-2.5 active:scale-[0.97] transition-[transform,background-color,border-color,box-shadow] duration-150 cursor-pointer select-none ${
              viewMode === "list"
                ? "gm-viewmode-btn-active text-white"
                : "gm-viewmode-btn-inactive"
            }`}
            title="Visualização em Listas com Linhas e Setas de Expansão"
          >
            <List size={20} className={viewMode === "list" ? "w-5 h-5 shrink-0 text-white" : "w-5 h-5 shrink-0"} />
            <span className="text-sm font-bold">Listas</span>
          </button>
        </div>
      </div>
      <div style={{ height: 8 }} />

      {loading ? (
        <Grid cols={2}>
          {[1, 2, 3, 4].map((i) => (
            <Card key={i} className="gm-budget-card" style={{ minHeight: 220 } as any}>
              Carregando...
            </Card>
          ))}
        </Grid>
      ) : filtered.length === 0 ? (
        <div className="gm-bg-glass-card w-full rounded-[22px] border border-[#26262A] p-10 sm:p-14 md:p-16 min-h-[240px] sm:min-h-[280px] flex flex-col items-center justify-center text-center gap-4 bg-[#131315] shadow-none select-none">
          <div className="w-12 h-12 rounded-[14px] bg-[#0B0B0C] border border-[#26262A] flex items-center justify-center text-[var(--gm-primary)] shadow-none">
            <Calendar size={22} />
          </div>
          <p className="text-sm sm:text-base text-slate-200 font-semibold leading-relaxed max-w-lg px-4">
            Nenhum orçamento encontrado {selectedMonth !== "TODOS" ? `para ${MONTHS.find(m => m.key === selectedMonth)?.full}.` : "."}
          </p>
          {selectedMonth !== "TODOS" && totalInCurrentTab > 0 && (
            <button
              type="button"
              onClick={() => setSelectedMonth("TODOS")}
              className="forge-btn forge-btn--primary h-10 px-5 rounded-full text-[13px] font-bold tracking-tight flex items-center gap-2 transition-all active:scale-95 cursor-pointer mt-1 whitespace-nowrap"
            >
              <Calendar size={15} />
              <span>Ver todos os meses ({totalInCurrentTab} no total)</span>
            </button>
          )}
        </div>
      ) : viewMode === "list" ? (
        <VirtualizedBudgetList
          items={filtered}
          highlightedId={highlightedId}
          expandedRows={expandedRows}
          toggleRow={toggleRow}
          tab={tab}
          updateStatusInstant={updateStatusInstant}
          setEditId={requestEditBudget}
          setDuplicateId={requestDuplicateBudget}
          handleShare={handleShare}
          sharing={sharing}
          softDelete={softDelete}
          restore={restore}
          confirmHardDelete={confirmHardDelete}
          setReminderConfigOpen={requestReminderConfigOpen}
          stopSignal={stopSignal}
          handlePdf={handlePdf}
        />
      ) : (
        <VirtualizedBudgetGrid
          items={filtered}
          highlightedId={highlightedId}
          tab={tab}
          updateStatusInstant={updateStatusInstant}
          setEditId={requestEditBudget}
          setDuplicateId={requestDuplicateBudget}
          handleShare={handleShare}
          sharing={sharing}
          handlePdf={handlePdf}
          setReminderConfigOpen={requestReminderConfigOpen}
          softDelete={softDelete}
          restore={restore}
          confirmHardDelete={confirmHardDelete}
          isMobile={isMobile}
          stopSignal={stopSignal}
          onSendFiles={(r) => setDeliveryModalBudget(r)}
        />
      )}

      {/* ✅ Folga equilibrada no rodapé da página */}
      <div className="h-4 w-full shrink-0 pointer-events-none" aria-hidden="true" />

      {/* Instance for creating new budget (persistent state) */}
      <NewBudgetModal 
        open={newOpen} 
        onClose={() => setNewOpen(false)} 
        onSuccess={() => { setNewOpen(false); load(); }} 
      />

      {/* Instance for editing budget (mounts on demand) */}
      {editId && (
        <NewBudgetModal 
          open={true}
          budgetToEditId={editId}
          onClose={handleCloseEdit} 
          onSuccess={() => { handleCloseEdit(); load(); }} 
        />
      )}

      {/* Instance for creating new budget from template (duplicate) */}
      {duplicateId && (
        <NewBudgetModal 
          open={true}
          duplicateFromBudgetId={duplicateId}
          onClose={() => setDuplicateId(null)} 
          onSuccess={() => { setDuplicateId(null); load(); }} 
        />
      )}

      {/* Global Reminder Settings Modal */}
      <ReminderConfigModal 
        open={reminderConfigOpen} 
        onClose={() => setReminderConfigOpen(false)} 
      />

      {/* Quick Send Files Modal (Agência & Design) */}
      <BudgetDeliveryModal
        open={Boolean(deliveryModalBudget)}
        budget={deliveryModalBudget}
        onClose={() => setDeliveryModalBudget(null)}
        onSaved={() => load()}
      />

      {/* Share Options Modal */}
      {shareData && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4" onClick={() => setShareData(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Compartilhar Orçamento"
            className="w-full max-w-md max-h-[86dvh] flex flex-col rounded-[22px] overflow-hidden bg-[#131315] border border-[#26262A] text-white"
            onClick={e => e.stopPropagation()}
          >
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#26262A] flex justify-between items-center bg-[#131315] shrink-0">
              <h3 className="text-[16px] sm:text-lg font-bold text-white">Compartilhar Orçamento</h3>
              <button
                type="button"
                onClick={() => setShareData(null)}
                className="w-9 h-9 rounded-full bg-[#1B1B1E] hover:bg-[#26262A] border border-[#26262A] text-zinc-400 hover:text-white transition-colors flex items-center justify-center cursor-pointer shrink-0"
                title="Fechar"
              >
                <X size={18} />
              </button>
            </div>
            
            <div className="p-4 sm:p-5 space-y-2.5 sm:space-y-3 overflow-y-auto">
              {shareData.deliveryShare && (
                <div className="rounded-[16px] bg-[#0B0B0C] border border-[var(--gm-primary,#FE540B)]/35 p-3.5 space-y-3 mb-1">
                  <div className="flex items-start gap-3">
                    {shareData.deliveryShare.cardUrl ? (
                      <img
                        src={shareData.deliveryShare.cardUrl}
                        alt="Card 1080x1080"
                        className="w-14 h-14 rounded-[10px] object-cover border border-white/15 shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-[10px] bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/30 flex items-center justify-center text-[var(--gm-primary,#FE540B)] shrink-0">
                        <CloudDownload size={20} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--gm-primary,#FE540B)]">
                        Entrega de Arquivos · Card 1080×1080
                      </p>
                      <p className="text-[13px] font-bold text-white leading-snug mt-0.5">
                        {DEFAULT_DELIVERY_HEADLINE}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {shareData.deliveryShare.deliveryLink}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const ds = shareData.deliveryShare!;
                        const mobile = isMobileDevice();
                        if (mobile && !ds.publicOgUrl && ds.cardUrl && typeof navigator.share === "function") {
                          try {
                            const mode = await shareDeliveryWithCardFile({
                              cardUrl: ds.cardUrl,
                              shareUrl: ds.shareUrl,
                              deliveryLink: ds.deliveryLink,
                              customMessage: ds.customMessage,
                              title: `${DEFAULT_DELIVERY_HEADLINE} · ${shareData.budget.client_name}`,
                            });
                            if (mode === "native_file") {
                              setShareData(null);
                              return;
                            }
                          } catch {}
                        }
                        openWhatsapp(ds.clientPhone || "", ds.fullMessage);
                        setShareData(null);
                      }}
                      className="h-9 px-3 rounded-[11px] bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 text-[12px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <WhatsAppIcon size={14} />
                      <span>WhatsApp (Card)</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        window.open(
                          shareData.deliveryShare!.telegramUrl,
                          "_blank",
                          "noopener,noreferrer"
                        );
                        setShareData(null);
                      }}
                      className="h-9 px-3 rounded-[11px] bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 border border-sky-500/30 text-[12px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Send size={13} />
                      <span>Telegram (Card)</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(
                            shareData.deliveryShare!.fullMessage
                          );
                          pushToast({
                            title: "Entrega copiada!",
                            message: "Cole no WhatsApp ou Telegram para exibir o card 1080×1080 e o link.",
                            type: "success",
                          });
                          setShareData(null);
                        } catch {}
                      }}
                      className="h-9 px-3 rounded-[11px] bg-white/[0.06] hover:bg-white/[0.11] text-zinc-200 border border-white/10 text-[12px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Copy size={13} />
                      <span>Copiar Entrega</span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        const ds = shareData.deliveryShare!;
                        try {
                          const mode = await shareDeliveryWithCardFile({
                            cardUrl: ds.cardUrl,
                            shareUrl: ds.shareUrl,
                            deliveryLink: ds.deliveryLink,
                            customMessage: ds.customMessage,
                            title: `${DEFAULT_DELIVERY_HEADLINE} · ${shareData.budget.client_name}`,
                          });
                          if (mode === "unsupported") {
                            window.open(ds.shareUrl, "_blank", "noopener,noreferrer");
                          }
                          setShareData(null);
                        } catch {}
                      }}
                      className="h-9 px-3 rounded-[11px] bg-[var(--gm-primary,#FE540B)]/15 hover:bg-[var(--gm-primary,#FE540B)]/25 text-[var(--gm-primary,#FE540B)] border border-[var(--gm-primary,#FE540B)]/30 text-[12px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Share2 size={13} />
                      <span>Abrir / Imagem</span>
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  openWhatsapp("", shareData.message);
                  setShareData(null);
                }}
                className="w-full rounded-[14px] bg-[#0B0B0C] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center gap-3.5 p-3.5 transition-all cursor-pointer text-left"
              >
                <div className="shrink-0 w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/30 flex items-center justify-center">
                  <WhatsAppIcon size={20} className="text-[var(--gm-primary,#FE540B)]" />
                </div>
                <div className="text-left">
                  <p className="font-bold text-white leading-tight text-[14px]">WhatsApp</p>
                  <p className="text-[12px] text-zinc-400 leading-tight mt-0.5">Enviar diretamente para um contato</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  window.open(`mailto:?subject=Orçamento - ${shareData.budget.client_name}&body=${encodeURIComponent(shareData.message)}`, "_blank");
                  setShareData(null);
                }}
                className="w-full rounded-[14px] bg-[#0B0B0C] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center gap-3.5 p-3.5 transition-all cursor-pointer text-left"
              >
                <div className="shrink-0 w-10 h-10 rounded-[12px] bg-[var(--gm-primary)]/15 border border-[var(--gm-primary)]/30 flex items-center justify-center">
                  <Mail size={20} className="text-[var(--gm-primary)]" />
                </div>
                <div className="text-left">
                  <p className="font-bold text-white leading-tight text-[14px]">E-mail</p>
                  <p className="text-[12px] text-zinc-400 leading-tight mt-0.5">Enviar por correio eletrônico</p>
                </div>
              </button>

              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareData.message);
                    pushToast({ title: "Texto copiado", message: "Orçamento copiado para a área de transferência.", type: "success" });
                    setShareData(null);
                  } catch (err) {
                    pushToast({ title: "Erro ao copiar", message: "Não foi possível copiar o texto.", type: "error" });
                  }
                }}
                className="w-full rounded-[14px] bg-[#0B0B0C] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center gap-3.5 p-3.5 transition-all cursor-pointer text-left"
              >
                <div className="shrink-0 w-10 h-10 rounded-[12px] bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                  <Copy size={20} className="text-amber-500" />
                </div>
                <div className="text-left">
                  <p className="font-bold text-white leading-tight text-[14px]">Copiar Texto</p>
                  <p className="text-[12px] text-zinc-400 leading-tight mt-0.5">Copiar para colar em outro lugar</p>
                </div>
              </button>

              {navigator.share && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.share({
                        title: `Orçamento - ${shareData.budget.client_name}`,
                        text: shareData.message,
                      });
                      setShareData(null);
                    } catch (err) {
                      if ((err as Error).name !== 'AbortError') {
                        pushToast({ title: "Erro ao compartilhar", message: "Não foi possível abrir o compartilhamento.", type: "error" });
                      }
                    }
                  }}
                  className="w-full rounded-[14px] bg-[#0B0B0C] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center gap-3.5 p-3.5 transition-all cursor-pointer text-left"
                >
                  <div className="shrink-0 w-10 h-10 rounded-[12px] bg-slate-500/15 border border-slate-500/30 flex items-center justify-center">
                    <Share2 size={20} className="text-slate-400" />
                  </div>
                  <div className="text-left">
                    <p className="font-bold text-white leading-tight text-[14px]">Mais Opções</p>
                    <p className="text-[12px] text-zinc-400 leading-tight mt-0.5">Menu de compartilhamento do sistema</p>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hard Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-[10000] bg-black/75 flex items-center justify-center p-3 sm:p-4 backdrop-blur-sm animate-fade-in" onClick={() => setDeleteConfirmId(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Excluir Definitivamente"
            className="w-full max-w-sm rounded-[22px] overflow-hidden bg-[#131315] border border-[#26262A] relative z-10 text-white"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-5 sm:p-6 text-center">
              <div className="w-11 h-11 sm:w-12 sm:h-12 bg-rose-500/10 rounded-[14px] flex items-center justify-center mx-auto mb-3.5 sm:mb-4 border border-rose-500/20">
                <Trash2 size={20} className="sm:w-[22px] sm:h-[22px] text-rose-500" />
              </div>
              <h3 className="text-[16px] sm:text-lg font-extrabold text-white mb-1.5 sm:mb-2">Excluir Definitivamente?</h3>
              <p className="text-zinc-400 text-[13px] mb-5 sm:mb-6 leading-relaxed">
                Esta ação não pode ser desfeita. O orçamento será removido permanentemente do sistema.
              </p>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmId(null)}
                  className="forge-btn forge-btn--secondary flex-1 h-11 rounded-[12px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <X size={15} />
                  <span>Cancelar</span>
                </button>
                <button
                  type="button"
                  onClick={hardDelete}
                  className="forge-btn bg-rose-600 hover:bg-rose-500 border border-rose-600 text-white flex-1 h-11 rounded-[12px] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Trash2 size={15} />
                  <span>Excluir</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal de Limite / Bloqueio por Plano */}
      <PlanLockedNotice
        variant="modal"
        isOpen={Boolean(lockModal)}
        onClose={() => setLockModal(null)}
        title={lockModal?.title || "Recurso Bloqueado no Plano Atual"}
        reason={lockModal?.reason}
        requiredPlan={lockModal?.requiredPlan || "intermediario"}
        currentPlanName={subscription.planName}
        isExpired={isExpired}
      />
    </Page>
  );
}
