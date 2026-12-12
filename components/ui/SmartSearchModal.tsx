import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Search,
  X,
  LayoutGrid,
  FileText,
  Users,
  Receipt,
  ShoppingCart,
  StickyNote,
  Wallet,
  Smartphone,
  Crown,
  Settings,
  ShieldCheck,
  Plus,
  Loader2,
  ChevronRight,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../store/AuthContext";
import { usePlanAccess } from "../../hooks/usePlanAccess";
import { preloadRoute } from "../../lib/routePreloader";

type SearchCategory = "all" | "pages" | "budgets" | "clients" | "notes" | "expenses" | "market";

interface SearchResultItem {
  id: string;
  category: Exclude<SearchCategory, "all">;
  title: string;
  subtitle: string;
  badge?: string;
  to: string;
  color: string;
  keywords?: string;
  icon: React.ComponentType<any>;
}

interface SmartSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface CachedRecords {
  tenantId: string;
  fetchedAt: number;
  items: SearchResultItem[];
}

let recordsCache: CachedRecords | null = null;
const CACHE_TTL_MS = 60_000;

function normalizeText(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function formatBRL(amount: number | null | undefined): string {
  const num = Number(amount || 0);
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

const CATEGORY_TABS: Array<{ key: SearchCategory; label: string }> = [
  { key: "all", label: "Tudo" },
  { key: "pages", label: "Módulos" },
  { key: "budgets", label: "Orçamentos" },
  { key: "clients", label: "Clientes" },
  { key: "notes", label: "Notas" },
  { key: "expenses", label: "Despesas" },
  { key: "market", label: "Mercado" },
];

export const SmartSearchModal: React.FC<SmartSearchModalProps> = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { tenantId } = useAuth();
  const { isSuperAdmin } = usePlanAccess();

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<SearchCategory>("all");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [loadingRecords, setLoadingRecords] = useState(false);
  const [remoteItems, setRemoteItems] = useState<SearchResultItem[]>([]);
  const [isResizing, setIsResizing] = useState(false);
  const [customHeight, setCustomHeight] = useState<number | null>(null);
  const [customMaxHeight, setCustomMaxHeight] = useState<number | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startY: number;
    startH: number;
  }>({ active: false, pointerId: null, startY: 0, startH: 0 });

  const staticItems = useMemo<SearchResultItem[]>(() => {
    const items: SearchResultItem[] = [
      {
        id: "action-new-budget",
        category: "pages",
        title: "Novo Orçamento",
        subtitle: "Criar proposta ou orçamento rápido",
        badge: "Ação",
        to: "/budgets?new=true",
        color: "#fb923c",
        keywords: "criar adicionar proposta orcamento venda cobranca novo",
        icon: Plus,
      },
      {
        id: "page-dashboard",
        category: "pages",
        title: "Início · Dashboard",
        subtitle: "Visão geral, relógio, métricas e resumo",
        badge: "Página",
        to: "/",
        color: "#4ade80",
        keywords: "home painel inicio dashboard metricas resumo relogio",
        icon: LayoutGrid,
      },
      {
        id: "page-budgets",
        category: "pages",
        title: "Orçamentos",
        subtitle: "Gerenciar propostas, status, PDF e WhatsApp",
        badge: "Página",
        to: "/budgets",
        color: "#fb923c",
        keywords: "orcamentos propostas pdf aprovar fila servicos vendas",
        icon: FileText,
      },
      {
        id: "page-clients",
        category: "pages",
        title: "Clientes",
        subtitle: "Cadastro CRM, telefones e contatos",
        badge: "Página",
        to: "/clients",
        color: "#38bdf8",
        keywords: "clientes crm contatos telefone whatsapp cadastro pessoas",
        icon: Users,
      },
      {
        id: "page-expenses",
        category: "pages",
        title: "Despesas",
        subtitle: "Contas a pagar, custos fixos e saídas",
        badge: "Página",
        to: "/expenses",
        color: "#f87171",
        keywords: "despesas gastos contas pagar custos saidas boletos",
        icon: Receipt,
      },
      {
        id: "page-market",
        category: "pages",
        title: "Mercado",
        subtitle: "Lista de compras e itens do mercado",
        badge: "Página",
        to: "/market",
        color: "#fbbf24",
        keywords: "mercado compras lista supermercado itens estoque",
        icon: ShoppingCart,
      },
      {
        id: "page-notes",
        category: "pages",
        title: "Notas",
        subtitle: "Anotações rápidas, lembretes e ideias",
        badge: "Página",
        to: "/notes",
        color: "#a78bfa",
        keywords: "notas bloco anotacoes lembretes tarefas texto",
        icon: StickyNote,
      },
      {
        id: "page-financial",
        category: "pages",
        title: "Financeiro",
        subtitle: "Faturamento, entradas, lucros e gráficos",
        badge: "Página",
        to: "/financial",
        color: "#34d399",
        keywords: "financeiro faturamento receita caixa lucro graficos pix dinheiro",
        icon: Wallet,
      },
      {
        id: "page-bio",
        category: "pages",
        title: "Minha Bio",
        subtitle: "Cartão digital público e links",
        badge: "Página",
        to: "/minha-bio",
        color: "#22d3ee",
        keywords: "bio cartao digital linktree links perfil publico",
        icon: Smartphone,
      },
      {
        id: "page-plans",
        category: "pages",
        title: "Planos",
        subtitle: "Assinatura, limites e upgrade do sistema",
        badge: "Página",
        to: "/planos",
        color: "#facc15",
        keywords: "planos assinatura pro upgrade pagamento licenca",
        icon: Crown,
      },
      {
        id: "page-settings",
        category: "pages",
        title: "Configurações",
        subtitle: "Logo oficial, cores, empresa, timbrado e preferências",
        badge: "Página",
        to: "/configuracoes",
        color: "#f472b6",
        keywords: "configuracoes ajustes tema cor logo oficial empresa senha pin",
        icon: Settings,
      },
    ];

    if (isSuperAdmin) {
      items.push({
        id: "page-admin",
        category: "pages",
        title: "ADM Master",
        subtitle: "Gestão de usuários, acessos e administração global",
        badge: "ADM",
        to: "/admin/usuarios",
        color: "#60a5fa",
        keywords: "adm admin master usuarios gestao permissoes",
        icon: ShieldCheck,
      });
    }

    return items;
  }, [isSuperAdmin]);

  // Busca inteligente em segundo plano nos registros reais do tenant
  useEffect(() => {
    if (!isOpen) return;

    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 60);

    if (!tenantId) {
      return () => window.clearTimeout(timer);
    }

    if (
      recordsCache &&
      recordsCache.tenantId === tenantId &&
      Date.now() - recordsCache.fetchedAt < CACHE_TTL_MS
    ) {
      setRemoteItems(recordsCache.items);
      return () => window.clearTimeout(timer);
    }

    let cancelled = false;
    setLoadingRecords(true);

    Promise.all([
      supabase
        .from("budgets")
        .select("id, client_name, service_name, status, total_amount")
        .eq("tenant_id", tenantId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("clients")
        .select("id, name, phone, email")
        .eq("tenant_id", tenantId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("notes")
        .select("id, title, content")
        .eq("tenant_id", tenantId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("expenses")
        .select("id, description, category, amount")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(30),
      supabase
        .from("shopping_items")
        .select("id, name, category")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(30),
    ])
      .then(([budgetsRes, clientsRes, notesRes, expensesRes, marketRes]) => {
        if (cancelled) return;
        const collected: SearchResultItem[] = [];

        (budgetsRes.data || []).forEach((b: any) => {
          collected.push({
            id: `budget-${b.id}`,
            category: "budgets",
            title: b.client_name || "Orçamento sem cliente",
            subtitle: `${b.service_name || "Serviço"} · ${formatBRL(b.total_amount)}`,
            badge: b.status || "Orçamento",
            to: "/budgets",
            color: "#fb923c",
            keywords: `${b.client_name || ""} ${b.service_name || ""} ${b.status || ""} orcamento`,
            icon: FileText,
          });
        });

        (clientsRes.data || []).forEach((c: any) => {
          collected.push({
            id: `client-${c.id}`,
            category: "clients",
            title: c.name || "Cliente",
            subtitle: [c.phone, c.email].filter(Boolean).join(" · ") || "Cliente cadastrado",
            badge: "Cliente",
            to: "/clients",
            color: "#38bdf8",
            keywords: `${c.name || ""} ${c.phone || ""} ${c.email || ""} cliente`,
            icon: Users,
          });
        });

        (notesRes.data || []).forEach((n: any) => {
          const preview = String(n.content || "").replace(/\s+/g, " ").slice(0, 72);
          collected.push({
            id: `note-${n.id}`,
            category: "notes",
            title: n.title || "Nota sem título",
            subtitle: preview || "Anotação salva",
            badge: "Nota",
            to: "/notes",
            color: "#a78bfa",
            keywords: `${n.title || ""} ${preview} nota`,
            icon: StickyNote,
          });
        });

        (expensesRes.data || []).forEach((e: any) => {
          collected.push({
            id: `expense-${e.id}`,
            category: "expenses",
            title: e.description || "Despesa",
            subtitle: `${e.category || "Geral"} · ${formatBRL(e.amount)}`,
            badge: "Despesa",
            to: "/expenses",
            color: "#f87171",
            keywords: `${e.description || ""} ${e.category || ""} despesa gasto`,
            icon: Receipt,
          });
        });

        (marketRes.data || []).forEach((m: any) => {
          collected.push({
            id: `market-${m.id}`,
            category: "market",
            title: m.name || "Item de mercado",
            subtitle: m.category || "Lista de compras",
            badge: "Mercado",
            to: "/market",
            color: "#fbbf24",
            keywords: `${m.name || ""} ${m.category || ""} mercado compra`,
            icon: ShoppingCart,
          });
        });

        recordsCache = {
          tenantId,
          fetchedAt: Date.now(),
          items: collected,
        };
        setRemoteItems(collected);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingRecords(false);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isOpen, tenantId]);

  // Reset de estado ao fechar
  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setCategory("all");
      setSelectedIndex(0);
      setCustomHeight(null);
      setCustomMaxHeight(null);
      setIsResizing(false);
    }
  }, [isOpen]);

  const filteredResults = useMemo(() => {
    const allItems = [...staticItems, ...remoteItems];
    const byCategory =
      category === "all" ? allItems : allItems.filter((item) => item.category === category);

    const normalizedQuery = normalizeText(query);
    if (!normalizedQuery) {
      return category === "all" ? staticItems.slice(0, 10) : byCategory.slice(0, 12);
    }

    const terms = normalizedQuery.split(/\s+/).filter(Boolean);

    return byCategory
      .map((item) => {
        const titleNorm = normalizeText(item.title);
        const subtitleNorm = normalizeText(item.subtitle);
        const keywordsNorm = normalizeText(item.keywords || "");
        const haystack = `${titleNorm} ${subtitleNorm} ${keywordsNorm}`;

        let score = 0;
        for (const term of terms) {
          if (titleNorm.startsWith(term)) score += 6;
          else if (titleNorm.includes(term)) score += 4;
          else if (subtitleNorm.includes(term)) score += 2;
          else if (keywordsNorm.includes(term)) score += 1.5;
          else if (!haystack.includes(term)) return null;
        }
        return { item, score };
      })
      .filter((entry): entry is { item: SearchResultItem; score: number } => entry !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 16)
      .map((entry) => entry.item);
  }, [staticItems, remoteItems, category, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, category]);

  const handleSelectItem = (item: SearchResultItem) => {
    preloadRoute(item.to.split("?")[0]);
    onClose();
    if (item.to === "/budgets?new=true") {
      if (window.location.pathname === "/budgets") {
        window.dispatchEvent(new CustomEvent("gm:open-new-budget"));
      } else {
        navigate("/budgets?new=true", { state: { openNew: Date.now() } });
      }
      return;
    }
    navigate(item.to);
  };

  // Arraste vertical pela barra fina inferior (mouse e touch)
  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const sheet = sheetRef.current;
    if (!sheet) return;
    e.preventDefault();
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      startY: e.clientY,
      startH: sheet.getBoundingClientRect().height,
    };
    setIsResizing(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const sheet = sheetRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId || !sheet) return;
    const top = sheet.getBoundingClientRect().top;
    const maxH = Math.max(260, window.innerHeight - top - 16);
    const nextH = Math.max(190, Math.min(maxH, drag.startH + (e.clientY - drag.startY)));
    setCustomMaxHeight(maxH);
    setCustomHeight(Math.round(nextH));
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    drag.active = false;
    setIsResizing(false);
    if (drag.pointerId !== null) {
      try {
        e.currentTarget.releasePointerCapture(drag.pointerId);
      } catch {}
      drag.pointerId = null;
    }
  };

  // Navegação por teclado (ESC, setas, Enter)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          filteredResults.length > 0 ? (prev + 1) % filteredResults.length : 0
        );
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((prev) =>
          filteredResults.length > 0
            ? (prev - 1 + filteredResults.length) % filteredResults.length
            : 0
        );
      } else if (e.key === "Enter" && filteredResults[selectedIndex]) {
        e.preventDefault();
        handleSelectItem(filteredResults[selectedIndex]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, filteredResults, selectedIndex, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="smart-search-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="ss-ov fixed inset-0 z-[1000010] flex flex-col items-center px-3 pt-[calc(58px+env(safe-area-inset-top,0px))] sm:pt-[72px] pb-[calc(20px+env(safe-area-inset-bottom,0px))]"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={sheetRef}
            key="smart-search-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Pesquisa inteligente no app"
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 560, damping: 38, mass: 0.6 }}
            style={
              customHeight !== null
                ? {
                    height: `${customHeight}px`,
                    maxHeight: customMaxHeight ? `${customMaxHeight}px` : undefined,
                  }
                : undefined
            }
            className={`gm-smart-search-panel ss-sheet liquid-glass has-q${
              isResizing ? " is-resizing" : ""
            }`}
          >
            {/* Campo de busca superior */}
            <div className="ss-head">
              <Search size={20} strokeWidth={2.2} className="ss-ico shrink-0" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Pesquisar módulos, clientes, orçamentos, notas..."
                className="ss-in"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
              />
              {loadingRecords && (
                <Loader2 size={16} className="animate-spin opacity-75 shrink-0" />
              )}
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Limpar pesquisa"
                  className="ss-x shrink-0"
                >
                  <X size={14} strokeWidth={2.2} />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar pesquisa"
                className="ss-x shrink-0"
              >
                <X size={15} strokeWidth={2.2} />
              </button>
            </div>

            {/* Filtros rápidos em cápsulas uniformes de ponta a ponta */}
            <div className="ss-cats no-scrollbar" role="tablist" aria-label="Filtrar por módulo">
              {CATEGORY_TABS.map((tab) => {
                const active = category === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCategory(tab.key)}
                    className={`ss-cat-pill${active ? " is-active" : ""}`}
                  >
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Lista de resultados inteligentes */}
            <div className="ss-res">
              <div className="ss-sec-head">
                <span className="ss-sec-label">
                  {!query && category === "all"
                    ? "Acesso rápido"
                    : CATEGORY_TABS.find((t) => t.key === category)?.label || "Resultados"}
                </span>
                <span className="ss-sec-count tabular-nums">
                  {filteredResults.length} {filteredResults.length === 1 ? "item" : "itens"}
                </span>
              </div>

              {filteredResults.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-1.5">
                  <p className="text-[14.5px] font-semibold">Nenhum resultado encontrado</p>
                  <p className="text-[12.5px] opacity-75">
                    Tente buscar por nome de cliente, serviço, página ou nota.
                  </p>
                </div>
              ) : (
                filteredResults.map((item, idx) => {
                  const Icon = item.icon;
                  const isHighlighted = idx === selectedIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setSelectedIndex(idx)}
                      onClick={() => handleSelectItem(item)}
                      style={{ "--ss-c": item.color } as React.CSSProperties}
                      className={`ss-item${isHighlighted ? " sel" : ""}`}
                    >
                      <span className="ss-ic-box" aria-hidden="true">
                        <Icon size={20} strokeWidth={2} />
                      </span>

                      <span className="ss-tx">
                        <span className="ss-title">{item.title}</span>
                        <span className="ss-desc">{item.subtitle}</span>
                      </span>

                      <span className="ss-meta">
                        {item.badge && <span className="ss-cat">{item.badge}</span>}
                        <ChevronRight size={15} strokeWidth={2} className="ss-chev" aria-hidden="true" />
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            {/* Barra fina inferior para expandir / diminuir verticalmente */}
            <div
              className="ss-resize"
              title="Arraste para expandir ou diminuir"
              onPointerDown={handleResizePointerDown}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
            >
              <span className="ss-resize-bar" />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export default SmartSearchModal;
