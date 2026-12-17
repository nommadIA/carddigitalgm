
import React, { useEffect, useMemo, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { supabase } from "../lib/supabase";
import { Page } from "../components/ui/Page";
import { Card } from "../components/ui/Card";
import NewClientPage from "./clients/NewClientPage";
import EditClientPage from "./clients/EditClientPage";
import { softDelete as softDeleteApi, restore as restoreApi } from "../lib/trash";
import { Plus, Pencil, Trash2, Copy, ShieldAlert, Mail, RotateCcw, ChevronDown, ChevronUp, User, Users, Zap, TrendingUp, BarChart3, Search, X } from "lucide-react";
import { WhatsAppIcon } from "../components/ui/WhatsAppIcon";
import { useAuth } from "../store/AuthContext";
import { openWhatsapp } from "../services/whatsApp";
import ExpandedClientRow from "../components/clients/ExpandedClientRow";
import { SectionDivider } from "../components/ui/SectionDivider";
import { BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, LabelList, Cell } from "recharts";
import SafeResponsive from "../components/ui/SafeResponsive";
import { ForgeSpecCard } from "../components/ui/ForgeSpecCard";
import { AnimatedNumber } from "../components/ui/AnimatedNumber";
import { Lock } from "lucide-react";
import { usePlanAccess } from "../hooks/usePlanAccess";
import PlanLockedNotice from "../components/plans/PlanLockedNotice";
import { PlanId } from "../lib/subscriptionPlans";

const cardBase =
  "gm-bg-glass-card relative rounded-lg transition-all bg-[#131315] border border-[#26262A] hover:border-[#3F3F46] overflow-hidden";
const inputBase =
  "w-full rounded-[4px] px-4 py-3 text-sm text-[color:var(--gm-text)] placeholder-zinc-500 focus:outline-none focus:border-[color:var(--gm-primary)] transition-all border border-[#26262A] shadow-none bg-[#0B0B0C]";

type ClientRow = {
  id: string;
  tenant_id: string;
  name: string;
  whatsapp?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  cpf_cnpj?: string | null;
  deleted_at?: string | null;
  created_at?: string | null;
};

function onlyDigits(v: string) {
  return String(v || "").replace(/\D/g, "");
}

function fmtPhoneBR(raw?: string | null) {
  const d = onlyDigits(raw || "");
  if (!d) return "";
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  return raw || "";
}

function initialFromName(name: string) {
  const t = (name || "").trim();
  return (t[0] || "?").toUpperCase();
}

async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }
}

function openWhatsApp(phoneDigits: string) {
  const d = onlyDigits(phoneDigits);
  if (!d) return;
  const normalized = d.startsWith("55") ? d : `55${d}`;
  openWhatsapp(normalized, "");
}

// ✅ hook simples para responsivo (sem depender de CSS externo)
function useIsMobile(breakpoint = 860) {
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < breakpoint);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < breakpoint);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [breakpoint]);
  return isMobile;
}

function VirtualizedClientList({
  items,
  expandedRows,
  toggleRow,
  tab,
  isMobile,
  avatarStyle,
  restore,
  confirmHardDelete,
  setEditPageId,
  openWhatsApp,
  copyToClipboard,
  setToast,
  softDelete,
}: {
  items: ClientRow[];
  expandedRows: Set<string>;
  toggleRow: (id: string) => void;
  tab: "ATIVOS" | "LIXEIRA";
  isMobile: boolean;
  avatarStyle: React.CSSProperties;
  restore: (id: string) => void;
  confirmHardDelete: (id: string) => void;
  setEditPageId: (id: string) => void;
  openWhatsApp: (phone: string) => void;
  copyToClipboard: (text: string) => Promise<boolean>;
  setToast: (msg: string) => void;
  softDelete: (id: string) => void;
}) {
  const listBtnClass = (tone: "neutral" | "green" | "red" | "orange" = "neutral") => {
    const base =
      "gm-client-action-btn !w-9 !h-9 !min-w-[36px] sm:!max-w-[36px] !rounded-[10px] !p-0 flex items-center justify-center shrink-0 transition-all duration-150 group border shadow-none cursor-pointer active:scale-[0.94]";
    if (tone === "orange")
      return `${base} gm-client-action--edit btn-action-edit bg-[var(--gm-primary,#FE540B)]/10 border-[var(--gm-primary,#FE540B)]/25 text-[var(--gm-primary,#FE540B)] hover:border-[var(--gm-primary,#FE540B)]/60 hover:bg-[var(--gm-primary,#FE540B)]/20`;
    if (tone === "green")
      return `${base} gm-client-action--whatsapp btn-whatsapp bg-emerald-500/10 border-emerald-500/24 text-emerald-400 hover:border-emerald-400/60 hover:bg-emerald-500/20`;
    if (tone === "red")
      return `${base} gm-client-action--delete btn-action-delete bg-rose-500/10 border-rose-500/24 text-rose-400 hover:border-rose-400/60 hover:bg-rose-500/20`;
    return `${base} gm-client-action--neutral btn-action-neutral bg-white/[0.04] border-white/[0.09] text-slate-300 hover:border-white/25 hover:text-white hover:bg-white/[0.09]`;
  };

  return (
    <div className="gm-clients-list-shell sm:overflow-hidden sm:rounded-[18px] sm:bg-[#131315] sm:border sm:border-[#26262A]">
      <div className="sm:overflow-x-auto">
        <div className="text-sm min-w-full">
          <div className="hidden sm:grid grid-cols-[auto_1fr_auto] gap-4 px-6 py-3.5 border-b border-[#26262A] font-bold text-xs text-[#8B8B92] uppercase tracking-wider bg-[#0B0B0C]">
            <div className="pl-10">Cliente</div>
            <div>Contato</div>
            <div className="text-right">Ações</div>
          </div>

          <div className="gm-clients-cascade-stack w-full sm:divide-y sm:divide-white/[0.08]">
            {items.map((c, idx) => {
              const wppDigits = onlyDigits(c.whatsapp || c.phone || "");
              const prettyWpp = fmtPhoneBR(c.whatsapp || c.phone || "");
              const hasWpp = wppDigits.length >= 10;
              const isExpanded = expandedRows.has(c.id);
              const cascadeDepth = Math.min(idx, 6);
              const stackStyle = {
                "--client-stack-top": `calc(68px + env(safe-area-inset-top, 0px) + ${cascadeDepth * 12}px)`,
                "--client-stack-z": String(10 + idx),
              } as React.CSSProperties;

              return (
                <div
                  key={c.id}
                  style={stackStyle}
                  data-expanded={isExpanded ? "true" : "false"}
                  className={`gm-client-cascade-card gm-bg-glass-card sm:bg-transparent sm:border-0 sm:shadow-none sm:rounded-none hover:bg-white/[0.03] transition-colors ${
                    isExpanded ? "is-expanded" : ""
                  }`}
                >
                  <div className="flex flex-col sm:grid sm:grid-cols-[auto_1fr_auto] gap-3 sm:gap-4 px-4 sm:px-6 py-3.5 sm:py-4 sm:items-center">
                    {/* Cabeçalho Mobile (Monograma + Nome + Contato + Seta Discreta à Direita) / Desktop Coluna 1 */}
                    <div className="flex items-start sm:items-center justify-between gap-2.5 sm:contents">
                      <div className="flex items-center gap-3 min-w-0 flex-1 sm:flex-none">
                        {/* Desktop Chevron */}
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          data-selected={isExpanded}
                          onClick={() => toggleRow(c.id)}
                          className={`gm-client-chevron-btn hidden sm:flex !w-8 !h-8 min-w-[32px] min-h-[32px] !p-0 rounded-[9px] border items-center justify-center cursor-pointer transition-all duration-150 active:scale-95 shrink-0 ${
                            isExpanded
                              ? "bg-[var(--gm-primary,#FE540B)]/18 border-[var(--gm-primary,#FE540B)]/45 text-[var(--gm-primary,#FE540B)]"
                              : "bg-white/[0.05] border-white/[0.10] text-white/65 hover:text-white hover:bg-white/[0.09]"
                          }`}
                          title={isExpanded ? "Recolher detalhes" : "Expandir detalhes"}
                        >
                          <ChevronDown
                            size={15}
                            strokeWidth={2.4}
                            className={`transition-transform duration-200 ${
                              isExpanded
                                ? "rotate-180 text-[var(--gm-primary,#FE540B)]"
                                : "text-white/65"
                            }`}
                          />
                        </button>

                        {/* Monograma Limpo (sem ruído de laranja repetitivo) */}
                        <div
                          className="gm-client-avatar w-9 h-9 sm:w-10 sm:h-10 rounded-[11px] bg-white/[0.06] border border-white/[0.10] flex items-center justify-center shrink-0 font-bold text-[13.5px] sm:text-[14px] text-white/90 tracking-tight select-none"
                          aria-hidden="true"
                        >
                          {initialFromName(c.name)}
                        </div>

                        {/* Nome + Metadados no Mobile */}
                        <div
                          role="button"
                          tabIndex={0}
                          data-no-scale="true"
                          onClick={() => toggleRow(c.id)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggleRow(c.id);
                            }
                          }}
                          className="sm:hidden min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="font-bold text-white text-[14.5px] leading-snug tracking-[-0.015em] truncate">
                            {c.name}
                          </div>
                          {(prettyWpp || c.email) && (
                            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-white/55">
                              {prettyWpp ? (
                                <span className="inline-flex items-center gap-1.5 tabular-nums truncate">
                                  <WhatsAppIcon size={12.5} className="text-emerald-400/80 shrink-0" />
                                  <span>{prettyWpp}</span>
                                </span>
                              ) : null}
                              {c.email ? (
                                <span className="inline-flex items-center gap-1.5 truncate max-w-full">
                                  <Mail size={12} className="text-white/40 shrink-0" />
                                  <span className="truncate">{c.email}</span>
                                </span>
                              ) : null}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Seta Discreta de Expansão no Mobile (alinhada à direita — padrão iOS/Linear) */}
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        data-selected={isExpanded}
                        onClick={() => toggleRow(c.id)}
                        className={`gm-client-chevron-btn sm:hidden !w-8 !h-8 min-w-[32px] min-h-[32px] !p-0 rounded-[10px] border flex items-center justify-center cursor-pointer transition-all duration-150 active:scale-95 shrink-0 ${
                          isExpanded
                            ? "bg-[var(--gm-primary,#FE540B)]/18 border-[var(--gm-primary,#FE540B)]/45 text-[var(--gm-primary,#FE540B)]"
                            : "bg-white/[0.05] border-white/[0.10] text-white/60"
                        }`}
                        title={isExpanded ? "Recolher detalhes" : "Expandir detalhes"}
                      >
                        <ChevronDown
                          size={15}
                          strokeWidth={2.4}
                          className={`transition-transform duration-200 ${
                            isExpanded
                              ? "rotate-180 text-[var(--gm-primary,#FE540B)]"
                              : "text-white/65"
                          }`}
                        />
                      </button>
                    </div>

                    {/* Desktop: Nome + Contato */}
                    <div className="font-medium truncate hidden sm:block">
                      <div className="font-bold text-white text-[15px] tracking-[-0.015em] truncate">
                        {c.name}
                      </div>
                      <div className="mt-1 text-[12px] text-slate-400 flex items-center gap-3.5">
                        {prettyWpp ? (
                          <span className="flex items-center gap-1.5 tabular-nums">
                            <WhatsAppIcon size={13.5} className="text-emerald-400/85 shrink-0" /> {prettyWpp}
                          </span>
                        ) : null}
                        {c.email ? (
                          <span className="flex items-center gap-1.5 truncate">
                            <Mail size={13} className="text-slate-400 shrink-0" /> {c.email}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Barra de Ações (no mobile: faixa limpa com separador sutil e distribuição equilibrada) */}
                    <div className="gm-client-actions-row flex items-center justify-between sm:justify-end pt-2.5 sm:pt-0 border-t border-white/[0.06] sm:border-t-0">
                      <div className="grid grid-cols-5 sm:flex items-center gap-2 w-full sm:w-auto">
                        {tab === "LIXEIRA" ? (
                          <>
                            <button
                              className={`${listBtnClass("green")} col-span-3 sm:col-span-1 !w-full sm:!w-9 gap-1.5`}
                              title="Restaurar"
                              type="button"
                              onClick={() => restore(c.id)}
                            >
                              <RotateCcw size={16} className="shrink-0 text-emerald-400" />
                              <span className="sm:hidden text-[12px] font-semibold text-emerald-300">Restaurar</span>
                            </button>
                            <button
                              className={`${listBtnClass("red")} col-span-2 sm:col-span-1 !w-full sm:!w-9 gap-1.5`}
                              title="Excluir definitivo"
                              type="button"
                              onClick={() => confirmHardDelete(c.id)}
                            >
                              <Trash2 size={16} className="shrink-0 text-rose-400" />
                              <span className="sm:hidden text-[12px] font-semibold text-rose-300">Excluir</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              className={`${listBtnClass("orange")} !w-full sm:!w-9`}
                              title="Editar"
                              aria-label={`Editar ${c.name}`}
                              type="button"
                              onClick={() => setEditPageId(c.id)}
                            >
                              <Pencil size={16} className="shrink-0 text-[var(--gm-primary,#FE540B)]" />
                            </button>

                            <button
                              className={`${listBtnClass("green")} !w-full sm:!w-9 ${!hasWpp ? "opacity-40" : ""}`}
                              title={hasWpp ? "WhatsApp" : "Sem WhatsApp"}
                              aria-label={`WhatsApp de ${c.name}`}
                              type="button"
                              onClick={() => {
                                if (!hasWpp) return setToast("Sem WhatsApp cadastrado");
                                openWhatsApp(wppDigits);
                              }}
                            >
                              <WhatsAppIcon size={16} className="shrink-0 text-emerald-400" />
                            </button>

                            <button
                              className={`${listBtnClass("neutral")} !w-full sm:!w-9`}
                              title="Copiar telefone"
                              aria-label={`Copiar telefone de ${c.name}`}
                              type="button"
                              onClick={async () => {
                                const txt = prettyWpp || "";
                                if (!txt) return setToast("Sem telefone");
                                const ok = await copyToClipboard(txt);
                                setToast(ok ? "Telefone copiado" : "Falha ao copiar");
                              }}
                            >
                              <Copy size={16} className="shrink-0 text-slate-300" />
                            </button>

                            <button
                              className={`${listBtnClass("neutral")} !w-full sm:!w-9 ${!c.email ? "opacity-40" : ""}`}
                              title="Copiar e-mail"
                              aria-label={`Copiar e-mail de ${c.name}`}
                              type="button"
                              onClick={async () => {
                                const txt = (c.email || "").trim();
                                if (!txt) return setToast("Sem e-mail");
                                const ok = await copyToClipboard(txt);
                                setToast(ok ? "E-mail copiado" : "Falha ao copiar");
                              }}
                            >
                              <Mail size={16} className="shrink-0 text-slate-300" />
                            </button>

                            <button
                              className={`${listBtnClass("red")} !w-full sm:!w-9`}
                              title="Mover para lixeira"
                              aria-label={`Mover ${c.name} para lixeira`}
                              type="button"
                              onClick={() => softDelete(c.id)}
                            >
                              <Trash2 size={16} className="shrink-0 text-rose-400" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  {expandedRows.has(c.id) && <ExpandedClientRow clientId={c.id} />}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function Clients() {
  const { tenantId } = useAuth();
  const { subscription, checkQuota, isExpired } = usePlanAccess();
  const isMobile = useIsMobile(860);

  const [rows, setRows] = useState<ClientRow[]>([]);
  const [loading, setLoading] = useState(false);

  const [tab, setTab] = useState<"ATIVOS" | "LIXEIRA">("ATIVOS");
  const [q, setQ] = useState("");

  const [openNewPage, setOpenNewPage] = useState(false);
  const [editPageId, setEditPageId] = useState<string | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [lockModal, setLockModal] = useState<{
    title: string;
    reason?: string;
    requiredPlan?: PlanId;
  } | null>(null);

  const activeClientsCount = useMemo(
    () => rows.filter((r) => !r.deleted_at).length,
    [rows]
  );
  const clientQuota = checkQuota("clients", activeClientsCount);

  const handleOpenNewClient = () => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove para cadastrar clientes.",
        requiredPlan: "basico",
      });
      return;
    }
    if (!clientQuota.allowed) {
      setLockModal({
        title: "Limite de Clientes Atingido",
        reason: clientQuota.reason,
        requiredPlan: clientQuota.requiredPlan || "intermediario",
      });
      return;
    }
    setOpenNewPage(true);
  };

  const toggleRow = (id: string) => {
    setExpandedRows(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  
  // Hard delete confirmation state
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 1700);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!deleteConfirmId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDeleteConfirmId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteConfirmId]);

  useEffect(() => {
    load();
    const ch = supabase
      .channel("clients-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "clients" }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId]);

  async function load() {
    if (!tenantId) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("clients")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setRows((data || []) as ClientRow[]);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const base = tab === "LIXEIRA" ? rows.filter((r) => !!r.deleted_at) : rows.filter((r) => !r.deleted_at);
    
    let result = base;
    if (needle) {
      result = base.filter((r) => {
        const blob = [r.name, r.whatsapp, r.phone, r.email, r.address, r.cpf_cnpj]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return blob.includes(needle);
      });
    }
    
    // Sort alphabetically by name
    return result.sort((a, b) => a.name.localeCompare(b.name));
  }, [rows, tab, q]);

  // Resumo: clientes ativos, novos nos últimos 30 dias e cadastros por mês (dado real)
  const clientSummary = useMemo(() => {
    const active = rows.filter((r) => !r.deleted_at);
    const now = new Date();
    const in30d = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const novos30d = active.filter((r) => r.created_at && new Date(r.created_at) >= in30d).length;

    const monthLabels: { key: string; label: string; fullLabel: string }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const rawShort = d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
      const label = rawShort.charAt(0).toUpperCase() + rawShort.slice(1);
      const rawFull = d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
      const fullLabel = rawFull.charAt(0).toUpperCase() + rawFull.slice(1);
      monthLabels.push({
        key: `${d.getFullYear()}-${d.getMonth()}`,
        label,
        fullLabel,
      });
    }
    const counts: Record<string, number> = {};
    active.forEach((r) => {
      if (!r.created_at) return;
      const d = new Date(r.created_at);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      counts[key] = (counts[key] || 0) + 1;
    });

    const chartData = monthLabels.map((m) => ({
      name: m.label,
      fullLabel: m.fullLabel,
      value: counts[m.key] || 0,
    }));
    const totalSemestre = chartData.reduce((acc, item) => acc + item.value, 0);

    return {
      totalAtivos: active.length,
      novos30d,
      chartData,
      totalSemestre,
    };
  }, [rows]);

  const requestEditClient = (id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para editar clientes.",
        requiredPlan: "intermediario",
      });
      return;
    }
    setEditPageId(id);
  };

  async function softDelete(id: string) {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para excluir clientes.",
        requiredPlan: "intermediario",
      });
      return;
    }
    try {
      await softDeleteApi("clients", id);
      setToast("Movido para lixeira");
      load();
    } catch (e: any) {
      alert(e?.message || "Erro ao excluir.");
    }
  }

  async function restore(id: string) {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para restaurar clientes.",
        requiredPlan: "intermediario",
      });
      return;
    }
    try {
      await restoreApi("clients", id);
      load();
    } catch (e: any) {
      alert(e?.message || "Erro ao restaurar.");
    }
  }

  const confirmHardDelete = (id: string) => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove ou escolha um plano na tela de Planos para excluir clientes.",
        requiredPlan: "intermediario",
      });
      return;
    }
    setDeleteConfirmId(id);
  };

  async function hardDelete() {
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
      await supabase.from("clients").delete().eq("id", deleteConfirmId);
      setDeleteConfirmId(null);
      load();
    } catch (e: any) {
      alert(e?.message || "Erro ao excluir definitivamente.");
    }
  }

  // ✅ PÁGINA Novo
  if (openNewPage) {
    return (
      <NewClientPage
        onBack={() => setOpenNewPage(false)}
        onSuccess={() => {
          setOpenNewPage(false);
          load();
        }}
      />
    );
  }

  // ✅ PÁGINA Editar
  if (editPageId) {
    return (
      <EditClientPage
        clientId={editPageId}
        onBack={() => setEditPageId(null)}
        onSuccess={() => {
          setEditPageId(null);
          load();
        }}
      />
    );
  }

  // estilos premium
  const avatarStyle: React.CSSProperties = {
    height: isMobile ? 36 : 40,
    width: isMobile ? 36 : 40,
    borderRadius: isMobile ? 6 : 8,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    fontWeight: 950,
    color: "#ffffff",
    background: "#18181b",
    border: "1px solid rgba(255,255,255,0.08)",
    boxShadow: "none",
    flexShrink: 0,
  };

  const gridWrap: React.CSSProperties = {
    display: "grid",
    gridTemplateColumns: isMobile ? "1fr" : "repeat(2, minmax(0, 1fr))",
    gap: 12,
  };

  return (
    <div style={{ position: "relative" }}>
      <Page
        title="Clientes"
        subtitle="Base de contatos, histórico de cadastros e relacionamento"
        actions={
          <button 
            className="forge-btn forge-btn--primary w-full md:w-auto !h-11 !min-h-[44px] !px-5 !rounded-[12px] text-[13.5px] font-semibold tracking-[-0.01em] inline-flex items-center justify-center gap-2 active:scale-[0.97] transition-[transform,background-color,box-shadow] duration-150 group cursor-pointer" 
            type="button" 
            onClick={handleOpenNewClient}
          >
            {isExpired || !clientQuota.allowed ? (
              <Lock size={16} className="shrink-0 text-[#0b0b0c]" />
            ) : (
              <span className="gm-plus-icon-wrapper inline-flex items-center justify-center shrink-0">
                <Plus size={18} strokeWidth={2.5} className="w-[18px] h-[18px] shrink-0 gm-btn-plus-black text-[#0b0b0c]" />
              </span>
            )}
            <span>Novo Cliente</span>
          </button>
        }
      >
        {isExpired && (
          <div className="mb-6">
            <PlanLockedNotice
              variant="inline"
              title="Assinatura Expirada — Ações Bloqueadas"
              reason="Sua assinatura ou período de teste expirou. Renove ou escolha um plano na tela de Planos para cadastrar, editar ou remover clientes."
              requiredPlan="intermediario"
              currentPlanName={subscription.planName}
              isExpired={true}
            />
          </div>
        )}
        <div className="mb-6 space-y-4">
          <SectionDivider label="Resumo" />
          <div className="gm-metrics-stack gm-metrics-grid lg:grid lg:grid-cols-3 lg:gap-4 items-stretch">
            <ForgeSpecCard
              id="01"
              title="Clientes Ativos"
              status="Total"
              statusLive={true}
              eyebrow="Base cadastrada"
              figure={clientSummary.totalAtivos}
              unit="ativos"
              headerSummary={`${clientSummary.totalAtivos} ativos`}
              animationKey={tab}
              className="gm-metric-folder-card gm-metric-folder-card--1 h-full"
              onClick={() => setTab("ATIVOS")}
              tags={[
                { label: "CRM ativo", accent: true }
              ]}
            />

            <ForgeSpecCard
              id="02"
              title="Novos · 30 Dias"
              status="Mês"
              statusLive={false}
              eyebrow="Crescimento recente"
              figure={clientSummary.novos30d}
              unit="novos"
              headerSummary={`+${clientSummary.novos30d} novos`}
              animationKey={tab}
              className="gm-metric-folder-card gm-metric-folder-card--2 h-full gm-surface-alt"
              onClick={() => setTab("ATIVOS")}
              tags={[
                { label: <>+<AnimatedNumber value={clientSummary.novos30d} replayKey={tab} /> cadastrados</>, accent: false }
              ]}
            />

            <div className="forge-spec gm-metric-folder-card gm-metric-folder-card--3 h-full md:col-span-2 lg:col-span-1">
              <div className="forge-spec__bar">
                <span className="forge-spec__id">03</span>
                <span className="forge-spec__title">Cadastros por Mês</span>
                <span className="forge-spec__status forge-spec__status--live tabular-nums">
                  <AnimatedNumber value={clientSummary.totalSemestre} replayKey={tab} /> / 6M
                </span>
              </div>
              <div className="forge-spec__body flex-1 flex flex-col justify-center !py-3 !px-3.5">
                <div className="h-[144px] relative w-full">
                  <SafeResponsive height={144}>
                    <BarChart
                      data={clientSummary.chartData}
                      barSize={26}
                      margin={{ top: 26, right: 8, left: 8, bottom: 4 }}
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
                        height={24}
                        tickLine={false}
                        axisLine={{ stroke: "var(--color-border-default, rgba(148,163,184,0.25))" }}
                        tick={{ fill: "var(--gm-subtitle, #94A3B8)", fontSize: 12, fontWeight: 600 }}
                      />
                      <YAxis
                        hide
                        allowDecimals={false}
                        domain={[0, (dataMax: number) => (dataMax > 0 ? Math.ceil(dataMax * 1.38) : 4)]}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(254,84,11,0.08)", radius: 8 }}
                        labelFormatter={(_label: any, payload: any) =>
                          payload?.[0]?.payload?.fullLabel || _label
                        }
                        formatter={(value: any) => [`${value} cliente${Number(value) === 1 ? "" : "s"}`, "Cadastros"]}
                        contentStyle={{
                          backgroundColor: "var(--gm-surface, #111216)",
                          border: "1px solid var(--color-border-default, #26262A)",
                          borderRadius: "14px",
                          color: "var(--gm-title, #F2F2F3)",
                          fontSize: 12.5,
                          padding: "10px 14px",
                          boxShadow: "none",
                        }}
                        itemStyle={{ color: "var(--gm-title, #F2F2F3)", fontWeight: 700 }}
                        labelStyle={{ color: "var(--gm-primary, #FE540B)", fontWeight: 700, marginBottom: 3 }}
                      />
                      <Bar
                        dataKey="value"
                        name="Cadastros"
                        radius={[8, 8, 0, 0]}
                        maxBarSize={30}
                        minPointSize={6}
                        isAnimationActive={true}
                        animationDuration={420}
                        animationEasing="ease-out"
                      >
                        {clientSummary.chartData.map((entry, idx) => (
                          <Cell
                            key={`cell-${entry.name}-${idx}`}
                            fill={entry.value > 0 ? "var(--gm-primary, #FE540B)" : "var(--color-border-default, #26262A)"}
                            stroke="none"
                          />
                        ))}
                        <LabelList
                          dataKey="value"
                          content={(props: any) => {
                            const { x = 0, y = 0, width = 0, value } = props || {};
                            const n = Number(value || 0);
                            if (!n || n <= 0) return null;
                            return (
                              <text
                                x={Number(x) + Number(width) / 2}
                                y={Math.max(12, Number(y) - 8)}
                                textAnchor="middle"
                                fill="var(--gm-title, #F4F4F6)"
                                stroke="none"
                                fontSize={11.5}
                                fontWeight={700}
                                style={{ pointerEvents: "none" }}
                              >
                                {String(n)}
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

        {/* Tabs + Busca Padrão Orçamentos */}
        <div className="mb-6 space-y-4">
          <SectionDivider label="Filtros" />
          
          {/* Tabs Ativos / Lixeira - Padrão Cápsulas Orçamentos */}
          <div className="grid grid-cols-2 gap-2 w-full">
            {[
              { key: "ATIVOS", label: "ATIVOS" },
              { key: "LIXEIRA", label: "LIXEIRA" },
            ].map((item) => {
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  data-selected={active}
                  onClick={() => setTab(item.key as any)}
                  className={`w-full h-11 rounded-[6px] text-sm font-bold tracking-wider transition-all uppercase flex items-center justify-center border cursor-pointer ${
                    active
                      ? "bg-[var(--gm-primary)]/15 text-white border-[var(--gm-primary)]/60 shadow-none font-black"
                      : "bg-[#0B0B0C] border-[#26262A] text-slate-300 hover:bg-[#1B1B1E] hover:text-white font-bold"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* Busca com Visual Padrão Glass Desfocado Apple - Idêntica a Orçamentos */}
          <div className="gm-search-apple-glass">
            <Search className="gm-search-icon" size={18} />
            <input
              type="text"
              placeholder="Buscar por nome, telefone ou e-mail..."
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

        <div className="mt-6 mb-3 flex items-center justify-between gap-3 text-xs text-slate-400 px-1">
          <SectionDivider label="Lista de clientes" className="!my-0 flex-1" />
          <span className="shrink-0 text-[12px] text-white/55 font-semibold inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap">
            <span>
              {filtered.length}{clientQuota.limit !== null ? ` / ${clientQuota.limit}` : " cadastrados"}
            </span>
          </span>
        </div>
        <div style={{ height: 8 }} />

        {loading ? (
          <div style={gridWrap}>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className={`p-6 ${cardBase}`}>Carregando...</div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="gm-bg-glass-card w-full rounded-lg border border-[#26262A] p-10 sm:p-14 md:p-16 min-h-[220px] sm:min-h-[260px] flex flex-col items-center justify-center text-center gap-4 bg-[#131315] shadow-none select-none">
            <div className="w-12 h-12 rounded-md bg-[#0B0B0C] border border-[#26262A] flex items-center justify-center text-[var(--gm-primary)] shadow-none">
              <Users size={22} />
            </div>
            <p className="text-sm sm:text-base text-slate-200 font-semibold leading-relaxed">
              Nenhum cliente encontrado.
            </p>
          </div>
        ) : (
          <div>
            <VirtualizedClientList
              items={filtered}
              expandedRows={expandedRows}
              toggleRow={toggleRow}
              tab={tab}
              isMobile={isMobile}
              avatarStyle={avatarStyle}
              restore={restore}
              confirmHardDelete={confirmHardDelete}
              setEditPageId={requestEditClient}
              openWhatsApp={openWhatsApp}
              copyToClipboard={copyToClipboard}
              setToast={setToast}
              softDelete={softDelete}
            />
          </div>
        )}
      </Page>

      {/* Toast simples */}
      {toast ? (
        <div
          style={{
            position: "fixed",
            bottom: 18,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 99999,
            padding: "10px 18px",
            borderRadius: 12,
            background: "#18181b",
            border: "1px solid rgba(255,255,255,0.12)",
            color: "#ffffff",
            boxShadow: "0 8px 30px rgba(0,0,0,0.5)",
            fontWeight: 800,
            fontSize: 13,
          }}
        >
          {toast}
        </div>
      ) : null}

      {/* Hard Delete Confirmation Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-[1000] bg-black/75 flex items-center justify-center p-4 backdrop-blur-sm" onClick={() => setDeleteConfirmId(null)}>
          <div className={`w-full max-w-sm rounded-lg overflow-hidden border border-[#26262A] shadow-2xl relative z-10 ${cardBase}`} onClick={e => e.stopPropagation()}>
            <div className="p-8 text-center">
              <div className="w-14 h-14 bg-[var(--gm-primary)]/10 rounded-md flex items-center justify-center mx-auto mb-6 border border-[var(--gm-primary)]/25 shadow-none">
                <Trash2 size={28} className="text-[var(--gm-primary)]" />
              </div>
              <h3 className="text-xl font-bold text-white mb-2">Excluir Definitivamente?</h3>
              <p className="text-slate-400 text-sm mb-8 leading-relaxed">
                Esta ação não pode ser desfeita. O cliente será removido permanentemente do sistema.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setDeleteConfirmId(null)}
                  className="flex-1 h-11 rounded-[6px] text-xs uppercase tracking-widest font-black border border-[#26262A] shadow-none bg-[#1B1B1E] hover:bg-[#26262A] text-white cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  <X size={15} />
                  <span>Cancelar</span>
                </button>
                <button
                  type="button"
                  onClick={hardDelete}
                  className="flex-1 h-11 rounded-[6px] text-xs uppercase tracking-widest font-black shadow-none bg-[var(--gm-btn-bg,var(--gm-primary,#FE540B))] text-[var(--gm-primary-foreground,#0b0b0c)] hover:brightness-110 cursor-pointer inline-flex items-center justify-center gap-2"
                >
                  <Trash2 size={15} />
                  <span>Excluir</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      <PlanLockedNotice
        variant="modal"
        isOpen={Boolean(lockModal)}
        onClose={() => setLockModal(null)}
        title={lockModal?.title || "Recurso Bloqueado"}
        reason={lockModal?.reason}
        requiredPlan={lockModal?.requiredPlan || "intermediario"}
        currentPlanName={subscription.planName}
        isExpired={isExpired}
      />
    </div>
  );
}
