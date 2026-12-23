import React, { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import ChartBox from "../components/ui/ChartBox";
import { Page } from "../components/ui/Page";
import { CURRENCY_FORMATTER } from "../constants";
import SafeResponsive from "../components/ui/SafeResponsive";
import { pushToast } from "../store/toast";
import { FileText, Save, History, X, Download, Trash2, ChevronLeft, ChevronRight, Calendar, Share2, Copy, Mail, TrendingUp, TrendingDown, Wallet, BarChart3 } from "lucide-react";
import { WhatsAppIcon } from "../components/ui/WhatsAppIcon";
import { AnimatedNumber } from "../components/ui/AnimatedNumber";
import { useAuth } from "../store/AuthContext";
import { fetchSettingsSupabase } from "../lib/settings";
import { openWhatsapp } from "../services/whatsApp";
import {
  createFinanceReport,
  listFinanceReports,
  deleteFinanceReportForever,
  FinanceReport,
} from "../lib/financeReports";
import { usePlanAccess } from "../hooks/usePlanAccess";
import PlanLockedNotice from "../components/plans/PlanLockedNotice";
import { PlanId } from "../lib/subscriptionPlans";
import { BannerSlotIcon, TopBannerBackground } from "../components/banners/GlobalBannerOverlay";
import { getPageCache, setPageCache } from "../lib/pageDataCache";

const cardBase =
  "gm-bg-glass-card relative rounded-[24px] border border-white/[0.08] bg-[#131419] text-[#F5F5F7] shadow-[0_12px_30px_rgba(0,0,0,0.28)] overflow-hidden transition-all";

const listBtnClass = (tone: "neutral" | "green" | "red" | "orange" = "neutral") => {
  const base =
    "w-10 h-10 flex items-center justify-center shrink-0 rounded-[12px] transition-all duration-150 border border-white/[0.08] bg-[#16171E] hover:bg-[#1E2029] cursor-pointer active:scale-95";
  if (tone === "orange")
    return `${base} text-[var(--gm-primary,#FE540B)] hover:border-[var(--gm-primary,#FE540B)]/55 hover:text-[var(--gm-accent,#FF7A38)]`;
  if (tone === "green")
    return `${base} text-emerald-400 hover:border-emerald-500/55 hover:text-emerald-300`;
  if (tone === "red")
    return `${base} text-rose-400 hover:border-rose-500/55 hover:text-rose-300`;
  return `${base} text-[#A1A1AA] hover:border-white/25 hover:text-white`;
};

function formatAxisCurrency(val: number) {
  if (!Number.isFinite(val)) return "R$ 0";
  if (val < 0) return `-R$ ${Math.abs(val)}`;
  return `R$ ${val}`;
}

// Recharts
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  BarChart,
  Bar,
  Legend,
} from "recharts";

type DayRow = {
  day: string;
  entradas: number;
  saidas: number;
  saldoDia: number;
  acumulado: number;
};
type Transaction = {
  id: string;
  desc: string;
  amount: number;
  type: "receita" | "despesa";
  date: string;
};

function toISODate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export default function Financial() {
  const { tenantId } = useAuth();
  const { subscription, canAccess, isExpired } = usePlanAccess();
  const financialAccess = canAccess("financial");
  const financeExportAccess = canAccess("finance_export");
  const [lockModal, setLockModal] = useState<{
    title: string;
    reason?: string;
    requiredPlan?: PlanId;
  } | null>(null);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const financeCacheKey = `financial:${tenantId || "anon"}:${selectedDate.getFullYear()}-${selectedDate.getMonth()}`;
  const initialFinCache = useMemo(
    () => getPageCache<{ rows: DayRow[]; transactions: Transaction[] }>(financeCacheKey),
    [financeCacheKey]
  );

  const [loading, setLoading] = useState(() => !initialFinCache);
  const [rows, setRows] = useState<DayRow[]>(() => initialFinCache?.rows ?? []);
  const [transactions, setTransactions] = useState<Transaction[]>(() => initialFinCache?.transactions ?? []);

  const [showHistory, setShowHistory] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyReports, setHistoryReports] = useState<FinanceReport[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [shareData, setShareData] = useState<{ title: string; message: string } | null>(null);
  const [isLightMode, setIsLightMode] = useState<boolean>(() => {
    if (typeof document !== "undefined") {
      return document.documentElement.classList.contains("light") || document.documentElement.getAttribute("data-theme") === "light";
    }
    return false;
  });

  useEffect(() => {
    const syncMode = () => {
      setIsLightMode(
        document.documentElement.classList.contains("light") ||
          document.documentElement.getAttribute("data-theme") === "light"
      );
    };
    window.addEventListener("gm_color_mode_changed", syncMode);
    const observer = new MutationObserver(syncMode);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    return () => {
      window.removeEventListener("gm_color_mode_changed", syncMode);
      observer.disconnect();
    };
  }, []);

  function normalizeStatus(v?: string | null) {
    if (!v) return "AGUARDANDO";
    const up = v.toUpperCase();
    if (up.includes("CONCLU")) return "CONCLUIDO";
    if (up.includes("CANCEL")) return "CANCELADO";
    if (up.includes("APROV")) return "APROVADO";
    if (up.includes("AGUAR")) return "AGUARDANDO";
    if (up.includes("PROD") || up.includes("FAZ") || up.includes("EM ")) return "PRODUCAO";
    if (up.includes("PRONTO")) return "PRONTO";
    return up;
  }

  const loadData = async () => {
    const cachedForMonth = getPageCache<{ rows: DayRow[]; transactions: Transaction[] }>(financeCacheKey);
    if (cachedForMonth) {
      setRows(cachedForMonth.rows);
      setTransactions(cachedForMonth.transactions);
      setLoading(false);
    } else {
      setLoading(true);
    }
    const start = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0, 23, 59, 59, 999);

    const startISO = toISODate(start);
    const endISO = toISODate(end);

    const daysInMonth = end.getDate();
    let budgetsQ = supabase
      .from("budgets")
      .select("*")
      // Orçamentos excluídos (soft delete) não podem compor o Financeiro.
      .is("deleted_at", null)
      .or("is_deleted.is.null,is_deleted.eq.false")
      .or(`completed_at.gte.${startISO}T00:00:00,created_at.gte.${startISO}T00:00:00`);

    if (tenantId) budgetsQ = budgetsQ.eq("tenant_id", tenantId);

    // Expenses (exclui itens enviados para a lixeira)
    let expensesQ = supabase
      .from("expenses")
      .select("id, created_at, amount, description, tenant_id, deleted_at")
      .is("deleted_at", null)
      .gte("created_at", `${startISO}T00:00:00`)
      .lte("created_at", `${endISO}T23:59:59`);

    if (tenantId) expensesQ = expensesQ.eq("tenant_id", tenantId);

    let [budgetsRes, expensesRes] = await Promise.all([budgetsQ, expensesQ]);

    // Fallback defensivo caso algum ambiente legado ainda não possua a coluna is_deleted
    if (
      budgetsRes.error &&
      String(budgetsRes.error.message || "").toLowerCase().includes("is_deleted")
    ) {
      let fallbackBudgetsQ = supabase
        .from("budgets")
        .select("*")
        .is("deleted_at", null)
        .or(`completed_at.gte.${startISO}T00:00:00,created_at.gte.${startISO}T00:00:00`);
      if (tenantId) fallbackBudgetsQ = fallbackBudgetsQ.eq("tenant_id", tenantId);
      budgetsRes = await fallbackBudgetsQ;
    }

    const budgets = budgetsRes.data;
    const expenses = expensesRes.data;

    // 1. Prepare Daily Aggregation
    const map = new Map<string, { entradas: number; saidas: number }>();
    for (let i = 0; i < daysInMonth; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const key = toISODate(d);
      map.set(key, { entradas: 0, saidas: 0 });
    }

    const allTrans: Transaction[] = [];

    (budgets ?? [])
      .filter((b: any) => {
        if (!b || b.deleted_at || b.is_deleted === true) return false;
        if (String(b.status || "").toLowerCase() === "lixeira") return false;
        return normalizeStatus(b.status) === "CONCLUIDO";
      })
      .forEach((b: any) => {
        const dateToUse = b.completed_at || b.created_at;
        const dateObj = new Date(dateToUse);
        if (dateObj < start || dateObj > end) return; // ignore if outside current month

        const day = String(dateToUse).slice(0, 10);
        const val = Number(b.total_amount || 0);
        const item = map.get(day);
        if (item) item.entradas += val;

        allTrans.push({
          id: b.id,
          desc: b.client_name || "Orçamento",
          amount: val,
          type: "receita",
          date: dateToUse,
        });
      });

    (expenses ?? [])
      .filter((x: any) => x && !x.deleted_at && x.is_deleted !== true)
      .forEach((x: any) => {
        const day = String(x.created_at).slice(0, 10);
        const val = Number(x.amount || 0);
        const item = map.get(day);
        if (item) item.saidas += val;

        allTrans.push({
          id: x.id,
          desc: x.description || "Despesa",
          amount: val,
          type: "despesa",
          date: x.created_at,
        });
      });

    // 2. Build Chart Rows
    let acumulado = 0;
    const out: DayRow[] = [];
    for (const [day, v] of map.entries()) {
      const saldoDia = v.entradas - v.saidas;
      acumulado += saldoDia;
      out.push({ day: day.slice(5), entradas: v.entradas, saidas: v.saidas, saldoDia, acumulado });
    }

    // 3. Deduplicate & Sort Transactions (Receitas first, then Despesas, then by Date)
    const seenTrans = new Set<string>();
    const uniqueTrans = allTrans.filter((t) => {
      const k = `${t.type}-${t.id}`;
      if (seenTrans.has(k)) return false;
      seenTrans.add(k);
      return true;
    });

    uniqueTrans.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === "receita" ? -1 : 1;
      }
      return new Date(b.date).getTime() - new Date(a.date).getTime();
    });

    setRows(out);
    setTransactions(uniqueTrans);
    setPageCache(financeCacheKey, { rows: out, transactions: uniqueTrans });
    setLoading(false);
  };

  const loadDataRef = useRef(loadData);
  loadDataRef.current = loadData;

  useEffect(() => {
    loadData();
  }, [selectedDate, tenantId]);

  useEffect(() => {
    const channel = supabase
      .channel("rt-finance")
      .on("postgres_changes", { event: "*", schema: "public", table: "expenses" }, () => {
        loadDataRef.current();
        pushToast({ type: "info", title: "Financeiro", message: "Atualizado em tempo real" });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "budgets" }, () => {
        loadDataRef.current();
        pushToast({ type: "info", title: "Financeiro", message: "Atualizado em tempo real" });
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [tenantId]);

  useEffect(() => {
    if (!showHistory && !shareData) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (shareData) {
        setShareData(null);
        return;
      }
      if (showHistory) setShowHistory(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showHistory, shareData]);

  const resumo = useMemo(() => {
    const entradas = rows.reduce((a, r) => a + r.entradas, 0);
    const saidas = rows.reduce((a, r) => a + r.saidas, 0);
    const acumulado = rows.length ? rows[rows.length - 1].acumulado : 0;
    return { entradas, saidas, acumulado };
  }, [rows]);

  const handleShare = (customResumo?: any, customTitle?: string, customTransactions?: any[]) => {
    const r = customResumo || resumo;
    const t = customTransactions || transactions;
    const title = customTitle || "Últimos 30 dias";
    
    let text = `📊 *Relatório Financeiro - ${title}*\n\n`;
    text += `💰 *Entradas:* ${CURRENCY_FORMATTER.format(r.entradas)}\n`;
    text += `💸 *Saídas:* ${CURRENCY_FORMATTER.format(r.saidas)}\n`;
    text += `📈 *Saldo:* ${CURRENCY_FORMATTER.format(r.acumulado)}\n\n`;
    
    if (t && t.length > 0) {
      text += `📝 *Movimentações:*\n`;
      // Sort by date descending
      const sorted = [...t].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      
      sorted.forEach((item: any) => {
        const emoji = item.type === "receita" ? "✅" : "❌";
        const date = new Date(item.date).toLocaleDateString("pt-BR");
        text += `${emoji} ${date} - ${item.desc}: ${CURRENCY_FORMATTER.format(item.amount)}\n`;
      });
      text += `\n`;
    }
    
    text += `📱 _Gerado por CardDigital GM_`;
    
    setShareData({ title: `Relatório Financeiro - ${title}`, message: text });
  };

  // ✅ FIX: passar "settings" (não brand), que é o que o pdfService realmente usa
  const handlePDF = async (customTransactions?: any[], customTitle?: string) => {
    if (!financeExportAccess.allowed) {
      setLockModal({
        title: "Exportação DRE em PDF Bloqueada",
        reason: financeExportAccess.reason,
        requiredPlan: financeExportAccess.requiredPlan || "intermediario",
      });
      return;
    }
    try {
      const settings = await fetchSettingsSupabase(tenantId);
      if (!settings) {
        pushToast({ type: "error", title: "Erro", message: "Configurações não encontradas. Salve as configurações primeiro." });
        return;
      }

      const t = customTransactions || transactions;
      const title = customTitle || "Últimos 30 dias";

      const rowsForPdf = t.map((item: any) => ({
        date: item.date,
        type: item.type,
        title: item.desc,
        amount: item.amount,
        status: "Concluído",
        category: item.type === "receita" ? "Receita" : "Despesa",
      }));

      const { generateFinanceReportPdf } = await import("../services/pdfService");
      const blob = await generateFinanceReportPdf({
        rows: rowsForPdf,
        periodLabel: title,
        settings,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `Relatorio_Financeiro_${title.replace(/[^a-zA-Z0-9]/g, "_")}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e: any) {
      console.error(e);
      pushToast({ type: "error", title: "Erro", message: e?.message || "Não foi possível gerar o PDF" });
    }
  };

  const handleSave = async () => {
    if (!financeExportAccess.allowed) {
      setLockModal({
        title: "Fechamento e Histórico Mensal Bloqueados",
        reason: financeExportAccess.reason,
        requiredPlan: financeExportAccess.requiredPlan || "intermediario",
      });
      return;
    }
    try {
      const monthName = selectedDate.toLocaleString("pt-BR", { month: "long" }).toUpperCase();
      const year = selectedDate.getFullYear();
      
      await createFinanceReport({
        tenant_id: tenantId,
        title: `Relatório - ${monthName} / ${year}`,
        month_ref: `${year}-${String(selectedDate.getMonth() + 1).padStart(2, "0")}`,
        period_start: toISODate(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)),
        period_end: toISODate(new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0)),
        totals: resumo,
        items: transactions,
      });
      pushToast({ type: "success", title: "Salvo", message: "Relatório salvo com sucesso!" });
    } catch (e: any) {
      console.error(e);
      pushToast({
        type: "error",
        title: "Aviso",
        message: "Não foi possível salvar o relatório (a tabela pode não existir).",
      });
    }
  };

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const data = await listFinanceReports(tenantId, "active");
      const seenRep = new Set<string>();
      const uniqueReps = (data || []).filter((r: any) => {
        if (!r?.id) return false;
        const k = String(r.id);
        if (seenRep.has(k)) return false;
        seenRep.add(k);
        return true;
      });
      setHistoryReports(uniqueReps);
    } catch (e) {
      console.error(e);
      pushToast({ type: "error", title: "Erro", message: "Não foi possível carregar o histórico." });
    } finally {
      setHistoryLoading(false);
    }
  };

  const openHistory = () => {
    setShowHistory(true);
    loadHistory();
  };

  const handleDeleteReport = async (id: string) => {
    if (!id || !tenantId) {
      pushToast({ type: "error", title: "Erro", message: "ID ou Tenant ausente." });
      return;
    }

    // Primeiro clique: pede confirmação mudando o estado
    if (confirmDeleteId !== id) {
      setConfirmDeleteId(id);
      // Resetar após 4 segundos se não confirmar
      setTimeout(() => {
        setConfirmDeleteId(current => current === id ? null : current);
      }, 4000);
      return;
    }

    // Segundo clique: executa a exclusão
    setConfirmDeleteId(null);
    pushToast({ type: "info", title: "Aguarde", message: "Excluindo do banco de dados..." });
    
    try {
      await deleteFinanceReportForever(id, tenantId);
      pushToast({ type: "success", title: "Sucesso", message: "Relatório removido." });
      await loadHistory();
    } catch (e: any) {
      pushToast({ 
        type: "error", 
        title: "Erro ao excluir", 
        message: e.message || "Erro desconhecido." 
      });
    }
  };

  const receitasList = useMemo(() => transactions.filter((t) => t.type === "receita"), [transactions]);
  const despesasList = useMemo(() => transactions.filter((t) => t.type === "despesa"), [transactions]);

  if (!financialAccess.allowed) {
    return (
      <Page title="Relatórios Financeiros">
        <PlanLockedNotice
          variant="page"
          title="Relatórios Financeiros & DRE Bloqueados"
          reason={financialAccess.reason}
          requiredPlan={financialAccess.requiredPlan || "intermediario"}
          currentPlanName={subscription.planName}
          isExpired={isExpired}
        />
      </Page>
    );
  }

  const monthLabel = selectedDate.toLocaleString("pt-BR", { month: "long", year: "numeric" });

  const chartGridColor = isLightMode ? "rgba(15, 23, 42, 0.09)" : "rgba(255, 255, 255, 0.08)";
  const chartAxisColor = isLightMode ? "#64748B" : "#A1A1AA";
  const chartCursorFill = isLightMode ? "rgba(15, 23, 42, 0.04)" : "rgba(255, 255, 255, 0.04)";
  const chartTooltipStyle: React.CSSProperties = {
    backgroundColor: isLightMode ? "#FFFFFF" : "#111216",
    border: isLightMode ? "1px solid rgba(15, 23, 42, 0.12)" : "1px solid rgba(255, 255, 255, 0.12)",
    borderRadius: "14px",
    color: isLightMode ? "#0F172A" : "#F5F5F7",
    fontSize: 12,
    fontWeight: 600,
    boxShadow: "none",
  };

  return (
    <Page>
      <div className="w-full space-y-6 pb-8 sm:pb-12">
        {/* HERO BANNER FINANCEIRO (PADRONIZADO NO MESMO TAMANHO DO DASHBOARD NO MOBILE) */}
        <section className="gm-enf-hero gm-page-hero relative overflow-hidden">
          <TopBannerBackground slotId="hero_financial" />
          <div className="relative z-10 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5 sm:gap-5 w-full">
            <div className="gm-hero-brand-row flex items-center gap-3 sm:gap-5 min-w-0 pr-7 sm:pr-0">
              <div className="gm-hero-icon-box w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] rounded-[15px] sm:rounded-[18px] flex items-center justify-center shrink-0 overflow-hidden">
                <BannerSlotIcon
                  slotId="hero_financial"
                  fallback={
                    <Wallet size={22} strokeWidth={2.1} className="sm:w-[27px] sm:h-[27px]" />
                  }
                />
              </div>
              <div className="min-w-0 flex-1 flex flex-col items-start justify-center text-left">
                <h1 className="truncate max-w-full">
                  Relatórios Financeiros
                </h1>
                <span className="gm-hero-kicker leading-tight mt-0.5">
                  Gestão Financeira
                </span>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2">
                  <span className="gm-hero-badge-dark inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-extrabold capitalize leading-snug">
                    {monthLabel}
                  </span>
                  <span className="gm-hero-badge-glass inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-bold tabular-nums leading-snug">
                    {transactions.length} {transactions.length === 1 ? "registro" : "registros"}
                  </span>
                </div>
              </div>
            </div>

            {/* Controles de Período + Ações Principais (DESKTOP: dentro do banner) */}
            <div className="hidden md:flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 xl:justify-end">
              {/* Seletor de Mês */}
              <div className="gm-hero-toolbar flex items-center rounded-full p-1 h-11 justify-between sm:justify-start">
                <button
                  type="button"
                  onClick={() => setSelectedDate(new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1))}
                  className="w-9 h-9 rounded-full hover:bg-white/15 transition-colors flex items-center justify-center cursor-pointer shrink-0"
                  title="Mês anterior"
                  aria-label="Mês anterior"
                >
                  <ChevronLeft size={16} />
                </button>
                <div className="px-3 flex items-center gap-2 font-bold text-[13px] min-w-[152px] justify-center">
                  <Calendar size={14} className="shrink-0" />
                  <span className="capitalize truncate">{monthLabel}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedDate(new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 1))}
                  className="w-9 h-9 rounded-full hover:bg-white/15 transition-colors flex items-center justify-center cursor-pointer shrink-0"
                  title="Próximo mês"
                  aria-label="Próximo mês"
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDate(new Date())}
                  className="gm-hero-today-btn ml-1 px-3.5 h-9 rounded-full text-[12px] font-bold transition-all flex items-center justify-center cursor-pointer shrink-0"
                >
                  Hoje
                </button>
              </div>

              {/* Barra de Ações */}
              <div className="grid grid-cols-4 sm:flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleShare(resumo, monthLabel, transactions)}
                  className="gm-hero-secondary-btn h-11 px-3.5 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.97]"
                  title="Compartilhar Relatório"
                >
                  <Share2 size={15} className="shrink-0" />
                  <span className="hidden 2xl:inline">Compartilhar</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePDF(transactions, monthLabel)}
                  className="gm-hero-secondary-btn h-11 px-3.5 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.97]"
                  title="Exportar PDF"
                >
                  <FileText size={15} className="shrink-0" />
                  <span className="hidden sm:inline">PDF</span>
                </button>

                <button
                  type="button"
                  onClick={openHistory}
                  className="gm-hero-secondary-btn h-11 px-3.5 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.97]"
                  title="Histórico de Relatórios"
                >
                  <History size={15} className="shrink-0" />
                  <span className="hidden sm:inline">Histórico</span>
                </button>

                <button
                  type="button"
                  onClick={handleSave}
                  className="gm-primary-solid-btn h-11 px-4 rounded-full font-bold text-[12.5px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0 active:scale-[0.97]"
                  title="Fechar e Salvar Mês"
                >
                  <Save size={15} strokeWidth={2.3} className="shrink-0" />
                  <span className="hidden sm:inline">Salvar mês</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* CONTROLES DE PERÍODO + AÇÕES NO MOBILE: FORA E ABAIXO DO BANNER SUPERIOR */}
        <div className="flex flex-col gap-2.5 md:hidden">
          <div className="gm-bg-glass-card flex items-center justify-between gap-1.5 rounded-[16px] bg-[#111216] border border-[var(--color-border-default)] p-1.5">
            <button
              type="button"
              onClick={() => setSelectedDate(new Date(selectedDate.getFullYear(), selectedDate.getMonth() - 1, 1))}
              className="w-9 h-9 rounded-[11px] bg-white/[0.04] hover:bg-white/[0.08] text-white/80 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Mês anterior"
              aria-label="Mês anterior"
            >
              <ChevronLeft size={16} className="text-white/80" />
            </button>
            <div className="px-2 flex items-center gap-1.5 font-bold text-[13px] text-white min-w-0 justify-center tracking-[-0.01em]">
              <Calendar size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
              <span className="capitalize truncate">{monthLabel}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedDate(new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 1))}
                className="w-9 h-9 rounded-[11px] bg-white/[0.04] hover:bg-white/[0.08] text-white/80 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Próximo mês"
                aria-label="Próximo mês"
              >
                <ChevronRight size={16} className="text-white/80" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(new Date())}
                className="h-9 px-3 rounded-[11px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/35 text-[var(--gm-primary,#FE540B)] text-[11.5px] font-bold flex items-center justify-center cursor-pointer shrink-0"
              >
                Hoje
              </button>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => handleShare(resumo, monthLabel, transactions)}
              className="gm-grid-action-btn gm-fin-mobile-btn gm-fin-mobile-btn--neutral h-[52px] rounded-[14px] bg-[#111216] border border-[var(--color-border-default)] text-white/85 text-[11px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
              title="Compartilhar Relatório"
            >
              <Share2 size={15} className="text-white/75 shrink-0" />
              <span className="leading-none whitespace-nowrap">Enviar</span>
            </button>

            <button
              type="button"
              onClick={() => handlePDF(transactions, monthLabel)}
              className="gm-grid-action-btn gm-fin-mobile-btn gm-fin-mobile-btn--neutral h-[52px] rounded-[14px] bg-[#111216] border border-[var(--color-border-default)] text-white/85 text-[11px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
              title="Exportar PDF"
            >
              <FileText size={15} className="text-white/75 shrink-0" />
              <span className="leading-none whitespace-nowrap">PDF</span>
            </button>

            <button
              type="button"
              onClick={openHistory}
              className="gm-grid-action-btn gm-fin-mobile-btn gm-fin-mobile-btn--neutral h-[52px] rounded-[14px] bg-[#111216] border border-[var(--color-border-default)] text-white/85 text-[11px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
              title="Histórico de Relatórios"
            >
              <History size={15} className="text-white/75 shrink-0" />
              <span className="leading-none whitespace-nowrap">Histórico</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              className="gm-grid-action-btn gm-fin-mobile-btn gm-fin-mobile-btn--primary h-[52px] rounded-[14px] bg-[var(--gm-primary,#FE540B)] text-white text-[11px] font-bold flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
              title="Fechar e Salvar Mês"
            >
              <Save size={15} strokeWidth={2.2} className="text-white shrink-0" />
              <span className="leading-none whitespace-nowrap">Salvar</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className={`${cardBase} p-12 text-center`}>
            <p className="text-[14px] font-medium text-white/60">Carregando dados financeiros...</p>
          </div>
        ) : (
          <>
            {/* SEÇÃO 1: RESUMO DO MÊS — EFEITO CASCATA NO MOBILE */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-3 px-0.5">
                <div className="flex items-center gap-2">
                  <span className="w-[3px] h-4 rounded-full bg-[var(--gm-primary,#FE540B)]" aria-hidden="true" />
                  <h2 className="gm-section-heading text-[15px] sm:text-[16.5px] font-bold text-white tracking-[-0.018em]">
                    Resumo do mês
                  </h2>
                </div>
                <span className="text-[11.5px] sm:text-[12px] font-medium text-white/50 capitalize">{monthLabel}</span>
              </div>

              <div className="gm-fin-cascade-stack grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
                {/* KPI 1: Entradas */}
                <div className={`${cardBase} gm-fin-cascade-card gm-fin-cascade-card--1 p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-4 hover:border-emerald-500/45`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[12px] sm:text-[12.5px] font-semibold text-white/60 block tracking-[-0.01em]">
                        Entradas
                      </span>
                      <div className="text-[clamp(1.5rem,6vw,2rem)] font-extrabold text-emerald-500 dark:text-emerald-400 mt-1.5 tracking-[-0.03em] leading-none tabular-nums">
                        <AnimatedNumber
                          value={resumo.entradas}
                          currency
                          decimals={2}
                          replayKey={`${selectedDate.getFullYear()}-${selectedDate.getMonth()}`}
                        />
                      </div>
                    </div>
                    <div className="gm-fin-kpi-icon gm-fin-kpi-icon--emerald w-10 h-10 sm:w-11 sm:h-11 rounded-[13px] sm:rounded-[14px] bg-emerald-500/12 border border-emerald-500/28 text-emerald-500 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <TrendingUp size={19} className="text-emerald-500 dark:text-emerald-400" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2.5 sm:pt-3 border-t border-white/[0.06] text-[11.5px] sm:text-[12px]">
                    <span className="text-white/50 font-medium">Receitas recebidas</span>
                    <span className="font-semibold text-emerald-500/90 dark:text-emerald-400/90 tabular-nums">
                      {receitasList.length} {receitasList.length === 1 ? "registro" : "registros"}
                    </span>
                  </div>
                </div>

                {/* KPI 2: Saídas */}
                <div className={`${cardBase} gm-fin-cascade-card gm-fin-cascade-card--2 p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-4 hover:border-rose-500/45`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[12px] sm:text-[12.5px] font-semibold text-white/60 block tracking-[-0.01em]">
                        Saídas
                      </span>
                      <div className="text-[clamp(1.5rem,6vw,2rem)] font-extrabold text-rose-500 dark:text-rose-400 mt-1.5 tracking-[-0.03em] leading-none tabular-nums">
                        <AnimatedNumber
                          value={resumo.saidas}
                          currency
                          decimals={2}
                          replayKey={`${selectedDate.getFullYear()}-${selectedDate.getMonth()}`}
                        />
                      </div>
                    </div>
                    <div className="gm-fin-kpi-icon gm-fin-kpi-icon--rose w-10 h-10 sm:w-11 sm:h-11 rounded-[13px] sm:rounded-[14px] bg-rose-500/12 border border-rose-500/28 text-rose-500 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <TrendingDown size={19} className="text-rose-500 dark:text-rose-400" />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2.5 sm:pt-3 border-t border-white/[0.06] text-[11.5px] sm:text-[12px]">
                    <span className="text-white/50 font-medium">Despesas lançadas</span>
                    <span className="font-semibold text-rose-500/90 dark:text-rose-400/90 tabular-nums">
                      {despesasList.length} {despesasList.length === 1 ? "registro" : "registros"}
                    </span>
                  </div>
                </div>

                {/* KPI 3: Saldo Acumulado */}
                <div
                  className={`${cardBase} gm-fin-cascade-card gm-fin-cascade-card--3 p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-4 ${
                    resumo.acumulado >= 0
                      ? "border-[var(--gm-primary,#FE540B)]/30 hover:border-[var(--gm-primary,#FE540B)]/55"
                      : "border-rose-500/30 hover:border-rose-500/55"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="text-[12px] sm:text-[12.5px] font-semibold text-white/65 block tracking-[-0.01em]">
                        Saldo Acumulado
                      </span>
                      <div
                        className={`text-[clamp(1.5rem,6vw,2rem)] font-extrabold mt-1.5 tracking-[-0.03em] leading-none tabular-nums ${
                          resumo.acumulado >= 0
                            ? "text-[var(--gm-primary,#FE540B)]"
                            : "text-rose-500 dark:text-rose-400"
                        }`}
                      >
                        <AnimatedNumber
                          value={resumo.acumulado}
                          currency
                          decimals={2}
                          replayKey={`${selectedDate.getFullYear()}-${selectedDate.getMonth()}`}
                        />
                      </div>
                    </div>
                    <div
                      className={`gm-fin-kpi-icon w-10 h-10 sm:w-11 sm:h-11 rounded-[13px] sm:rounded-[14px] border flex items-center justify-center shrink-0 ${
                        resumo.acumulado >= 0
                          ? "gm-fin-kpi-icon--accent bg-[var(--gm-primary,#FE540B)]/14 border-[var(--gm-primary,#FE540B)]/32 text-[var(--gm-primary,#FE540B)]"
                          : "gm-fin-kpi-icon--rose bg-rose-500/12 border-rose-500/28 text-rose-500 dark:text-rose-400"
                      }`}
                    >
                      <Wallet
                        size={19}
                        className={
                          resumo.acumulado >= 0
                            ? "text-[var(--gm-primary,#FE540B)]"
                            : "text-rose-500 dark:text-rose-400"
                        }
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2.5 sm:pt-3 border-t border-white/[0.06] text-[11.5px] sm:text-[12px]">
                    <span className="text-white/50 font-medium">Resultado líquido</span>
                    <span
                      className={`font-semibold tracking-[-0.01em] ${
                        resumo.acumulado >= 0
                          ? "text-[var(--gm-primary,#FE540B)]"
                          : "text-rose-500 dark:text-rose-400"
                      }`}
                    >
                      {resumo.acumulado >= 0 ? "Saldo positivo" : "Saldo negativo"}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* SEÇÃO 2: GRÁFICOS — EFEITO CASCATA NO MOBILE */}
            <section className="space-y-3">
              <div className="flex items-center gap-2 px-0.5">
                <span className="w-[3px] h-4 rounded-full bg-[var(--gm-primary,#FE540B)]" aria-hidden="true" />
                <h2 className="gm-section-heading text-[15px] sm:text-[16.5px] font-bold text-white tracking-[-0.018em]">
                  Gráficos e evolução
                </h2>
              </div>

              <div className="gm-fin-report-cascade grid grid-cols-1 lg:grid-cols-2 gap-3.5 lg:gap-4">
                {/* Gráfico 1: Fluxo Diário */}
                <div className={`${cardBase} gm-fin-report-card gm-fin-report-card--1 p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-4`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-semibold text-white/48 block">
                        Fluxo diário
                      </span>
                      <h3 className="text-[15.5px] sm:text-[17px] font-bold text-white mt-0.5 tracking-[-0.02em]">
                        Entradas x Saídas
                      </h3>
                    </div>
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-[11px] sm:rounded-[12px] bg-[var(--gm-primary,#FE540B)]/12 border border-[var(--gm-primary,#FE540B)]/25 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                      <BarChart3 size={17} className="text-[var(--gm-primary,#FE540B)]" />
                    </div>
                  </div>
                  <div>
                    <ChartBox height={270}>
                      <SafeResponsive height={270}>
                        <BarChart data={rows} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridColor} />
                          <XAxis dataKey="day" stroke={chartAxisColor} fontSize={11} tickLine={false} axisLine={false} dy={10} />
                          <YAxis
                            stroke={chartAxisColor}
                            fontSize={11}
                            tickLine={false}
                            axisLine={false}
                            width={58}
                            tickFormatter={formatAxisCurrency}
                          />
                          <Tooltip
                            formatter={(val: any) => CURRENCY_FORMATTER.format(Number(val) || 0)}
                            contentStyle={chartTooltipStyle}
                            cursor={{ fill: chartCursorFill }}
                          />
                          <Legend wrapperStyle={{ paddingTop: "14px", fontSize: "12px", fontWeight: 600 }} />
                          <Bar name="Receita" dataKey="entradas" fill="#10B981" radius={[6, 6, 0, 0]} barSize={12} />
                          <Bar name="Despesa" dataKey="saidas" fill="#F43F5E" radius={[6, 6, 0, 0]} barSize={12} />
                        </BarChart>
                      </SafeResponsive>
                    </ChartBox>
                  </div>
                </div>

                {/* Gráfico 2: Evolução do Saldo */}
                <div className={`${cardBase} gm-fin-report-card gm-fin-report-card--2 p-4 sm:p-6 flex flex-col justify-between gap-3.5 sm:gap-4`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-semibold text-white/48 block">
                        Evolução mensal
                      </span>
                      <h3 className="text-[15.5px] sm:text-[17px] font-bold text-white mt-0.5 tracking-[-0.02em]">
                        Saldo Acumulado
                      </h3>
                    </div>
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-[11px] sm:rounded-[12px] bg-[var(--gm-primary,#FE540B)]/12 border border-[var(--gm-primary,#FE540B)]/25 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                      <TrendingUp size={17} className="text-[var(--gm-primary,#FE540B)]" />
                    </div>
                  </div>
                  <div>
                    <ChartBox height={270}>
                      <SafeResponsive height={270}>
                        <LineChart data={rows} margin={{ top: 8, right: 10, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={chartGridColor} />
                          <XAxis dataKey="day" stroke={chartAxisColor} fontSize={11} tickLine={false} axisLine={false} dy={10} />
                          <YAxis
                            stroke={chartAxisColor}
                            fontSize={11}
                            tickLine={false}
                            axisLine={false}
                            width={62}
                            tickFormatter={formatAxisCurrency}
                          />
                          <Tooltip
                            formatter={(val: any) => CURRENCY_FORMATTER.format(Number(val) || 0)}
                            contentStyle={chartTooltipStyle}
                          />
                          <Legend wrapperStyle={{ paddingTop: "14px", fontSize: "12px", fontWeight: 600 }} />
                          <Line
                            name="Saldo"
                            type="monotone"
                            dataKey="acumulado"
                            stroke="var(--gm-primary, #FE540B)"
                            strokeWidth={3}
                            dot={false}
                            activeDot={{ r: 6, fill: "var(--gm-primary, #FE540B)", strokeWidth: 0 }}
                          />
                        </LineChart>
                      </SafeResponsive>
                    </ChartBox>
                  </div>
                </div>
              </div>
            </section>

            {/* SEÇÃO 3: EXTRATO DETALHADO */}
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2">
                  <span className="w-[3px] h-4 rounded-full bg-[var(--gm-primary,#FE540B)]" aria-hidden="true" />
                  <h2 className="gm-section-heading text-[15px] sm:text-[16.5px] font-bold text-white tracking-[-0.018em]">
                    Extrato detalhado
                  </h2>
                </div>
                <span className="text-[11.5px] font-semibold text-white/50 tabular-nums">
                  {transactions.length} {transactions.length === 1 ? "registro" : "registros"}
                </span>
              </div>

              <div className={`${cardBase} gm-fin-statement-card`}>
                {/* Header do Extrato */}
                <div className="px-4 sm:px-6 py-3.5 sm:py-5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5">
                  <div>
                    <h3 className="text-[15.5px] sm:text-[17.5px] font-bold text-white tracking-[-0.015em]">
                      Relatório Detalhado
                    </h3>
                    <p className="text-[12px] text-white/50 mt-0.5 capitalize">
                      Movimentações de {monthLabel}
                    </p>
                  </div>
                  <div className="hidden sm:inline-flex px-3.5 py-1.5 rounded-full border border-[var(--gm-primary,#FE540B)]/28 text-[var(--gm-primary,#FE540B)] text-[12px] font-bold bg-[var(--gm-primary,#FE540B)]/10 items-center gap-1.5 tabular-nums">
                    <FileText size={14} className="text-[var(--gm-primary,#FE540B)]" />
                    <span>
                      {transactions.length} {transactions.length === 1 ? "registro" : "registros"}
                    </span>
                  </div>
                </div>

                {/* Lista de Lançamentos */}
                <div className="overflow-x-auto">
                  {transactions.length === 0 ? (
                    <div className="text-center py-10 px-5 text-[13.5px] text-white/50">
                      Sem movimentações registradas em {monthLabel}.
                    </div>
                  ) : (
                    <div className="text-sm">
                      <div className="grid grid-cols-[84px_minmax(0,1fr)_auto] sm:grid-cols-[120px_minmax(0,1fr)_auto] gap-2.5 sm:gap-4 px-4 sm:px-6 py-2.5 sm:py-3 border-b border-white/[0.08] font-semibold text-[11px] uppercase text-white/50 tracking-[0.06em] bg-[#16171E]">
                        <div>Data</div>
                        <div>Descrição</div>
                        <div className="text-right">Valor</div>
                      </div>

                      <div>
                        {/* RECEITAS */}
                        {receitasList.length > 0 && (
                          <div>
                            <div className="px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2 border-b border-white/[0.06] bg-emerald-500/10 text-emerald-500 dark:text-emerald-400 font-bold text-[11.5px] uppercase tracking-[0.08em]">
                              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0" />
                                <span className="truncate">Ganhos / Receitas</span>
                              </span>
                              <span className="tabular-nums shrink-0">{CURRENCY_FORMATTER.format(resumo.entradas)}</span>
                            </div>
                            {receitasList.map((t, idx) => (
                              <div
                                key={`rec-${t.id}-${idx}`}
                                className="grid grid-cols-[84px_minmax(0,1fr)_auto] sm:grid-cols-[120px_minmax(0,1fr)_auto] gap-2.5 sm:gap-4 px-4 sm:px-6 py-3.5 border-b border-white/[0.06] hover:bg-white/[0.03] transition-colors items-center"
                              >
                                <div className="text-white/55 text-[12px] sm:text-[12.5px] font-medium tabular-nums whitespace-nowrap">
                                  {new Date(t.date).toLocaleDateString("pt-BR")}
                                </div>
                                <div className="font-semibold text-white/90 text-[13px] sm:text-[14px] min-w-0 truncate">{t.desc}</div>
                                <div className="text-right font-bold text-[13px] sm:text-[14px] text-emerald-500 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                                  + {CURRENCY_FORMATTER.format(t.amount)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* DESPESAS */}
                        {despesasList.length > 0 && (
                          <div>
                            <div className="px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2 border-b border-white/[0.06] bg-rose-500/10 text-rose-500 dark:text-rose-400 font-bold text-[11.5px] uppercase tracking-[0.08em]">
                              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                                <span className="w-2 h-2 rounded-full bg-rose-500 dark:bg-rose-400 shrink-0" />
                                <span className="truncate">Despesas / Saídas</span>
                              </span>
                              <span className="tabular-nums shrink-0">{CURRENCY_FORMATTER.format(resumo.saidas)}</span>
                            </div>
                            {despesasList.map((t, idx) => (
                              <div
                                key={`desp-${t.id}-${idx}`}
                                className="grid grid-cols-[84px_minmax(0,1fr)_auto] sm:grid-cols-[120px_minmax(0,1fr)_auto] gap-2.5 sm:gap-4 px-4 sm:px-6 py-3.5 border-b border-white/[0.06] hover:bg-white/[0.03] transition-colors items-center"
                              >
                                <div className="text-white/55 text-[12px] sm:text-[12.5px] font-medium tabular-nums whitespace-nowrap">
                                  {new Date(t.date).toLocaleDateString("pt-BR")}
                                </div>
                                <div className="font-semibold text-white/90 text-[13px] sm:text-[14px] min-w-0 truncate">{t.desc}</div>
                                <div className="text-right font-bold text-[13px] sm:text-[14px] text-rose-500 dark:text-rose-400 tabular-nums whitespace-nowrap">
                                  - {CURRENCY_FORMATTER.format(t.amount)}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Rodapé de Totais Simétrico */}
                <div className="px-5 sm:px-6 py-5 border-t border-white/[0.08] bg-[#16171E]">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-[16px] border border-white/[0.07] bg-[#111216]">
                      <span className="text-[12.5px] font-semibold text-white/60">Total de Ganhos</span>
                      <span className="text-[15.5px] font-extrabold text-emerald-500 dark:text-emerald-400 tabular-nums">
                        {CURRENCY_FORMATTER.format(resumo.entradas)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-[16px] border border-white/[0.07] bg-[#111216]">
                      <span className="text-[12.5px] font-semibold text-white/60">Total de Despesas</span>
                      <span className="text-[15.5px] font-extrabold text-rose-500 dark:text-rose-400 tabular-nums">
                        {CURRENCY_FORMATTER.format(resumo.saidas)}
                      </span>
                    </div>

                    <div
                      className={`flex items-center justify-between gap-3 px-4 py-3 rounded-[16px] border ${
                        resumo.acumulado >= 0
                          ? "border-[var(--gm-primary,#FE540B)]/35 bg-[var(--gm-primary,#FE540B)]/10"
                          : "border-rose-500/35 bg-rose-500/10"
                      }`}
                    >
                      <span className="text-[12.5px] font-bold text-white/85">Total Líquido</span>
                      <span
                        className={`text-[17px] font-extrabold tabular-nums ${
                          resumo.acumulado >= 0
                            ? "text-[var(--gm-primary,#FE540B)]"
                            : "text-rose-500 dark:text-rose-400"
                        }`}
                      >
                        {CURRENCY_FORMATTER.format(resumo.acumulado)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </>
        )}
      </div>

      {/* Modal Histórico */}
      {showHistory && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShowHistory(false)}
        >
          <div
            className="gm-modal w-full max-w-2xl rounded-[24px] border border-white/[0.10] bg-[#131419] flex flex-col max-h-[88vh] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.08] bg-[#111216]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/30 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                  <History size={18} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[18px] sm:text-[20px] font-extrabold text-white tracking-[-0.02em] truncate">
                    Histórico de Relatórios
                  </h2>
                  <p className="text-[12px] text-white/55">Fechamentos mensais salvos na nuvem</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowHistory(false)}
                className="w-9 h-9 rounded-full bg-[#181920] border border-white/[0.10] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center justify-center transition-colors text-white/65 hover:text-white cursor-pointer shrink-0"
                aria-label="Fechar histórico"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto flex-1">
              {historyLoading ? (
                <div className="text-center text-white/55 py-10 text-[14px]">Carregando histórico...</div>
              ) : historyReports.length === 0 ? (
                <div className="text-center text-white/55 py-10 text-[14px]">
                  Nenhum relatório salvo encontrado.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {historyReports.map((rep, idx) => {
                    const acc = Number(rep.totals?.acumulado || 0);
                    return (
                      <div
                        key={`${rep.id}-${idx}`}
                        className="p-4 sm:p-5 rounded-[18px] border border-white/[0.08] bg-[#16171E] flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0">
                          <h4 className="font-bold text-[16px] text-white capitalize truncate">{rep.title}</h4>
                          <p className="text-[12px] text-white/55 mt-0.5 tabular-nums">
                            Salvo em {new Date(rep.created_at).toLocaleDateString("pt-BR")} às{" "}
                            {new Date(rep.created_at).toLocaleTimeString("pt-BR", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </p>
                          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 text-[12.5px] font-bold tabular-nums">
                            <span className="text-emerald-500 dark:text-emerald-400">
                              Entradas: {CURRENCY_FORMATTER.format(rep.totals?.entradas || 0)}
                            </span>
                            <span className="text-rose-500 dark:text-rose-400">
                              Saídas: {CURRENCY_FORMATTER.format(rep.totals?.saidas || 0)}
                            </span>
                            <span
                              className={
                                acc >= 0
                                  ? "text-[var(--gm-primary,#FE540B)]"
                                  : "text-rose-500 dark:text-rose-400"
                              }
                            >
                              Saldo: {CURRENCY_FORMATTER.format(acc)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleShare(rep.totals, rep.title, rep.items)}
                            className={listBtnClass("orange")}
                            title="Compartilhar Relatório"
                          >
                            <Share2 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePDF(rep.items, rep.title)}
                            className={listBtnClass("orange")}
                            title="Baixar PDF"
                          >
                            <Download size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteReport(rep.id);
                            }}
                            className={
                              confirmDeleteId === rep.id
                                ? "h-10 px-4 rounded-[12px] bg-rose-600 hover:bg-rose-700 text-white font-bold text-[12px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                : listBtnClass("red")
                            }
                            title={
                              confirmDeleteId === rep.id
                                ? "Clique novamente para confirmar"
                                : "Excluir Relatório"
                            }
                          >
                            <Trash2 size={16} />
                            {confirmDeleteId === rep.id && <span>Confirmar?</span>}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Compartilhamento */}
      {shareData && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShareData(null)}
        >
          <div
            className="gm-modal w-full max-w-md rounded-[24px] border border-white/[0.10] bg-[#131419] overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 border-b border-white/[0.08] bg-[#111216] flex justify-between items-center gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/30 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                  <Share2 size={17} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[17px] font-extrabold text-white tracking-[-0.02em] truncate">
                    Compartilhar Relatório
                  </h3>
                  <p className="text-[12px] text-white/55 truncate capitalize">{shareData.title}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareData(null)}
                className="w-9 h-9 rounded-full bg-[#181920] border border-white/[0.10] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center justify-center transition-colors text-white/65 hover:text-white cursor-pointer shrink-0"
                aria-label="Fechar compartilhamento"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  openWhatsapp("", shareData.message);
                  setShareData(null);
                }}
                className="w-full p-3.5 rounded-[16px] border border-white/[0.08] bg-[#16171E] hover:border-emerald-500/50 flex items-center gap-3.5 transition-all text-left cursor-pointer"
              >
                <div className="w-10 h-10 rounded-[12px] bg-emerald-500/12 border border-emerald-500/25 flex items-center justify-center shrink-0">
                  <WhatsAppIcon size={20} className="text-emerald-500 dark:text-emerald-400" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[14px] text-emerald-500 dark:text-emerald-400 leading-tight">
                    WhatsApp
                  </p>
                  <p className="text-[12px] text-white/55 leading-tight mt-0.5">
                    Enviar resumo diretamente para um contato
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  window.open(
                    `mailto:?subject=${encodeURIComponent(shareData.title)}&body=${encodeURIComponent(
                      shareData.message
                    )}`,
                    "_blank"
                  );
                  setShareData(null);
                }}
                className="w-full p-3.5 rounded-[16px] border border-white/[0.08] bg-[#16171E] hover:border-[var(--gm-primary,#FE540B)]/50 flex items-center gap-3.5 transition-all text-left cursor-pointer"
              >
                <div className="w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/12 border border-[var(--gm-primary,#FE540B)]/25 flex items-center justify-center shrink-0">
                  <Mail size={19} className="text-[var(--gm-primary,#FE540B)]" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[14px] text-[var(--gm-primary,#FE540B)] leading-tight">
                    E-mail
                  </p>
                  <p className="text-[12px] text-white/55 leading-tight mt-0.5">
                    Enviar por correio eletrônico
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(shareData.message);
                  pushToast({
                    type: "success",
                    title: "Copiado",
                    message: "Texto copiado para a área de transferência!",
                  });
                  setShareData(null);
                }}
                className="w-full p-3.5 rounded-[16px] border border-white/[0.08] bg-[#16171E] hover:border-white/25 flex items-center gap-3.5 transition-all text-left cursor-pointer"
              >
                <div className="w-10 h-10 rounded-[12px] bg-white/[0.06] border border-white/[0.10] flex items-center justify-center shrink-0">
                  <Copy size={18} className="text-white/80" />
                </div>
                <div className="min-w-0">
                  <p className="font-bold text-[14px] text-white leading-tight">Copiar Texto</p>
                  <p className="text-[12px] text-white/55 leading-tight mt-0.5">
                    Copiar para a área de transferência
                  </p>
                </div>
              </button>

              {navigator.share && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.share({
                        title: shareData.title,
                        text: shareData.message,
                      });
                      setShareData(null);
                    } catch (e) {
                      console.warn("Share failed", e);
                    }
                  }}
                  className="w-full p-3.5 rounded-[16px] border border-white/[0.08] bg-[#16171E] hover:border-[var(--gm-primary,#FE540B)]/50 flex items-center gap-3.5 transition-all text-left cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/12 border border-[var(--gm-primary,#FE540B)]/25 flex items-center justify-center shrink-0">
                    <Share2 size={18} className="text-[var(--gm-primary,#FE540B)]" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-[14px] text-[var(--gm-primary,#FE540B)] leading-tight">
                      Mais Opções
                    </p>
                    <p className="text-[12px] text-white/55 leading-tight mt-0.5">
                      Menu de compartilhamento do sistema
                    </p>
                  </div>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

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