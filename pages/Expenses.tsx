import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { Page } from "../components/ui/Page";
import { supabase } from "../lib/supabase";
import { softDelete as softDeleteApi, restore as restoreApi } from "../lib/trash";
import { getPageCache, setPageCache } from "../lib/pageDataCache";
import {
  Plus,
  Trash2,
  Pencil,
  Calendar,
  Check,
  Clock,
  X,
  Save,
  RotateCcw,
  Share2,
  Copy,
  CheckCircle2,
  Repeat,
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListFilter,
  Receipt,
  Search,
  AlertCircle,
  ExternalLink,
} from "lucide-react";
import { GlassDatePicker } from "../components/ui/GlassDatePicker";
import { GlassTimePicker } from "../components/ui/GlassTimePicker";
import { WhatsAppIcon } from "../components/ui/WhatsAppIcon";
import { addAlarmsForBudget, removeAlarmsForBudget } from "../lib/alarmSystem";
import { useAuth } from "../store/AuthContext";
import { broadcastAppNotification } from "../lib/syncHub";
import { motion, AnimatePresence } from "motion/react";
import { AnimatedNumber } from "../components/ui/AnimatedNumber";
import { usePlanAccess } from "../hooks/usePlanAccess";
import PlanLockedNotice from "../components/plans/PlanLockedNotice";
import { PlanId } from "../lib/subscriptionPlans";
import { BannerSlotIcon, TopBannerBackground } from "../components/banners/GlobalBannerOverlay";
import { pushToast } from "../store/toast";

const CURRENCY_FORMATTER = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const MONTHS_LIST = [
  { value: "01", name: "Janeiro", short: "Jan" },
  { value: "02", name: "Fevereiro", short: "Fev" },
  { value: "03", name: "Março", short: "Mar" },
  { value: "04", name: "Abril", short: "Abr" },
  { value: "05", name: "Maio", short: "Mai" },
  { value: "06", name: "Junho", short: "Jun" },
  { value: "07", name: "Julho", short: "Jul" },
  { value: "08", name: "Agosto", short: "Ago" },
  { value: "09", name: "Setembro", short: "Set" },
  { value: "10", name: "Outubro", short: "Out" },
  { value: "11", name: "Novembro", short: "Nov" },
  { value: "12", name: "Dezembro", short: "Dez" },
];

const cardBase =
  "gm-bg-glass-card relative rounded-[24px] border border-white/[0.08] bg-[#131419] text-[#F5F5F7] shadow-[0_12px_30px_rgba(0,0,0,0.28)] overflow-hidden transition-all";

const listBtnClass = (tone: "neutral" | "green" | "red" | "orange" = "neutral") => {
  const base =
    "w-10 h-10 flex items-center justify-center shrink-0 rounded-[12px] transition-all duration-150 border border-white/[0.08] bg-[#16171E] hover:bg-[#1E2029] cursor-pointer active:scale-95";
  if (tone === "orange") {
    return `${base} text-[var(--gm-primary,#FE540B)] hover:border-[var(--gm-primary,#FE540B)]/55 hover:text-[var(--gm-accent,#FF7A38)]`;
  }
  if (tone === "green") {
    return `${base} text-emerald-400 border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/20 hover:border-emerald-400/60 hover:text-emerald-300`;
  }
  if (tone === "red") {
    return `${base} text-rose-400 hover:border-rose-500/55 hover:bg-rose-500/15 hover:text-rose-300`;
  }
  return `${base} text-[#A1A1AA] hover:border-white/25 hover:text-white`;
};

const fieldInputClass =
  "w-full h-11 rounded-[14px] bg-[#0E0F14] border border-white/[0.10] focus:border-[var(--gm-primary,#FE540B)] px-4 text-[14px] text-white font-medium outline-none transition-colors placeholder:text-white/35";

type ExpenseRow = {
  id: string;
  description: string;
  amount: number;
  due_date: string | null;
  paid: boolean;
  deleted_at?: string | null;
  created_at?: string;
  tenant_id?: string | null;
  user_id?: string | null;
  is_recurring?: boolean | null;
  reminder_time?: string | null;
};

type ExpenseUI = {
  id: string;
  description: string;
  amount: number;
  dueDate: string; // YYYY-MM-DD
  paid: boolean;
  deleted_at?: string | null;
  isRecurring?: boolean;
  reminderTime?: string;
  reminderDate?: string;
};

function isMissingColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || "").toUpperCase();
  const msg = (
    String(error.message || "") +
    " " +
    String(error.details || "") +
    " " +
    String(error.hint || "")
  ).toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    code === "PGRST100" ||
    msg.includes("could not find") ||
    msg.includes("schema cache") ||
    msg.includes("is_recurring") ||
    msg.includes("reminder_time") ||
    msg.includes("column")
  );
}

const EXPENSE_LOCAL_META_KEY = "gm_expenses_local_meta_v1";

function getExpenseLocalMeta(): Record<
  string,
  { isRecurring?: boolean; reminderTime?: string; reminderDate?: string }
> {
  try {
    const raw = localStorage.getItem(EXPENSE_LOCAL_META_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveExpenseLocalMeta(
  id: string,
  meta: { isRecurring?: boolean; reminderTime?: string; reminderDate?: string }
) {
  try {
    const current = getExpenseLocalMeta();
    current[id] = { ...current[id], ...meta };
    localStorage.setItem(EXPENSE_LOCAL_META_KEY, JSON.stringify(current));
  } catch {}
}

function monthRange(monthYYYYMM: string) {
  const [yStr, mStr] = monthYYYYMM.split("-");
  const y = Number(yStr);
  const m = Number(mStr);

  const start = new Date(y, m - 1, 1);
  const next = new Date(y, m, 1);

  const toISO = (d: Date) => {
    const yy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yy}-${mm}-${dd}`;
  };

  return { startISO: toISO(start), nextISO: toISO(next) };
}

function formatDueDateBR(isoDate?: string) {
  if (!isoDate) return "Sem data";
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function Expenses() {
  const { tenantId } = useAuth();
  const { subscription, canAccess, checkQuota, isExpired } = usePlanAccess();
  const expensesAccess = canAccess("expenses");
  const recurringAccess = canAccess("expenses_recurring");
  const location = useLocation();

  const [month, setMonth] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });

  const [showMonthModal, setShowMonthModal] = useState(false);
  const [pickerYear, setPickerYear] = useState(() => new Date().getFullYear());

  const [tab, setTab] = useState<"active" | "recurring" | "trash">("active");
  const expensesCacheKey = `expenses:${tenantId || "anon"}:${month}:${tab}`;
  const [expenses, setExpenses] = useState<ExpenseUI[]>(
    () => getPageCache<ExpenseUI[]>(expensesCacheKey) ?? []
  );
  const [loading, setLoading] = useState(() => !getPageCache<ExpenseUI[]>(expensesCacheKey));
  const [lockModal, setLockModal] = useState<{
    title: string;
    reason?: string;
    requiredPlan?: PlanId;
  } | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "pending">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const [expandedRowId, setExpandedRowId] = useState<string | null>(null);

  const [showEditModal, setShowEditModal] = useState(false);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);

  const [editDesc, setEditDesc] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editPaid, setEditPaid] = useState(false);
  const [editIsRecurring, setEditIsRecurring] = useState(false);
  const [editReminderEnabled, setEditReminderEnabled] = useState(false);
  const [editReminderDate, setEditReminderDate] = useState("");
  const [editReminderTime, setEditReminderTime] = useState("");
  const [isSavingInline, setIsSavingInline] = useState(false);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newDesc, setNewDesc] = useState("");
  const [newAmount, setNewAmount] = useState("");
  const [newDueDate, setNewDueDate] = useState(new Date().toISOString().split("T")[0]);
  const [newPaid, setNewPaid] = useState(false);
  const [newIsRecurring, setNewIsRecurring] = useState(false);
  const [newReminderEnabled, setNewReminderEnabled] = useState(false);
  const [newReminderDate, setNewReminderDate] = useState("");
  const [newReminderTime, setNewReminderTime] = useState("09:00");
  const [isCreating, setIsCreating] = useState(false);

  const [showShareModal, setShowShareModal] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const notify = (
    message: string,
    type: "success" | "info" | "error" = "success",
    title = "Despesas"
  ) => {
    pushToast({ type, title, message, ttl: 2800 });
  };

  useEffect(() => {
    const anyModal =
      showEditModal || showNewModal || showShareModal || !!deleteConfirmId || showMonthModal;
    if (!anyModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showEditModal) setShowEditModal(false);
        else if (showNewModal) setShowNewModal(false);
        else if (showShareModal) setShowShareModal(false);
        else if (deleteConfirmId) setDeleteConfirmId(null);
        else if (showMonthModal) setShowMonthModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showEditModal, showNewModal, showShareModal, deleteConfirmId, showMonthModal]);

  useEffect(() => {
    const hashQuery = window.location.hash.includes("?")
      ? window.location.hash.split("?")[1]
      : "";
    const params = new URLSearchParams(location.search || window.location.search || hashQuery);
    const id = params.get("id");
    if (id) {
      supabase
        .from("expenses")
        .select("due_date, deleted_at")
        .eq("id", id)
        .maybeSingle()
        .then(({ data }) => {
          if (data) {
            setTab(data.deleted_at ? "trash" : "active");
            if (data.due_date) {
              const parts = data.due_date.split("-");
              if (parts.length >= 2) {
                setMonth(`${parts[0]}-${parts[1]}`);
              }
            }
            setExpandedRowId(id);
          }
        });
    }
  }, [location.search]);

  async function loadExpenses() {
    const cached = getPageCache<ExpenseUI[]>(expensesCacheKey);
    if (cached) {
      setExpenses(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const { startISO, nextISO } = monthRange(month);

      let q = supabase.from("expenses").select("*").order("due_date", { ascending: false });

      if (tab === "active") {
        q = q.is("deleted_at", null).gte("due_date", startISO).lt("due_date", nextISO);
      } else if (tab === "trash") {
        q = q.not("deleted_at", "is", null).gte("due_date", startISO).lt("due_date", nextISO);
      } else if (tab === "recurring") {
        q = q.is("deleted_at", null).eq("is_recurring", true);
      }

      let data: any[] | null = null;
      try {
        const res = await q;
        if (res.error) throw res.error;
        data = res.data;
      } catch (err: any) {
        if (isMissingColumnError(err)) {
          console.warn(
            "[Expenses] Column missing in loadExpenses, applying fallback query:",
            err.message
          );
          let fallbackQ = supabase
            .from("expenses")
            .select("*")
            .order("due_date", { ascending: false });
          if (tab === "active") {
            fallbackQ = fallbackQ
              .is("deleted_at", null)
              .gte("due_date", startISO)
              .lt("due_date", nextISO);
          } else if (tab === "trash") {
            fallbackQ = fallbackQ
              .not("deleted_at", "is", null)
              .gte("due_date", startISO)
              .lt("due_date", nextISO);
          } else if (tab === "recurring") {
            fallbackQ = fallbackQ.is("deleted_at", null);
          }
          const fbRes = await fallbackQ;
          if (fbRes.error) {
            const plainRes = await supabase.from("expenses").select("*");
            data = plainRes.data;
          } else {
            data = fbRes.data;
          }
        } else {
          throw err;
        }
      }

      const localMeta = getExpenseLocalMeta();

      let rows: ExpenseUI[] = ((data as ExpenseRow[]) || []).map((r) => {
        let rDate = "";
        let rTime = "";
        if (r.reminder_time) {
          if (r.reminder_time.includes(" ")) {
            const parts = r.reminder_time.split(" ");
            rDate = parts[0] || "";
            rTime = parts[1] || "";
          } else {
            rTime = r.reminder_time;
          }
        }

        const meta = localMeta[r.id];
        const isRec =
          r.is_recurring !== undefined && r.is_recurring !== null
            ? !!r.is_recurring
            : meta?.isRecurring ?? false;

        return {
          id: r.id,
          description: r.description,
          amount: Number(r.amount) || 0,
          dueDate: r.due_date ? String(r.due_date) : "",
          paid: !!r.paid,
          deleted_at: r.deleted_at ?? null,
          isRecurring: isRec,
          reminderTime: rTime || meta?.reminderTime || "",
          reminderDate: rDate || meta?.reminderDate || "",
        };
      });

      if (tab === "recurring") {
        rows = rows.filter((r) => r.isRecurring);
      }

      setExpenses(rows);
      setPageCache(expensesCacheKey, rows);
    } catch (e) {
      console.error("Error loading expenses:", e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadExpenses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, tab]);

  const paidItems = useMemo(() => expenses.filter((e) => e.paid), [expenses]);
  const pendingItems = useMemo(() => expenses.filter((e) => !e.paid), [expenses]);
  const recurringCount = useMemo(() => expenses.filter((e) => e.isRecurring).length, [expenses]);

  const totalPago = useMemo(
    () => paidItems.reduce((a, b) => a + (Number(b.amount) || 0), 0),
    [paidItems]
  );

  const totalPendente = useMemo(
    () => pendingItems.reduce((a, b) => a + (Number(b.amount) || 0), 0),
    [pendingItems]
  );

  const totalGeral = useMemo(
    () => expenses.reduce((a, b) => a + (Number(b.amount) || 0), 0),
    [expenses]
  );

  const paidPercent = useMemo(() => {
    if (totalGeral <= 0) return 0;
    return Math.round((totalPago / totalGeral) * 100);
  }, [totalPago, totalGeral]);

  const visibleExpenses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return expenses.filter((item) => {
      if (statusFilter === "paid" && !item.paid) return false;
      if (statusFilter === "pending" && item.paid) return false;
      if (q && !item.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [expenses, statusFilter, searchQuery]);

  const monthFormatted = useMemo(() => {
    try {
      const [year, m] = month.split("-");
      const date = new Date(Number(year), Number(m) - 1, 1);
      return date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    } catch {
      return month;
    }
  }, [month]);

  const openMonthPicker = () => {
    const [yearStr] = month.split("-");
    setPickerYear(Number(yearStr) || new Date().getFullYear());
    setShowMonthModal(true);
  };

  const handleSelectTodayMonth = () => {
    const d = new Date();
    const currentMonthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    setPickerYear(d.getFullYear());
    setMonth(currentMonthKey);
    notify("Mês atual selecionado.", "info");
  };

  const handlePrevMonth = () => {
    try {
      const [yearStr, monthStr] = month.split("-");
      let y = Number(yearStr);
      let m = Number(monthStr) - 1;
      if (m < 1) {
        m = 12;
        y -= 1;
      }
      setMonth(`${y}-${String(m).padStart(2, "0")}`);
    } catch {}
  };

  const handleNextMonth = () => {
    try {
      const [yearStr, monthStr] = month.split("-");
      let y = Number(yearStr);
      let m = Number(monthStr) + 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
      setMonth(`${y}-${String(m).padStart(2, "0")}`);
    } catch {}
  };

  const handleOpenEditModal = (ex: ExpenseUI, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingExpenseId(ex.id);
    setEditDesc(ex.description);
    setEditAmount(String(ex.amount));
    setEditDueDate(ex.dueDate);
    setEditPaid(ex.paid);
    setEditIsRecurring(!!ex.isRecurring);
    setEditReminderEnabled(!!(ex.reminderTime || ex.reminderDate));
    setEditReminderDate(ex.reminderDate || ex.dueDate || "");
    setEditReminderTime(ex.reminderTime || "09:00");
    setShowEditModal(true);
  };

  const handleToggleExpand = (ex: ExpenseUI) => {
    if (expandedRowId === ex.id) {
      setExpandedRowId(null);
    } else {
      setExpandedRowId(ex.id);
      setEditDesc(ex.description);
      setEditAmount(String(ex.amount));
      setEditDueDate(ex.dueDate);
      setEditPaid(ex.paid);
      setEditIsRecurring(!!ex.isRecurring);
      setEditReminderEnabled(!!(ex.reminderTime || ex.reminderDate));
      setEditReminderDate(ex.reminderDate || ex.dueDate || "");
      setEditReminderTime(ex.reminderTime || "09:00");
    }
  };

  const handleTogglePaid = async (ex: ExpenseUI, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextPaid = !ex.paid;
    setExpenses((prev) =>
      prev.map((item) => (item.id === ex.id ? { ...item, paid: nextPaid } : item))
    );

    try {
      await supabase.from("expenses").update({ paid: nextPaid }).eq("id", ex.id);
      notify(
        nextPaid ? "Despesa marcada como paga." : "Despesa marcada como pendente.",
        nextPaid ? "success" : "info"
      );
    } catch (err) {
      console.error(err);
      loadExpenses();
    }
  };

  const handleSaveInline = async (id: string) => {
    if (!editDesc.trim() || !editDueDate) {
      notify("Preencha a descrição e a data de vencimento.", "error");
      return;
    }

    setIsSavingInline(true);
    const numAmount = Number(String(editAmount).replace(",", ".") || 0);

    let reminderStr: string | null = null;
    if (editReminderEnabled && editReminderTime) {
      reminderStr = editReminderDate ? `${editReminderDate} ${editReminderTime}` : editReminderTime;
    }

    const payload: any = {
      description: editDesc.trim(),
      amount: numAmount,
      due_date: editDueDate,
      paid: editPaid,
      is_recurring: editIsRecurring,
      reminder_time: reminderStr,
    };

    try {
      let { error } = await supabase.from("expenses").update(payload).eq("id", id);
      if (error && isMissingColumnError(error)) {
        console.warn(
          "[Expenses] Missing column on update, retrying with fallbackPayload:",
          error.message
        );
        const { is_recurring, reminder_time, ...fallbackPayload } = payload;
        const res = await supabase.from("expenses").update(fallbackPayload).eq("id", id);
        if (res.error) throw res.error;
      } else if (error) {
        throw error;
      }

      saveExpenseLocalMeta(id, {
        isRecurring: editIsRecurring,
        reminderDate: editReminderEnabled ? editReminderDate : "",
        reminderTime: editReminderEnabled ? editReminderTime : "",
      });

      if (editReminderEnabled && editReminderTime) {
        addAlarmsForBudget(
          id,
          editDesc.trim(),
          [editReminderTime],
          "EXPENSE",
          undefined,
          editReminderDate || editDueDate
        );
      } else {
        removeAlarmsForBudget(id);
      }

      setExpenses((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                description: editDesc.trim(),
                amount: numAmount,
                dueDate: editDueDate,
                paid: editPaid,
                isRecurring: editIsRecurring,
                reminderDate: editReminderEnabled ? editReminderDate : "",
                reminderTime: editReminderEnabled ? editReminderTime : "",
              }
            : item
        )
      );

      setExpandedRowId(null);
      setShowEditModal(false);
      setEditingExpenseId(null);
      notify("Despesa atualizada com sucesso.");
    } catch (err: any) {
      notify(err?.message || "Erro ao salvar alterações.", "error");
    } finally {
      setIsSavingInline(false);
    }
  };

  const handleSaveExpense = handleSaveInline;

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDesc.trim() || !newDueDate) {
      notify("Preencha a descrição e a data de vencimento.", "error");
      return;
    }

    setIsCreating(true);
    const numAmount = Number(String(newAmount).replace(",", ".") || 0);
    let reminderStr: string | null = null;
    if (newReminderEnabled && newReminderTime) {
      reminderStr = newReminderDate ? `${newReminderDate} ${newReminderTime}` : newReminderTime;
    }

    const payload: any = {
      description: newDesc.trim(),
      amount: numAmount,
      due_date: newDueDate,
      paid: newPaid,
      is_recurring: newIsRecurring,
      reminder_time: reminderStr,
    };
    if (tenantId) {
      payload.tenant_id = tenantId;
    }

    try {
      let createdRow: any = null;
      let { data, error } = await supabase.from("expenses").insert(payload).select().single();

      if (error && isMissingColumnError(error)) {
        console.warn(
          "[Expenses] Missing column on insert, retrying with fallbackPayload:",
          error.message
        );
        const { is_recurring, reminder_time, ...fallbackPayload } = payload;
        const res = await supabase.from("expenses").insert(fallbackPayload).select().single();
        if (res.error) {
          const plainRes = await supabase.from("expenses").insert(fallbackPayload);
          if (plainRes.error) throw plainRes.error;
          createdRow = { id: "exp_" + Date.now(), ...fallbackPayload };
        } else {
          createdRow = res.data;
        }
      } else if (error) {
        throw error;
      } else {
        createdRow = data;
      }

      const createdId = createdRow?.id || "exp_" + Date.now();

      saveExpenseLocalMeta(createdId, {
        isRecurring: newIsRecurring,
        reminderDate: newReminderEnabled ? newReminderDate : "",
        reminderTime: newReminderEnabled ? newReminderTime : "",
      });

      if (createdId && newReminderEnabled && newReminderTime) {
        addAlarmsForBudget(
          createdId,
          newDesc.trim(),
          [newReminderTime],
          "EXPENSE",
          undefined,
          newReminderDate || newDueDate
        );
      }

      try {
        broadcastAppNotification(tenantId, {
          title: "Nova Despesa Cadastrada",
          message: `${newDesc.trim()} · ${CURRENCY_FORMATTER.format(numAmount)}`,
          type: "expense",
          amount: numAmount,
          url: "/expenses",
        });
      } catch {}

      setShowNewModal(false);
      setNewDesc("");
      setNewAmount("");
      setNewPaid(false);
      setNewIsRecurring(false);
      setNewReminderEnabled(false);
      notify("Despesa cadastrada com sucesso.");
      loadExpenses();
    } catch (err: any) {
      notify(err?.message || "Erro ao cadastrar despesa.", "error");
    } finally {
      setIsCreating(false);
    }
  };

  const activeExpensesCount = expenses.filter((e) => !e.deleted_at).length;

  const openNewExpenseWithCheck = () => {
    const qCheck = checkQuota("expenses_monthly", activeExpensesCount);
    if (!qCheck.allowed) {
      setLockModal({
        title: "Limite Mensal de Despesas Atingido",
        reason: qCheck.reason,
        requiredPlan: qCheck.requiredPlan || "intermediario",
      });
      return;
    }
    setShowNewModal(true);
  };

  const handleImportRecurring = async () => {
    if (!recurringAccess.allowed) {
      setLockModal({
        title: "Importação de Recorrentes Bloqueada",
        reason: recurringAccess.reason,
        requiredPlan: recurringAccess.requiredPlan || "intermediario",
      });
      return;
    }
    try {
      setLoading(true);
      let recurringData: any[] = [];
      const { data, error } = await supabase
        .from("expenses")
        .select("*")
        .is("deleted_at", null)
        .eq("is_recurring", true);

      if (error && isMissingColumnError(error)) {
        const fallbackRes = await supabase.from("expenses").select("*").is("deleted_at", null);
        const localMeta = getExpenseLocalMeta();
        recurringData = (fallbackRes.data || []).filter((e: any) => localMeta[e.id]?.isRecurring);
      } else if (error) {
        throw error;
      } else {
        recurringData = data || [];
      }

      if (!recurringData || recurringData.length === 0) {
        notify("Nenhuma despesa recorrente foi encontrada.", "info");
        return;
      }

      const [currYear, currMonth] = month.split("-");

      let addedCount = 0;
      for (const rec of recurringData) {
        let day = "10";
        if (rec.due_date) {
          const parts = rec.due_date.split("-");
          if (parts[2]) day = parts[2];
        }
        const targetDueDate = `${currYear}-${currMonth}-${day.padStart(2, "0")}`;

        const exists = expenses.some(
          (e) =>
            e.description.toLowerCase() === rec.description.toLowerCase() &&
            e.dueDate === targetDueDate
        );

        if (!exists) {
          const insertPayload: any = {
            description: rec.description,
            amount: rec.amount,
            due_date: targetDueDate,
            paid: false,
            is_recurring: true,
            reminder_time: rec.reminder_time,
          };
          if (tenantId) insertPayload.tenant_id = tenantId;

          const insRes = await supabase.from("expenses").insert(insertPayload).select().single();
          let newId = insRes.data?.id;

          if (insRes.error && isMissingColumnError(insRes.error)) {
            const { is_recurring, reminder_time, ...fallbackPayload } = insertPayload;
            const plainRes = await supabase
              .from("expenses")
              .insert(fallbackPayload)
              .select()
              .single();
            if (plainRes.error) {
              await supabase.from("expenses").insert(fallbackPayload);
            } else {
              newId = plainRes.data?.id;
            }
          }

          if (newId) {
            saveExpenseLocalMeta(newId, {
              isRecurring: true,
              reminderTime: rec.reminder_time,
            });
          }
          addedCount++;
        }
      }

      if (addedCount > 0) {
        notify(`${addedCount} despesa(s) recorrente(s) importada(s) para ${monthFormatted}.`);
      } else {
        notify(`Todas as despesas recorrentes já estão lançadas em ${monthFormatted}.`, "info");
      }
      loadExpenses();
    } catch (err: any) {
      notify(err?.message || "Erro ao importar despesas recorrentes.", "error");
    } finally {
      setLoading(false);
    }
  };

  const generateReportText = () => {
    const lines = [
      `RELATÓRIO DE DESPESAS`,
      `Mês de Referência: ${monthFormatted.toUpperCase()}`,
      `-----------------------------------------`,
      `Total Pago: ${CURRENCY_FORMATTER.format(totalPago)}`,
      `Total Pendente: ${CURRENCY_FORMATTER.format(totalPendente)}`,
      `Total Geral: ${CURRENCY_FORMATTER.format(totalGeral)}`,
      `Quantidade: ${expenses.length} despesa(s)`,
      `-----------------------------------------`,
      `DETALHAMENTO:`,
    ];

    if (expenses.length === 0) {
      lines.push(`Nenhuma despesa registrada neste período.`);
    } else {
      expenses.forEach((e, idx) => {
        const dateStr = formatDueDateBR(e.dueDate);
        const statusStr = e.paid ? "PAGO" : "PENDENTE";
        lines.push(`${idx + 1}. ${e.description}`);
        lines.push(`   Vencimento: ${dateStr}`);
        lines.push(`   Valor: ${CURRENCY_FORMATTER.format(e.amount)} [${statusStr}]`);
        if (e.isRecurring) lines.push(`   Recorrente`);
        lines.push(``);
      });
    }

    lines.push(`-----------------------------------------`);
    lines.push(`Gerado pelo CardDigital GM.`);
    return lines.join("\n");
  };

  const handleCopyReport = () => {
    const text = generateReportText();
    navigator.clipboard.writeText(text);
    setCopiedReport(true);
    notify("Relatório copiado para a área de transferência.");
    setTimeout(() => setCopiedReport(false), 2500);
  };

  const whatsappShareHref = useMemo(() => {
    return `https://wa.me/?text=${encodeURIComponent(generateReportText())}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenses, monthFormatted, totalPago, totalPendente, totalGeral]);

  async function softDeleteExpense(id: string) {
    try {
      await softDeleteApi("expenses", id);
      removeAlarmsForBudget(id);
      if (expandedRowId === id) setExpandedRowId(null);
      notify("Despesa movida para a lixeira.", "info");
      await loadExpenses();
    } catch (e: any) {
      notify(e?.message || "Erro ao mover para a lixeira.", "error");
    }
  }

  async function restoreExpense(id: string) {
    try {
      await restoreApi("expenses", id);
      notify("Despesa restaurada com sucesso.");
      await loadExpenses();
    } catch (e: any) {
      notify(e?.message || "Erro ao restaurar despesa.", "error");
    }
  }

  async function hardDelete() {
    if (!deleteConfirmId) return;
    try {
      const { error } = await supabase.from("expenses").delete().eq("id", deleteConfirmId);
      if (error) throw error;
      removeAlarmsForBudget(deleteConfirmId);
      setDeleteConfirmId(null);
      notify("Despesa excluída definitivamente.", "info");
      await loadExpenses();
    } catch (e: any) {
      notify(e?.message || "Erro ao excluir definitivamente.", "error");
    }
  }

  if (!expensesAccess.allowed) {
    return (
      <Page title="Despesas">
        <PlanLockedNotice
          variant="page"
          title="Controle de Despesas Bloqueado"
          reason={expensesAccess.reason}
          requiredPlan={expensesAccess.requiredPlan || "intermediario"}
          currentPlanName={subscription.planName}
          isExpired={isExpired}
        />
      </Page>
    );
  }

  return (
    <Page>
      <div className="w-full space-y-6 pb-8 sm:pb-12">
        {/* HERO BANNER DESPESAS — PADRONIZADO COM FINANCEIRO / ORÇAMENTOS / CLIENTES */}
        <section className="gm-enf-hero gm-page-hero relative overflow-hidden">
          <TopBannerBackground slotId="hero_expenses" />
          <div className="relative z-10 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3.5 sm:gap-5 w-full">
            <div className="gm-hero-brand-row flex items-center gap-3 sm:gap-5 min-w-0 pr-7 sm:pr-0">
              <div className="gm-hero-icon-box w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] rounded-[15px] sm:rounded-[18px] flex items-center justify-center shrink-0 overflow-hidden">
                <BannerSlotIcon
                  slotId="hero_expenses"
                  fallback={
                    <Receipt size={22} strokeWidth={2.1} className="sm:w-[27px] sm:h-[27px]" />
                  }
                />
              </div>
              <div className="min-w-0 flex-1 flex flex-col items-start justify-center text-left">
                <h1 className="truncate max-w-full">Despesas</h1>
                <span className="gm-hero-kicker leading-tight mt-0.5">
                  Controle Mensal
                </span>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2">
                  <span className="gm-hero-badge-dark inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-extrabold capitalize leading-snug">
                    {monthFormatted}
                  </span>
                  <span className="gm-hero-badge-glass inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-bold tabular-nums leading-snug">
                    {expenses.length} {expenses.length === 1 ? "lançamento" : "lançamentos"}
                  </span>
                </div>
              </div>
            </div>

            {/* DESKTOP: Seletor de Mês + Ações Principais integrados ao Banner */}
            <div className="hidden md:flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 xl:justify-end">
              <div className="gm-hero-toolbar flex items-center rounded-full p-1 h-11 justify-between sm:justify-start">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="w-9 h-9 rounded-full hover:bg-white/15 transition-colors flex items-center justify-center cursor-pointer shrink-0"
                  title="Mês anterior"
                  aria-label="Mês anterior"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  onClick={openMonthPicker}
                  className="px-3 h-9 rounded-full hover:bg-white/10 transition-colors flex items-center gap-2 font-bold text-[13px] min-w-[162px] justify-center cursor-pointer"
                  title="Selecionar mês e ano"
                >
                  <Calendar size={14} className="shrink-0" />
                  <span className="capitalize truncate">{monthFormatted}</span>
                  <ChevronDown size={13} className="opacity-70 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="w-9 h-9 rounded-full hover:bg-white/15 transition-colors flex items-center justify-center cursor-pointer shrink-0"
                  title="Próximo mês"
                  aria-label="Próximo mês"
                >
                  <ChevronRight size={16} />
                </button>
                <button
                  type="button"
                  onClick={handleSelectTodayMonth}
                  className="gm-hero-today-btn ml-1 px-3.5 h-9 rounded-full text-[12px] font-bold transition-all flex items-center justify-center cursor-pointer shrink-0"
                >
                  Hoje
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleImportRecurring}
                  className="gm-hero-secondary-btn h-11 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.97] whitespace-nowrap shrink-0"
                  title="Importar despesas recorrentes para este mês"
                >
                  <Repeat size={15} className="shrink-0" />
                  <span className="hidden xl:inline">Importar</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowShareModal(true)}
                  className="gm-hero-secondary-btn h-11 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.97] whitespace-nowrap shrink-0"
                  title="Compartilhar Relatório de Despesas"
                >
                  <Share2 size={15} className="shrink-0" />
                  <span className="hidden 2xl:inline">Compartilhar</span>
                </button>

                <button
                  type="button"
                  onClick={openNewExpenseWithCheck}
                  className="gm-primary-solid-btn h-11 px-4 font-bold text-[14px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.97] group"
                >
                  <span className="gm-plus-icon-wrapper inline-flex items-center justify-center shrink-0">
                    <Plus size={18} strokeWidth={2.5} className="w-[18px] h-[18px] shrink-0" />
                  </span>
                  <span>Nova Despesa</span>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* MOBILE: Seletor de Mês + Botões de Ação logo abaixo do Banner */}
        <div className="flex flex-col gap-2.5 md:hidden">
          <div className="gm-bg-glass-card flex items-center justify-between gap-1.5 rounded-[16px] bg-[#111216] border border-[var(--color-border-default)] p-1.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="w-9 h-9 rounded-[11px] bg-white/[0.04] hover:bg-white/[0.08] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="Mês anterior"
              aria-label="Mês anterior"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={openMonthPicker}
              className="px-2 h-9 flex items-center gap-1.5 font-bold text-[13px] text-white min-w-0 justify-center cursor-pointer"
            >
              <Calendar size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
              <span className="capitalize truncate">{monthFormatted}</span>
              <ChevronDown size={13} className="text-white/55 shrink-0" />
            </button>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleNextMonth}
                className="w-9 h-9 rounded-[11px] bg-white/[0.04] hover:bg-white/[0.08] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Próximo mês"
                aria-label="Próximo mês"
              >
                <ChevronRight size={16} />
              </button>
              <button
                type="button"
                onClick={handleSelectTodayMonth}
                className="h-9 px-3 rounded-[11px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/35 text-[var(--gm-primary,#FE540B)] text-[11.5px] font-bold flex items-center justify-center cursor-pointer shrink-0"
              >
                Hoje
              </button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={handleImportRecurring}
              className="gm-grid-action-btn gm-fin-mobile-btn h-[52px] rounded-[14px] bg-[#111216] border border-[var(--color-border-default)] text-white text-[11.5px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
              title="Importar despesas recorrentes"
            >
              <Repeat size={15} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
              <span className="leading-none whitespace-nowrap">Recorrentes</span>
            </button>

            <button
              type="button"
              onClick={() => setShowShareModal(true)}
              className="gm-grid-action-btn gm-fin-mobile-btn h-[52px] rounded-[14px] bg-[#111216] border border-[var(--color-border-default)] text-white text-[11.5px] font-semibold flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
              title="Compartilhar Relatório"
            >
              <Share2 size={15} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
              <span className="leading-none whitespace-nowrap">Relatório</span>
            </button>

            <button
              type="button"
              onClick={openNewExpenseWithCheck}
              className="gm-grid-action-btn gm-fin-mobile-btn gm-fin-mobile-btn--primary h-[52px] rounded-[14px] bg-[var(--gm-primary,#FE540B)] text-white text-[11.5px] font-bold flex flex-col items-center justify-center gap-1 active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
              title="Cadastrar Nova Despesa"
            >
              <Plus size={16} strokeWidth={2.5} className="text-white shrink-0" />
              <span className="leading-none whitespace-nowrap">Nova</span>
            </button>
          </div>
        </div>

        {/* SEÇÃO 1: RESUMO DO MÊS (KPI CARDS PADRONIZADOS) */}
        <section className="space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)]"
                aria-hidden="true"
              />
              <h2 className="text-[15.5px] sm:text-[16.5px] font-bold text-white tracking-[-0.015em]">
                Resumo do mês
              </h2>
            </div>
            <span className="text-[12px] font-semibold text-white/55 capitalize">
              {monthFormatted}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* KPI 1: Pago */}
            <div
              className={`${cardBase} p-5 sm:p-6 flex flex-col justify-between gap-4 hover:border-emerald-500/40`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[12.5px] font-semibold text-white/65 block">
                    Total pago
                  </span>
                  <div className="text-[clamp(1.55rem,2.3vw,1.95rem)] font-extrabold text-emerald-500 dark:text-emerald-400 mt-1.5 tracking-[-0.03em] leading-none tabular-nums">
                    <AnimatedNumber
                      value={totalPago}
                      currency
                      decimals={2}
                      replayKey={`${tab}-${month}-paid`}
                    />
                  </div>
                </div>
                <div className="w-11 h-11 rounded-[14px] bg-emerald-500/12 border border-emerald-500/28 text-emerald-500 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2 size={20} />
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-[12px]">
                <span className="text-white/55 font-medium">
                  {paidPercent}% quitado no período
                </span>
                <span className="font-bold text-emerald-500 dark:text-emerald-400 tabular-nums">
                  {paidItems.length} {paidItems.length === 1 ? "paga" : "pagas"}
                </span>
              </div>
            </div>

            {/* KPI 2: Pendente */}
            <div
              className={`${cardBase} p-5 sm:p-6 flex flex-col justify-between gap-4 hover:border-rose-500/40`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[12.5px] font-semibold text-white/65 block">
                    Total pendente
                  </span>
                  <div className="text-[clamp(1.55rem,2.3vw,1.95rem)] font-extrabold text-rose-500 dark:text-rose-400 mt-1.5 tracking-[-0.03em] leading-none tabular-nums">
                    <AnimatedNumber
                      value={totalPendente}
                      currency
                      decimals={2}
                      replayKey={`${tab}-${month}-pending`}
                    />
                  </div>
                </div>
                <div className="w-11 h-11 rounded-[14px] bg-rose-500/12 border border-rose-500/28 text-rose-500 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Clock size={20} />
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-[12px]">
                <span className="text-white/55 font-medium">Aguardando pagamento</span>
                <span className="font-bold text-rose-500 dark:text-rose-400 tabular-nums">
                  {pendingItems.length} {pendingItems.length === 1 ? "pendente" : "pendentes"}
                </span>
              </div>
            </div>

            {/* KPI 3: Total do Mês */}
            <div
              className={`${cardBase} p-5 sm:p-6 flex flex-col justify-between gap-4 border-[var(--gm-primary,#FE540B)]/25 hover:border-[var(--gm-primary,#FE540B)]/50`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-[12.5px] font-semibold text-white/70 block">
                    Total do período
                  </span>
                  <div className="text-[clamp(1.55rem,2.3vw,1.95rem)] font-extrabold text-[var(--gm-primary,#FE540B)] mt-1.5 tracking-[-0.03em] leading-none tabular-nums">
                    <AnimatedNumber
                      value={totalGeral}
                      currency
                      decimals={2}
                      replayKey={`${tab}-${month}-total`}
                    />
                  </div>
                </div>
                <div className="w-11 h-11 rounded-[14px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/32 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                  <Receipt size={20} />
                </div>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-white/[0.06] text-[12px]">
                <span className="text-white/55 font-medium">
                  {recurringCount} {recurringCount === 1 ? "recorrente" : "recorrentes"}
                </span>
                <span className="font-bold text-white/90 tabular-nums">
                  {expenses.length} {expenses.length === 1 ? "conta" : "contas"}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* SEÇÃO 2: FILTROS E LISTA DE DESPESAS */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)]"
                aria-hidden="true"
              />
              <h2 className="text-[15.5px] sm:text-[16.5px] font-bold text-white tracking-[-0.015em]">
                Despesas cadastradas
              </h2>
            </div>
            <span className="text-[12px] font-semibold text-white/55 tabular-nums">
              {visibleExpenses.length}{" "}
              {visibleExpenses.length === 1 ? "exibida" : "exibidas"}
            </span>
          </div>

          {/* Barra de Filtros, Busca e Visualizações */}
          <div className={`${cardBase} p-3.5 sm:p-4 flex flex-col gap-3.5`}>
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Abas principais */}
              <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-full border border-white/[0.08] bg-black/25 w-full lg:w-auto">
                <button
                  type="button"
                  aria-pressed={tab === "active"}
                  data-selected={tab === "active"}
                  onClick={() => {
                    setTab("active");
                    setStatusFilter("all");
                  }}
                  className={`h-9 px-3 sm:px-4 rounded-full text-[12.5px] font-semibold tracking-[-0.01em] transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    tab === "active"
                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                      : "text-white/65 hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <ListFilter size={14} className="shrink-0" />
                  <span className="truncate">Todas do mês</span>
                </button>
                <button
                  type="button"
                  aria-pressed={tab === "recurring"}
                  data-selected={tab === "recurring"}
                  onClick={() => {
                    setTab("recurring");
                    setStatusFilter("all");
                  }}
                  className={`h-9 px-3 sm:px-4 rounded-full text-[12.5px] font-semibold tracking-[-0.01em] transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    tab === "recurring"
                      ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                      : "text-white/65 hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <Repeat size={14} className="shrink-0" />
                  <span className="truncate">Recorrentes</span>
                </button>
                <button
                  type="button"
                  aria-pressed={tab === "trash"}
                  data-selected={tab === "trash"}
                  onClick={() => {
                    setTab("trash");
                    setStatusFilter("all");
                  }}
                  className={`h-9 px-3 sm:px-4 rounded-full text-[12.5px] font-semibold tracking-[-0.01em] transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    tab === "trash"
                      ? "bg-rose-600 text-white shadow-sm"
                      : "text-white/65 hover:text-rose-400 hover:bg-white/[0.05]"
                  }`}
                >
                  <Trash2 size={14} className="shrink-0" />
                  <span className="truncate">Lixeira</span>
                </button>
              </div>

              {/* Busca + Filtro rápido de Status + Atualizar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1 lg:justify-end">
                {/* Input de Busca */}
                <div className="relative flex-1 sm:max-w-[260px]">
                  <Search
                    size={15}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-white/45 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(ev) => setSearchQuery(ev.target.value)}
                    placeholder="Buscar despesa..."
                    className="w-full h-10 rounded-full bg-black/25 border border-white/[0.09] focus:border-[var(--gm-primary,#FE540B)] pl-9 pr-8 text-[13px] text-white font-medium outline-none transition-colors placeholder:text-white/40"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-white/75 flex items-center justify-center cursor-pointer"
                      aria-label="Limpar busca"
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>

                {/* Filtro rápido de status (Todas / Pagas / Pendentes) */}
                {tab !== "trash" && (
                  <div className="grid grid-cols-3 sm:inline-flex items-center gap-1 p-1 rounded-full border border-white/[0.08] bg-black/25 shrink-0">
                    {(
                      [
                        { id: "all", label: "Todas" },
                        { id: "paid", label: "Pagas" },
                        { id: "pending", label: "Pendentes" },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setStatusFilter(st.id)}
                        className={`h-8 px-3 rounded-full text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                          statusFilter === st.id
                            ? st.id === "paid"
                              ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/35"
                              : st.id === "pending"
                              ? "bg-rose-500/20 text-rose-400 border border-rose-500/35"
                              : "bg-white/12 text-white"
                            : "text-white/55 hover:text-white"
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => loadExpenses()}
                  disabled={loading}
                  className="h-10 px-4 rounded-full border border-white/[0.10] bg-white/[0.04] hover:bg-white/[0.09] text-white/90 text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer shrink-0 whitespace-nowrap active:scale-[0.97]"
                  title="Atualizar lista de despesas"
                >
                  <RotateCcw
                    size={14}
                    className={`text-[var(--gm-primary,#FE540B)] shrink-0 ${
                      loading ? "animate-spin" : ""
                    }`}
                  />
                  <span>Atualizar</span>
                </button>
              </div>
            </div>
          </div>

          {/* Container Principal da Lista de Despesas */}
          <div className={cardBase}>
            {/* Cabeçalho da Tabela (Desktop) */}
            <div className="hidden md:grid grid-cols-[128px_118px_minmax(0,1fr)_148px_140px] items-center gap-4 px-6 py-3.5 border-b border-white/[0.08] bg-white/[0.02] text-[12px] font-semibold text-white/55">
              <div>Vencimento</div>
              <div>Status</div>
              <div>Descrição</div>
              <div className="text-right">Valor</div>
              <div className="text-right pr-1">Ações</div>
            </div>

            <div className="w-full">
              {loading ? (
                <div className="p-6 space-y-3">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="h-14 rounded-[16px] bg-white/[0.04] animate-pulse border border-white/[0.05]"
                    />
                  ))}
                </div>
              ) : visibleExpenses.length === 0 ? (
                <div className="px-6 py-14 text-center flex flex-col items-center justify-center gap-3">
                  <div className="w-12 h-12 rounded-[16px] bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-white/45">
                    <Receipt size={22} />
                  </div>
                  <div className="space-y-1 max-w-sm">
                    <div className="text-[16px] font-bold text-white">
                      {searchQuery || statusFilter !== "all"
                        ? "Nenhuma despesa com esse filtro"
                        : "Nenhuma despesa encontrada"}
                    </div>
                    <p className="text-[13px] text-white/55">
                      {searchQuery || statusFilter !== "all"
                        ? "Tente limpar a busca ou alterar o filtro de status."
                        : tab === "trash"
                        ? "A lixeira deste período está vazia."
                        : tab === "recurring"
                        ? "Nenhuma conta marcada como recorrente ainda."
                        : `Nenhum lançamento registrado em ${monthFormatted}.`}
                    </p>
                  </div>
                  {searchQuery || statusFilter !== "all" ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setStatusFilter("all");
                      }}
                      className="mt-1 h-10 px-5 rounded-full border border-white/[0.12] bg-white/[0.05] hover:bg-white/[0.10] text-[13px] font-semibold text-white transition-all cursor-pointer"
                    >
                      Limpar filtros
                    </button>
                  ) : tab !== "trash" ? (
                    <button
                      type="button"
                      onClick={openNewExpenseWithCheck}
                      className="mt-1 gm-primary-solid-btn h-10 px-5 rounded-full text-[13px] font-bold inline-flex items-center gap-2 transition-all cursor-pointer active:scale-[0.97]"
                    >
                      <Plus size={15} strokeWidth={2.5} />
                      <span>Cadastrar primeira despesa</span>
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="divide-y divide-white/[0.07]">
                  {visibleExpenses.map((e) => {
                    const isExpanded = expandedRowId === e.id;
                    const formattedDate = formatDueDateBR(e.dueDate);
                    return (
                      <div
                        key={e.id}
                        className={`transition-colors ${
                          isExpanded ? "bg-white/[0.045]" : "hover:bg-white/[0.025]"
                        }`}
                      >
                        {/* LINHA PRINCIPAL (DESKTOP GRID + MOBILE CARD) */}
                        <div
                          className="px-4 py-4 sm:px-6 sm:py-4 flex flex-col md:grid md:grid-cols-[128px_118px_minmax(0,1fr)_148px_140px] md:items-center gap-3 md:gap-4 cursor-pointer select-none"
                          onClick={() => handleToggleExpand(e)}
                        >
                          {/* Col 1: Data + (Mobile Status & Valor) */}
                          <div className="flex items-center justify-between md:justify-start gap-2">
                            <div className="flex items-center gap-2 text-[13px] font-semibold tabular-nums text-white/85 whitespace-nowrap">
                              <Calendar
                                size={14}
                                className="text-[var(--gm-primary,#FE540B)] shrink-0"
                              />
                              <span>{formattedDate}</span>
                            </div>

                            {/* Status no Mobile */}
                            <span
                              className={`md:hidden gm-exp-status-pill inline-flex items-center justify-center gap-1.5 h-[28px] min-w-[96px] px-3 rounded-full text-[11.5px] font-bold whitespace-nowrap shrink-0 border ${
                                e.paid
                                  ? "gm-exp-status-pill--paid bg-emerald-500/12 text-emerald-400 border-emerald-500/30"
                                  : "gm-exp-status-pill--pending bg-rose-500/12 text-rose-400 border-rose-500/30"
                              }`}
                            >
                              {e.paid ? (
                                <CheckCircle2 size={12.5} strokeWidth={2.3} className="shrink-0 text-current" />
                              ) : (
                                <Clock size={12.5} strokeWidth={2.3} className="shrink-0 text-current" />
                              )}
                              <span>{e.paid ? "Pago" : "Pendente"}</span>
                            </span>
                          </div>

                          {/* Col 2: Status no Desktop (coluna dedicada — nunca quebra palavra) */}
                          <div className="hidden md:flex items-center">
                            <span
                              className={`gm-exp-status-pill inline-flex items-center justify-center gap-1.5 h-[28px] min-w-[104px] px-3 rounded-full text-[11.5px] font-bold whitespace-nowrap shrink-0 border ${
                                e.paid
                                  ? "gm-exp-status-pill--paid bg-emerald-500/12 text-emerald-400 border-emerald-500/30"
                                  : "gm-exp-status-pill--pending bg-rose-500/12 text-rose-400 border-rose-500/30"
                              }`}
                            >
                              {e.paid ? (
                                <CheckCircle2 size={12.5} strokeWidth={2.3} className="shrink-0 text-current" />
                              ) : (
                                <Clock size={12.5} strokeWidth={2.3} className="shrink-0 text-current" />
                              )}
                              <span>{e.paid ? "Pago" : "Pendente"}</span>
                            </span>
                          </div>

                          {/* Col 3: Descrição + Metadados Limpos (sem caixas/pílulas empilhadas) */}
                          <div className="min-w-0 flex flex-col gap-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-bold text-white text-[14.5px] sm:text-[15px] leading-snug truncate">
                                {e.description}
                              </span>
                            </div>
                            {(e.isRecurring || e.reminderTime || e.reminderDate) && (
                              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-white/55 font-medium">
                                {e.isRecurring && (
                                  <span className="inline-flex items-center gap-1 text-[var(--gm-primary,#FE540B)]/90">
                                    <Repeat size={11.5} className="shrink-0" />
                                    <span>Recorrente</span>
                                  </span>
                                )}
                                {e.isRecurring && (e.reminderTime || e.reminderDate) && (
                                  <span aria-hidden="true" className="text-white/30">
                                    ·
                                  </span>
                                )}
                                {(e.reminderTime || e.reminderDate) && (
                                  <span
                                    className="inline-flex items-center gap-1 text-amber-400/90 tabular-nums"
                                    title={`Lembrete: ${
                                      e.reminderDate ? formatDueDateBR(e.reminderDate) + " " : ""
                                    }${e.reminderTime || ""}`}
                                  >
                                    <Bell size={11.5} className="shrink-0" />
                                    <span>Alerta {e.reminderTime || formatDueDateBR(e.reminderDate)}</span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Col 4 + 5: Valor & Botões de Ação */}
                          <div className="flex items-center justify-between md:contents pt-3 md:pt-0 border-t border-white/[0.06] md:border-0">
                            <div
                              className={`text-[16px] sm:text-[15.5px] font-extrabold tabular-nums md:text-right whitespace-nowrap ${
                                e.paid
                                  ? "text-emerald-500 dark:text-emerald-400"
                                  : "text-rose-500 dark:text-rose-400"
                              }`}
                            >
                              {CURRENCY_FORMATTER.format(e.amount)}
                            </div>

                            <div
                              className="flex items-center justify-end gap-2 shrink-0"
                              onClick={(ev) => ev.stopPropagation()}
                            >
                              {tab !== "trash" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(ev) => handleTogglePaid(e, ev)}
                                    data-icon-btn="true"
                                    className={listBtnClass(e.paid ? "green" : "neutral")}
                                    title={e.paid ? "Marcar como pendente" : "Marcar como pago"}
                                    aria-label={e.paid ? "Marcar como pendente" : "Marcar como pago"}
                                  >
                                    <Check size={16} strokeWidth={2.4} />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={(ev) => handleOpenEditModal(e, ev)}
                                    data-icon-btn="true"
                                    className={listBtnClass("orange")}
                                    title="Editar despesa"
                                    aria-label="Editar despesa"
                                  >
                                    <Pencil size={15} />
                                  </button>

                                  <button
                                    type="button"
                                    data-icon-btn="true"
                                    className={listBtnClass("red")}
                                    onClick={() => softDeleteExpense(e.id)}
                                    title="Mover para lixeira"
                                    aria-label="Mover para lixeira"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </>
                              )}

                              {tab === "trash" && (
                                <>
                                  <button
                                    type="button"
                                    data-icon-btn="true"
                                    className={listBtnClass("green")}
                                    onClick={() => restoreExpense(e.id)}
                                    title="Restaurar despesa"
                                    aria-label="Restaurar despesa"
                                  >
                                    <RotateCcw size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    data-icon-btn="true"
                                    className="w-10 h-10 rounded-[12px] bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95"
                                    onClick={() => setDeleteConfirmId(e.id)}
                                    title="Excluir definitivamente"
                                    aria-label="Excluir definitivamente"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* EXPANSÃO INLINE PREMIUM (SEM BORDA GROSSA LATERAL) */}
                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.2, ease: "easeOut" }}
                              className="overflow-hidden border-t border-white/[0.08] bg-black/25 px-4 sm:px-6 py-5"
                            >
                              <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/[0.07] flex-wrap gap-2">
                                <div className="flex items-center gap-2.5">
                                  <span
                                    className="w-1 h-4 rounded-full bg-[var(--gm-primary,#FE540B)]"
                                    aria-hidden="true"
                                  />
                                  <span className="text-[13px] font-bold text-white">
                                    Edição rápida
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(ev) => handleOpenEditModal(e, ev)}
                                  className="h-9 px-3.5 rounded-full bg-white/[0.05] hover:bg-white/[0.10] text-white/85 hover:text-white text-[12px] font-semibold transition-all inline-flex items-center gap-1.5 border border-white/[0.09] cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <ExternalLink size={13} className="text-[var(--gm-primary,#FE540B)]" />
                                  <span>Abrir modal completo</span>
                                </button>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div className="flex flex-col gap-1.5 md:col-span-2">
                                  <label className="text-[12px] font-semibold text-white/70">
                                    Descrição da despesa
                                  </label>
                                  <input
                                    type="text"
                                    className={fieldInputClass}
                                    value={editDesc}
                                    onChange={(ev) => setEditDesc(ev.target.value)}
                                    placeholder="Nome da conta, serviço ou fornecedor"
                                  />
                                </div>

                                <div className="flex flex-col gap-1.5">
                                  <label className="text-[12px] font-semibold text-white/70">
                                    Valor (R$)
                                  </label>
                                  <div className="relative flex items-center">
                                    <span className="absolute left-3.5 text-[12.5px] font-bold text-white/45">
                                      R$
                                    </span>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      className={`${fieldInputClass} pl-10 text-emerald-400 font-extrabold tabular-nums focus:border-emerald-500`}
                                      value={editAmount}
                                      onChange={(ev) => setEditAmount(ev.target.value)}
                                      placeholder="0,00"
                                    />
                                  </div>
                                </div>

                                <div className="flex flex-col gap-1.5">
                                  <label className="text-[12px] font-semibold text-white/70">
                                    Data de vencimento
                                  </label>
                                  <GlassDatePicker
                                    className="w-full h-11 rounded-[14px] bg-[#0E0F14] border border-white/[0.10] focus:border-[var(--gm-primary,#FE540B)] px-4 text-[13.5px] text-white font-semibold outline-none transition-colors flex items-center"
                                    value={editDueDate}
                                    onChange={setEditDueDate}
                                    title="Vencimento"
                                  />
                                </div>

                                <div className="md:col-span-2 rounded-[16px] bg-white/[0.03] border border-white/[0.08] p-3.5 flex flex-col gap-3">
                                  <div className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="w-8 h-8 rounded-[10px] bg-amber-500/14 border border-amber-500/28 text-amber-400 flex items-center justify-center shrink-0">
                                        <Bell size={15} />
                                      </div>
                                      <span className="text-[13px] font-semibold text-white truncate">
                                        Lembrete programado
                                      </span>
                                    </div>
                                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                                      <input
                                        type="checkbox"
                                        checked={editReminderEnabled}
                                        onChange={(ev) =>
                                          setEditReminderEnabled(ev.target.checked)
                                        }
                                        className="sr-only peer"
                                      />
                                      <div className="w-11 h-6 bg-white/15 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500" />
                                    </label>
                                  </div>

                                  {editReminderEnabled && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.07]">
                                      <div>
                                        <span className="text-[11.5px] font-medium text-white/55 block mb-1">
                                          Data do alerta
                                        </span>
                                        <GlassDatePicker
                                          className="w-full h-10 rounded-[12px] bg-[#0E0F14] border border-white/[0.10] px-3.5 text-[13px] text-white font-semibold"
                                          value={editReminderDate}
                                          onChange={setEditReminderDate}
                                          title="Data do alerta"
                                        />
                                      </div>
                                      <div>
                                        <span className="text-[11.5px] font-medium text-white/55 block mb-1">
                                          Horário do alerta
                                        </span>
                                        <GlassTimePicker
                                          value={editReminderTime}
                                          onChange={setEditReminderTime}
                                          className="w-full h-10 rounded-[12px] bg-[#0E0F14] border border-white/[0.10] px-3.5 text-[13px] text-white font-semibold"
                                          title="Horário do alerta"
                                        />
                                      </div>
                                    </div>
                                  )}
                                </div>

                                {/* Opções Recorrente + Pago */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:col-span-3">
                                  <button
                                    type="button"
                                    onClick={() => setEditIsRecurring(!editIsRecurring)}
                                    className={`flex items-center justify-between p-3.5 rounded-[16px] border cursor-pointer transition-all text-left ${
                                      editIsRecurring
                                        ? "bg-[var(--gm-primary,#FE540B)]/12 border-[var(--gm-primary,#FE540B)]/40 text-white"
                                        : "bg-white/[0.03] border-white/[0.08] text-white/70 hover:border-white/[0.16]"
                                    }`}
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div
                                        className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                                          editIsRecurring
                                            ? "bg-[var(--gm-primary,#FE540B)]/20 text-[var(--gm-primary,#FE540B)]"
                                            : "bg-white/[0.06] text-white/50"
                                        }`}
                                      >
                                        <Repeat size={16} />
                                      </div>
                                      <div className="min-w-0">
                                        <span className="text-[13px] font-bold block truncate">
                                          Despesa recorrente
                                        </span>
                                        <span className="text-[11.5px] text-white/55 block truncate">
                                          Repetir automaticamente todo mês
                                        </span>
                                      </div>
                                    </div>
                                    <span
                                      className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                                        editIsRecurring
                                          ? "bg-[var(--gm-primary,#FE540B)] justify-end"
                                          : "bg-white/15 justify-start"
                                      }`}
                                    >
                                      <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm" />
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setEditPaid(!editPaid)}
                                    className={`flex items-center justify-between p-3.5 rounded-[16px] border cursor-pointer transition-all text-left ${
                                      editPaid
                                        ? "bg-emerald-500/12 border-emerald-500/40 text-white"
                                        : "bg-white/[0.03] border-white/[0.08] text-white/70 hover:border-white/[0.16]"
                                    }`}
                                  >
                                    <div className="flex items-center gap-3 min-w-0">
                                      <div
                                        className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                                          editPaid
                                            ? "bg-emerald-500/20 text-emerald-400"
                                            : "bg-white/[0.06] text-white/50"
                                        }`}
                                      >
                                        <Check size={16} strokeWidth={2.4} />
                                      </div>
                                      <div className="min-w-0">
                                        <span className="text-[13px] font-bold block truncate">
                                          Status do pagamento
                                        </span>
                                        <span className="text-[11.5px] text-white/55 block truncate">
                                          {editPaid ? "Conta quitada" : "Aguardando pagamento"}
                                        </span>
                                      </div>
                                    </div>
                                    <span
                                      className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                                        editPaid
                                          ? "bg-emerald-500 justify-end"
                                          : "bg-white/15 justify-start"
                                      }`}
                                    >
                                      <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm" />
                                    </span>
                                  </button>
                                </div>
                              </div>

                              <div className="flex items-center justify-end gap-2.5 mt-5 pt-4 border-t border-white/[0.07]">
                                <button
                                  type="button"
                                  onClick={() => setExpandedRowId(null)}
                                  className="h-10 px-5 rounded-full text-[12.5px] font-semibold text-white/75 hover:text-white bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.10] transition-all cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingInline}
                                  onClick={() => handleSaveInline(e.id)}
                                  className="gm-primary-solid-btn h-10 px-5 rounded-full text-[12.5px] font-bold transition-all inline-flex items-center gap-2 active:scale-[0.97] cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                                >
                                  <Save size={14} />
                                  <span>
                                    {isSavingInline ? "Salvando..." : "Salvar alterações"}
                                  </span>
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* MODAL EDITAR DESPESA — PADRONIZADO GM-MODAL */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {showEditModal && (
              <div
                className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
                onClick={() => setShowEditModal(false)}
              >
                <motion.div
                  initial={{ scale: 0.96, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.96, opacity: 0, y: 12 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="gm-modal w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-[24px] border border-white/[0.10] bg-[#131419] text-white overflow-hidden shadow-2xl my-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.08] bg-[#111216] shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/30 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                        <Pencil size={18} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[18px] font-extrabold text-white tracking-[-0.02em] truncate">
                          Editar despesa
                        </h3>
                        <p className="text-[12px] text-white/55 mt-0.5 truncate">
                          Atualize valor, vencimento, recorrência ou alerta
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowEditModal(false)}
                      className="w-9 h-9 rounded-full bg-[#181920] border border-white/[0.10] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center justify-center transition-colors text-white/65 hover:text-white cursor-pointer shrink-0"
                      aria-label="Fechar modal de edição"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <form
                    onSubmit={(ev) => {
                      ev.preventDefault();
                      if (editingExpenseId) handleSaveExpense(editingExpenseId);
                    }}
                    className="flex flex-col flex-1 min-h-0 overflow-hidden"
                  >
                    <div className="overflow-y-auto flex-1 p-5 sm:p-6 space-y-5">
                      <div>
                        <label className="text-[12.5px] font-semibold text-white/80 block mb-2">
                          Descrição da despesa *
                        </label>
                        <input
                          className={fieldInputClass}
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          placeholder="Ex: Conta de luz, aluguel, fornecedor..."
                          required
                          autoFocus
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="text-[12.5px] font-semibold text-white/80 block mb-2">
                            Valor (R$) *
                          </label>
                          <div className="relative flex items-center">
                            <span className="absolute left-3.5 text-[12.5px] font-bold text-white/45">
                              R$
                            </span>
                            <input
                              className={`${fieldInputClass} pl-10 text-[15.5px] text-emerald-400 font-extrabold tabular-nums focus:border-emerald-500`}
                              value={editAmount}
                              onChange={(e) => setEditAmount(e.target.value)}
                              placeholder="0,00"
                              inputMode="decimal"
                              required
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-[12.5px] font-semibold text-white/80 block mb-2">
                            Data de vencimento *
                          </label>
                          <GlassDatePicker
                            className="w-full h-11 rounded-[14px] bg-[#0E0F14] border border-white/[0.10] focus:border-[var(--gm-primary,#FE540B)] px-4 text-[14px] text-white font-semibold outline-none transition-colors flex items-center"
                            value={editDueDate}
                            onChange={setEditDueDate}
                            title="Vencimento"
                          />
                        </div>
                      </div>

                      {/* Bloco de Lembrete */}
                      <div className="rounded-[18px] bg-[#16171E] border border-white/[0.08] p-4 space-y-3.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-[11px] bg-amber-500/14 border border-amber-500/28 text-amber-400 flex items-center justify-center shrink-0">
                              <Bell size={16} />
                            </div>
                            <div className="min-w-0">
                              <span className="text-[13.5px] font-bold text-white block truncate">
                                Lembrete de pagamento
                              </span>
                              <span className="text-[11.5px] text-white/55 block truncate">
                                Receba aviso sonoro e visual no horário programado
                              </span>
                            </div>
                          </div>

                          <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={editReminderEnabled}
                              onChange={(e) => setEditReminderEnabled(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-white/15 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500" />
                          </label>
                        </div>

                        {editReminderEnabled && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-white/[0.07]">
                            <div>
                              <label className="text-[11.5px] font-semibold text-white/60 block mb-1.5">
                                Data do alerta
                              </label>
                              <GlassDatePicker
                                className="w-full h-10 rounded-[12px] bg-[#0E0F14] border border-white/[0.10] px-3.5 text-[13.5px] text-white font-semibold"
                                value={editReminderDate}
                                onChange={setEditReminderDate}
                                title="Data do alerta"
                              />
                            </div>
                            <div>
                              <label className="text-[11.5px] font-semibold text-white/60 block mb-1.5">
                                Horário do alerta
                              </label>
                              <GlassTimePicker
                                value={editReminderTime}
                                onChange={setEditReminderTime}
                                className="w-full h-10 rounded-[12px] bg-[#0E0F14] border border-white/[0.10] px-3.5 text-[13.5px] text-white font-semibold"
                                title="Horário do alerta"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Opções Recorrente + Status */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <button
                          type="button"
                          onClick={() => setEditIsRecurring(!editIsRecurring)}
                          className={`p-4 rounded-[18px] border cursor-pointer transition-all flex items-center justify-between text-left ${
                            editIsRecurring
                              ? "bg-[var(--gm-primary,#FE540B)]/12 border-[var(--gm-primary,#FE540B)]/45 text-white"
                              : "bg-[#16171E] border-white/[0.08] text-white/75 hover:border-white/[0.18]"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                                editIsRecurring
                                  ? "bg-[var(--gm-primary,#FE540B)]/20 text-[var(--gm-primary,#FE540B)]"
                                  : "bg-white/[0.06] text-white/50"
                              }`}
                            >
                              <Repeat size={16} />
                            </div>
                            <div className="min-w-0">
                              <span className="text-[13px] font-bold block truncate">
                                Recorrente
                              </span>
                              <span className="text-[11.5px] text-white/55 block truncate">
                                Repete todo mês
                              </span>
                            </div>
                          </div>
                          <span
                            className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                              editIsRecurring
                                ? "bg-[var(--gm-primary,#FE540B)] justify-end"
                                : "bg-white/15 justify-start"
                            }`}
                          >
                            <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm" />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditPaid(!editPaid)}
                          className={`p-4 rounded-[18px] border cursor-pointer transition-all flex items-center justify-between text-left ${
                            editPaid
                              ? "bg-emerald-500/12 border-emerald-500/45 text-white"
                              : "bg-[#16171E] border-white/[0.08] text-white/75 hover:border-white/[0.18]"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                                editPaid
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-white/[0.06] text-white/50"
                              }`}
                            >
                              <Check size={16} strokeWidth={2.4} />
                            </div>
                            <div className="min-w-0">
                              <span className="text-[13px] font-bold block truncate">
                                Pagamento
                              </span>
                              <span className="text-[11.5px] text-white/55 block truncate">
                                {editPaid ? "Conta paga" : "Pendente"}
                              </span>
                            </div>
                          </div>
                          <span
                            className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                              editPaid ? "bg-emerald-500 justify-end" : "bg-white/15 justify-start"
                            }`}
                          >
                            <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm" />
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-white/[0.08] bg-[#111216] shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowEditModal(false)}
                        className="h-10 px-5 rounded-full border border-white/[0.10] bg-[#181920] hover:bg-white/[0.08] text-white/85 text-[13px] font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingInline}
                        className="gm-primary-solid-btn h-10 px-6 rounded-full text-[13px] font-bold inline-flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 active:scale-[0.97]"
                      >
                        <Save size={15} />
                        <span>{isSavingInline ? "Salvando..." : "Salvar alterações"}</span>
                      </button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* MODAL CRIAR NOVA DESPESA — PADRONIZADO GM-MODAL */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {showNewModal && (
              <div
                className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
                onClick={() => setShowNewModal(false)}
              >
                <motion.div
                  initial={{ scale: 0.96, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.96, opacity: 0, y: 12 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="gm-modal w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-[24px] border border-white/[0.10] bg-[#131419] text-white overflow-hidden shadow-2xl my-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.08] bg-[#111216] shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/30 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                        <Plus size={20} strokeWidth={2.4} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[18px] font-extrabold text-white tracking-[-0.02em] truncate">
                          Nova despesa
                        </h3>
                        <p className="text-[12px] text-white/55 mt-0.5 truncate">
                          Registre uma conta ou custo fixo no seu controle mensal
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowNewModal(false)}
                      className="w-9 h-9 rounded-full bg-[#181920] border border-white/[0.10] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center justify-center transition-colors text-white/65 hover:text-white cursor-pointer shrink-0"
                      aria-label="Fechar modal de nova despesa"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <form
                    onSubmit={handleCreateNew}
                    className="flex flex-col flex-1 min-h-0 overflow-hidden"
                  >
                    <div className="overflow-y-auto flex-1 p-5 sm:p-6 space-y-5">
                      <div>
                        <label className="text-[12.5px] font-semibold text-white/80 block mb-2">
                          Descrição da despesa *
                        </label>
                        <input
                          className={fieldInputClass}
                          value={newDesc}
                          onChange={(e) => setNewDesc(e.target.value)}
                          placeholder="Ex: Conta de luz, internet fibra, aluguel..."
                          required
                          autoFocus
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="text-[12.5px] font-semibold text-white/80 block mb-2">
                            Valor (R$) *
                          </label>
                          <div className="relative flex items-center">
                            <span className="absolute left-3.5 text-[12.5px] font-bold text-white/45">
                              R$
                            </span>
                            <input
                              className={`${fieldInputClass} pl-10 text-[15.5px] text-emerald-400 font-extrabold tabular-nums focus:border-emerald-500`}
                              value={newAmount}
                              onChange={(e) => setNewAmount(e.target.value)}
                              placeholder="0,00"
                              inputMode="decimal"
                              required
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-[12.5px] font-semibold text-white/80 block mb-2">
                            Data de vencimento *
                          </label>
                          <GlassDatePicker
                            className="w-full h-11 rounded-[14px] bg-[#0E0F14] border border-white/[0.10] focus:border-[var(--gm-primary,#FE540B)] px-4 text-[14px] text-white font-semibold outline-none transition-colors flex items-center"
                            value={newDueDate}
                            onChange={setNewDueDate}
                            title="Vencimento"
                          />
                        </div>
                      </div>

                      {/* Bloco de Lembrete */}
                      <div className="rounded-[18px] bg-[#16171E] border border-white/[0.08] p-4 space-y-3.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="w-9 h-9 rounded-[11px] bg-amber-500/14 border border-amber-500/28 text-amber-400 flex items-center justify-center shrink-0">
                              <Bell size={16} />
                            </div>
                            <div className="min-w-0">
                              <span className="text-[13.5px] font-bold text-white block truncate">
                                Ativar lembrete programado
                              </span>
                              <span className="text-[11.5px] text-white/55 block truncate">
                                Aviso no sistema e smartphone antes do vencimento
                              </span>
                            </div>
                          </div>

                          <label className="relative inline-flex items-center cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={newReminderEnabled}
                              onChange={(e) => setNewReminderEnabled(e.target.checked)}
                              className="sr-only peer"
                            />
                            <div className="w-11 h-6 bg-white/15 rounded-full peer peer-checked:after:translate-x-5 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500" />
                          </label>
                        </div>

                        {newReminderEnabled && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-white/[0.07]">
                            <div>
                              <span className="text-[11.5px] font-semibold text-white/60 block mb-1.5">
                                Data do alerta
                              </span>
                              <GlassDatePicker
                                className="w-full h-10 rounded-[12px] bg-[#0E0F14] border border-white/[0.10] px-3.5 text-[13.5px] text-white font-semibold"
                                value={newReminderDate}
                                onChange={setNewReminderDate}
                                title="Data do alerta"
                              />
                            </div>
                            <div>
                              <span className="text-[11.5px] font-semibold text-white/60 block mb-1.5">
                                Horário do alerta
                              </span>
                              <GlassTimePicker
                                value={newReminderTime}
                                onChange={setNewReminderTime}
                                className="w-full h-10 rounded-[12px] bg-[#0E0F14] border border-white/[0.10] px-3.5 text-[13.5px] text-white font-semibold"
                                title="Horário do alerta"
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Opções: Recorrente & Pago */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <button
                          type="button"
                          onClick={() => setNewIsRecurring(!newIsRecurring)}
                          className={`p-4 rounded-[18px] border cursor-pointer transition-all flex items-center justify-between text-left ${
                            newIsRecurring
                              ? "bg-[var(--gm-primary,#FE540B)]/12 border-[var(--gm-primary,#FE540B)]/45 text-white"
                              : "bg-[#16171E] border-white/[0.08] text-white/75 hover:border-white/[0.18]"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                                newIsRecurring
                                  ? "bg-[var(--gm-primary,#FE540B)]/20 text-[var(--gm-primary,#FE540B)]"
                                  : "bg-white/[0.06] text-white/50"
                              }`}
                            >
                              <Repeat size={16} />
                            </div>
                            <div className="min-w-0">
                              <span className="text-[13px] font-bold block truncate">
                                Recorrente
                              </span>
                              <span className="text-[11.5px] text-white/55 block truncate">
                                Lança todo mês
                              </span>
                            </div>
                          </div>
                          <span
                            className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                              newIsRecurring
                                ? "bg-[var(--gm-primary,#FE540B)] justify-end"
                                : "bg-white/15 justify-start"
                            }`}
                          >
                            <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm" />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setNewPaid(!newPaid)}
                          className={`p-4 rounded-[18px] border cursor-pointer transition-all flex items-center justify-between text-left ${
                            newPaid
                              ? "bg-emerald-500/12 border-emerald-500/45 text-white"
                              : "bg-[#16171E] border-white/[0.08] text-white/75 hover:border-white/[0.18]"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0 ${
                                newPaid
                                  ? "bg-emerald-500/20 text-emerald-400"
                                  : "bg-white/[0.06] text-white/50"
                              }`}
                            >
                              <Check size={16} strokeWidth={2.4} />
                            </div>
                            <div className="min-w-0">
                              <span className="text-[13px] font-bold block truncate">
                                Pagamento
                              </span>
                              <span className="text-[11.5px] text-white/55 block truncate">
                                {newPaid ? "Já paga" : "Pendente"}
                              </span>
                            </div>
                          </div>
                          <span
                            className={`w-10 h-5.5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                              newPaid ? "bg-emerald-500 justify-end" : "bg-white/15 justify-start"
                            }`}
                          >
                            <span className="w-4.5 h-4.5 rounded-full bg-white shadow-sm" />
                          </span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-white/[0.08] bg-[#111216] shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowNewModal(false)}
                        className="h-10 px-5 rounded-full border border-white/[0.10] bg-[#181920] hover:bg-white/[0.08] text-white/85 text-[13px] font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={isCreating}
                        className="gm-primary-solid-btn h-10 px-6 rounded-full text-[13px] font-bold inline-flex items-center gap-2 transition-all cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 active:scale-[0.97]"
                      >
                        <Plus size={15} strokeWidth={2.5} />
                        <span>{isCreating ? "Cadastrando..." : "Cadastrar despesa"}</span>
                      </button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* MODAL COMPARTILHAR RELATÓRIO — PADRONIZADO GM-MODAL */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {showShareModal && (
              <div
                className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
                onClick={() => setShowShareModal(false)}
              >
                <motion.div
                  initial={{ scale: 0.96, opacity: 0, y: 12 }}
                  animate={{ scale: 1, opacity: 1, y: 0 }}
                  exit={{ scale: 0.96, opacity: 0, y: 12 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="gm-modal w-full max-w-2xl rounded-[24px] border border-white/[0.10] bg-[#131419] text-white overflow-hidden shadow-2xl my-auto"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between px-6 py-5 border-b border-white/[0.08] bg-[#111216]">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-[12px] bg-emerald-500/14 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                        <Share2 size={18} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[18px] font-extrabold text-white tracking-[-0.02em] truncate">
                          Relatório mensal de despesas
                        </h3>
                        <p className="text-[12px] text-white/55 mt-0.5 truncate">
                          Copie o resumo formatado ou envie direto pelo WhatsApp
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowShareModal(false)}
                      className="w-9 h-9 rounded-full bg-[#181920] border border-white/[0.10] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center justify-center transition-colors text-white/65 hover:text-white cursor-pointer shrink-0"
                      aria-label="Fechar modal de compartilhamento"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="p-5 sm:p-6 space-y-5">
                    <div className="rounded-[16px] bg-[#0E0F14] border border-white/[0.08] p-4 sm:p-5 text-[12.5px] sm:text-[13px] font-mono text-white/85 whitespace-pre-wrap max-h-[340px] overflow-y-auto leading-relaxed">
                      {generateReportText()}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={handleCopyReport}
                        className="h-11 px-5 rounded-full border border-white/[0.10] bg-[#181920] hover:bg-white/[0.08] text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
                      >
                        {copiedReport ? (
                          <>
                            <CheckCircle2 size={16} className="text-emerald-400" />
                            <span className="text-emerald-400">Relatório copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy size={15} />
                            <span>Copiar relatório</span>
                          </>
                        )}
                      </button>

                      <a
                        href={whatsappShareHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-11 px-5 rounded-full bg-[#25D366] hover:bg-[#20BD5A] text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shadow-sm"
                      >
                        <WhatsAppIcon size={17} className="text-white shrink-0" />
                        <span>Enviar pelo WhatsApp</span>
                      </a>
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* MODAL CONFIRMAÇÃO DE EXCLUSÃO DEFINITIVA — PADRONIZADO GM-MODAL */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {deleteConfirmId && (
              <div
                className="fixed inset-0 z-[9999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
                onClick={() => setDeleteConfirmId(null)}
              >
                <motion.div
                  initial={{ scale: 0.96, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.96, opacity: 0 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  className="gm-modal w-full max-w-sm rounded-[24px] overflow-hidden border border-white/[0.10] bg-[#131419] text-white shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="p-6 text-center">
                    <div className="w-12 h-12 rounded-[16px] bg-rose-500/14 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto mb-4">
                      <AlertCircle size={22} />
                    </div>
                    <h3 className="text-[18px] font-extrabold text-white tracking-[-0.02em] mb-1.5">
                      Excluir definitivamente?
                    </h3>
                    <p className="text-white/60 text-[13px] mb-6 leading-relaxed">
                      Esta ação não pode ser desfeita. A despesa será removida permanentemente do
                      sistema.
                    </p>
                    <div className="flex gap-2.5">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(null)}
                        className="flex-1 h-10 px-4 rounded-full border border-white/[0.10] bg-[#181920] hover:bg-white/[0.08] text-white/85 text-[13px] font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={hardDelete}
                        className="flex-1 h-10 px-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[13px] font-bold cursor-pointer inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Trash2 size={14} />
                        <span>Excluir</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* MODAL SELETOR DE MÊS DE REFERÊNCIA — PADRONIZADO GM-MODAL */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {showMonthModal && (
              <div
                className="fixed inset-0 z-[99999] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden"
                onClick={() => setShowMonthModal(false)}
              >
                <motion.div
                  initial={{ scale: 0.96, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.96, opacity: 0 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  className="gm-modal w-full max-w-[430px] rounded-[24px] border border-white/[0.10] bg-[#131419] shadow-2xl overflow-hidden flex flex-col max-h-[88dvh] text-white"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08] bg-[#111216] shrink-0">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-[12px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/30 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                        <Calendar size={18} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[17px] font-extrabold text-white tracking-[-0.02em] leading-tight truncate">
                          Mês de referência
                        </h3>
                        <p className="text-[12px] text-white/55 mt-0.5 truncate">
                          Escolha o período para visualizar despesas
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowMonthModal(false)}
                      className="w-9 h-9 rounded-full bg-[#181920] border border-white/[0.10] hover:border-[var(--gm-primary,#FE540B)]/45 flex items-center justify-center transition-colors text-white/65 hover:text-white cursor-pointer shrink-0"
                      aria-label="Fechar seletor de mês"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="p-5 flex-1 flex flex-col gap-4 overflow-y-auto">
                    {/* Seletor de Ano */}
                    <div className="flex items-center justify-between bg-[#16171E] border border-white/[0.08] rounded-[16px] p-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPickerYear((y) => y - 1)}
                        className="w-10 h-10 rounded-[12px] bg-white/[0.05] hover:bg-white/[0.10] text-white flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                        title="Ano anterior"
                        aria-label="Ano anterior"
                      >
                        <ChevronLeft size={18} />
                      </button>
                      <div className="flex items-center gap-2">
                        <span className="text-[22px] font-extrabold text-white tracking-[-0.02em] tabular-nums">
                          {pickerYear}
                        </span>
                        {pickerYear === new Date().getFullYear() && (
                          <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[var(--gm-primary,#FE540B)]/18 text-[var(--gm-primary,#FE540B)]">
                            Atual
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setPickerYear((y) => y + 1)}
                        className="w-10 h-10 rounded-[12px] bg-white/[0.05] hover:bg-white/[0.10] text-white flex items-center justify-center transition-colors cursor-pointer active:scale-95"
                        title="Próximo ano"
                        aria-label="Próximo ano"
                      >
                        <ChevronRight size={18} />
                      </button>
                    </div>

                    {/* Grade de 12 Meses */}
                    <div className="grid grid-cols-3 gap-2.5">
                      {MONTHS_LIST.map((mItem) => {
                        const itemMonthKey = `${pickerYear}-${mItem.value}`;
                        const isSelected = month === itemMonthKey;
                        const todayDate = new Date();
                        const realCurrentKey = `${todayDate.getFullYear()}-${String(
                          todayDate.getMonth() + 1
                        ).padStart(2, "0")}`;
                        const isCurrentRealMonth = realCurrentKey === itemMonthKey;

                        return (
                          <button
                            key={mItem.value}
                            type="button"
                            onClick={() => {
                              setMonth(itemMonthKey);
                              setShowMonthModal(false);
                              notify(`Período alterado para ${mItem.name} de ${pickerYear}.`, "info");
                            }}
                            className={`relative px-2 py-3 rounded-[16px] border text-center transition-all flex flex-col items-center justify-center gap-0.5 cursor-pointer min-h-[62px] active:scale-95 ${
                              isSelected
                                ? "bg-[var(--gm-primary,#FE540B)]/18 border-[var(--gm-primary,#FE540B)] text-white"
                                : "bg-[#16171E] border-white/[0.08] text-white/80 hover:text-white hover:border-white/[0.20]"
                            }`}
                          >
                            <span
                              className={`text-[11px] font-semibold tabular-nums leading-none ${
                                isSelected ? "text-[var(--gm-primary,#FE540B)]" : "text-white/45"
                              }`}
                            >
                              {mItem.short}
                            </span>
                            <span className="text-[13px] font-bold truncate max-w-full leading-tight">
                              {mItem.name}
                            </span>
                            {isCurrentRealMonth && !isSelected && (
                              <span
                                className="text-[10px] font-semibold text-emerald-400 leading-none mt-0.5"
                                title="Mês atual"
                              >
                                Hoje
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2.5 pt-3 border-t border-white/[0.08] shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectTodayMonth();
                          setShowMonthModal(false);
                        }}
                        className="h-10 px-4 rounded-full bg-[#181920] hover:bg-white/[0.08] text-white/90 border border-white/[0.10] text-[12.5px] font-semibold transition-all inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Clock size={14} className="text-emerald-400 shrink-0" />
                        <span>Mês atual</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowMonthModal(false)}
                        className="gm-primary-solid-btn h-10 px-6 rounded-full text-[12.5px] font-bold transition-all cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        Fechar
                      </button>
                    </div>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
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
