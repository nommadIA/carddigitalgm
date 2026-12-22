import React, { useMemo, useState } from "react";
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  X,
  CreditCard,
  AlertCircle,
  Copy,
  Check,
  Repeat,
  ShieldCheck,
  Wallet,
  Loader2,
  UserCheck,
} from "lucide-react";
import {
  MpOrderRecord,
  MpOrderStatus,
  formatCurrencyBRL,
  verifyMercadoPagoOrder,
} from "../../lib/mercadoPagoClient";
import { pushToast } from "../../store/toast";
import { openWhatsapp } from "../../services/whatsApp";
import { WhatsAppIcon } from "../ui/WhatsAppIcon";

interface AdminMercadoPagoPanelProps {
  orders: MpOrderRecord[];
  loading: boolean;
  mpConfigured: boolean;
  mpMode: "live" | "sandbox" | "unconfigured";
  onRefresh: () => void;
  onOrderVerified: () => void;
  onManualApproveOrder: (order: MpOrderRecord) => void;
}

// Oculta somente os pedidos existentes durante a fase de testes. Os registros e
// assinaturas permanecem intactos no Supabase; novos pedidos continuam visíveis.
const HIDDEN_LEGACY_TEST_ORDER_IDS = new Set<string>([
  "faaf8dca-0d0a-4908-952d-2f52c0067948",
  "a867e38d-b32e-465b-a0ef-b6656be946a5",
  "15c404b7-4d53-42b8-8a47-47e5961c51b7",
  "95f237f6-3ba0-45da-adb1-1a2be6c446cb",
  "53191523-5482-4175-a88a-7727966ec0fa",
  "612ebbfd-ecb4-4261-9ceb-9e0b1134a31e",
  "b2041e9a-8ecb-4436-92f2-e75ae1702921",
  "6c388714-d9c3-4cd8-b9f7-a77b3ae5d564",
  "25e193bc-510f-4899-9d6c-7f67a8036b7f",
  "7b89becf-80ff-4287-9d8e-8ea109e9e5a0",
  "c620bec4-823a-4c22-a529-04a9a038cd2d",
  "6b34645a-1be7-498c-8068-a25fc2160915",
  "1dbdb874-9edc-4d40-ad88-15f67febc015",
  "301f2676-9848-4c7e-8619-4668886a04c1",
  "54cac44e-2588-4317-8204-d28635fef527",
  "3c7ff15a-6668-492c-a1e6-bf1a83b63acb",
  "4df56971-6211-468f-b7af-8386edf3a14c",
  "0a633554-97ec-4f87-8885-ed452c2cf6a6",
  "61130337-827e-4230-ab00-96776e2707ee",
  "5a443621-c071-46f8-90b9-ecc29ec09c52",
  "43198d42-924e-4302-baf8-c358a9b446dd",
  "7c775376-719f-4770-9046-b4ecdba41da0",
  "77e0a620-9623-4621-b50f-80033b1544a6",
  "c9976843-cb94-4d0d-9b50-4023ac53cb05",
]);

const STATUS_META: Record<
  MpOrderStatus,
  { label: string; badgeClass: string }
> = {
  approved: {
    label: "Aprovado",
    badgeClass:
      "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
  },
  pending: {
    label: "Pendente",
    badgeClass:
      "bg-amber-500/15 text-amber-300 border-amber-500/35",
  },
  rejected: {
    label: "Recusado",
    badgeClass: "bg-rose-500/15 text-rose-300 border-rose-500/35",
  },
  cancelled: {
    label: "Cancelado",
    badgeClass: "bg-zinc-500/15 text-zinc-300 border-zinc-500/35",
  },
  refunded: {
    label: "Estornado",
    badgeClass: "bg-purple-500/15 text-purple-300 border-purple-500/35",
  },
};

export default function AdminMercadoPagoPanel({
  orders,
  loading,
  mpConfigured,
  mpMode,
  onRefresh,
  onOrderVerified,
  onManualApproveOrder,
}: AdminMercadoPagoPanelProps) {
  const [statusFilter, setStatusFilter] = useState<"todos" | "approved" | "pending" | "failed">(
    "todos"
  );
  const [search, setSearch] = useState("");
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const webhookUrl = useMemo(() => {
    if (typeof window === "undefined") return "/api/mercadopago/webhook";
    return `${window.location.origin}/api/mercadopago/webhook`;
  }, []);

  const summary = useMemo(() => {
    let totalApprovedBRL = 0;
    let approvedCount = 0;
    let pendingCount = 0;
    let recurringCount = 0;

    for (const o of orders) {
      if (o.status === "approved") {
        approvedCount += 1;
        totalApprovedBRL += Number(o.amount) || 0;
      } else if (o.status === "pending") {
        pendingCount += 1;
      }
      if (o.billing_type === "recurring") {
        recurringCount += 1;
      }
    }

    return {
      totalApprovedBRL,
      approvedCount,
      pendingCount,
      recurringCount,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (HIDDEN_LEGACY_TEST_ORDER_IDS.has(o.id)) return false;
      if (statusFilter === "approved" && o.status !== "approved") return false;
      if (statusFilter === "pending" && o.status !== "pending") return false;
      if (
        statusFilter === "failed" &&
        o.status !== "rejected" &&
        o.status !== "cancelled" &&
        o.status !== "refunded"
      ) {
        return false;
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = [
          o.user_name,
          o.user_email,
          o.plan_name,
          o.id,
          o.mp_payment_id || "",
          o.mp_preapproval_id || "",
          o.payment_method || "",
          o.whatsapp || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [orders, statusFilter, search]);

  const handleCopyWebhook = async () => {
    try {
      await navigator.clipboard.writeText(webhookUrl);
      setCopiedWebhook(true);
      pushToast({
        title: "URL de Webhook copiada!",
        message: "Cole no painel de Webhooks do Mercado Pago para receber aprovações automáticas.",
        type: "success",
      });
      setTimeout(() => setCopiedWebhook(false), 2500);
    } catch {}
  };

  const handleVerifyOrder = async (order: MpOrderRecord) => {
    setVerifyingId(order.id);
    try {
      const res = await verifyMercadoPagoOrder({ orderId: order.id });
      if (res.ok && res.approved) {
        pushToast({
          title: "Pagamento Confirmado!",
          message:
            res.message ||
            `Plano ${order.plan_name} de ${order.user_name} liberado automaticamente.`,
          type: "success",
        });
        onOrderVerified();
      } else if (res.ok) {
        pushToast({
          title: "Status consultado no Mercado Pago",
          message: res.message || `Pedido segue com status "${res.order?.status || order.status}".`,
          type: "info",
        });
        onRefresh();
      } else {
        pushToast({
          title: "Falha ao consultar Mercado Pago",
          message: res.error || "Tente novamente em instantes.",
          type: "error",
        });
      }
    } finally {
      setVerifyingId(null);
    }
  };

  const handleContactBuyerWhatsapp = (order: MpOrderRecord) => {
    const phone = (order.whatsapp || "").replace(/\D/g, "");
    const text =
      order.status === "approved"
        ? `Olá ${order.user_name}! Confirmamos o seu pagamento do *Plano ${order.plan_name}* (${formatCurrencyBRL(order.amount)}) via Mercado Pago no CardDigital GM. Seu acesso já está 100% liberado!`
        : `Olá ${order.user_name}! Vi que você iniciou a assinatura do *Plano ${order.plan_name}* (${formatCurrencyBRL(order.amount)}) no CardDigital GM. Posso te ajudar a concluir seu pagamento?`;
    openWhatsapp(phone, text);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* 1. STATUS DA INTEGRAÇÃO MERCADO PAGO + URL WEBHOOK */}
      <div className="gm-adm-surface rounded-[18px] p-4 sm:p-5 border border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 border ${
              mpConfigured && mpMode === "live"
                ? "bg-emerald-500/15 border-emerald-500/35 text-emerald-400"
                : mpConfigured && mpMode === "sandbox"
                ? "bg-amber-500/15 border-amber-500/35 text-amber-400"
                : "bg-rose-500/15 border-rose-500/35 text-rose-400"
            }`}
          >
            <CreditCard size={18} />
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="gm-adm-title text-sm sm:text-[15px] font-black">
                Integração Mercado Pago
              </h3>
              {mpConfigured && mpMode === "live" ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                  Produção Ativa
                </span>
              ) : mpConfigured && mpMode === "sandbox" ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/35">
                  Modo Teste (Sandbox)
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider bg-rose-500/15 text-rose-300 border border-rose-500/35">
                  Aguardando Access Token
                </span>
              )}
            </div>
            <p className="text-xs text-[#9CA3AF] leading-relaxed">
              {mpConfigured
                ? "Pagamentos aprovados ativam o plano do usuário automaticamente e disparam notificação push em tempo real para a conta ADM."
                : "Adicione a variável MERCADOPAGO_ACCESS_TOKEN no Netlify (Site configuration -> Environment variables) para liberar cobranças reais."}
            </p>
          </div>
        </div>

        {/* Caixa copiável da URL de Webhook */}
        <div className="flex flex-col gap-1 shrink-0 lg:max-w-[360px] w-full">
          <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#9CA3AF]">
            URL do Webhook (Painel Mercado Pago)
          </span>
          <div className="flex items-center gap-1.5 bg-black/30 border border-white/[0.09] rounded-[10px] p-1.5">
            <code className="text-[11px] font-mono text-[#E5E7EB] truncate flex-1 px-1.5">
              {webhookUrl}
            </code>
            <button
              type="button"
              onClick={handleCopyWebhook}
              className="h-7 px-2.5 rounded-[7px] bg-[var(--gm-primary,#FE540B)] text-[#0B0B0C] font-black text-[11px] flex items-center gap-1 cursor-pointer shrink-0 hover:brightness-110 transition-all"
            >
              {copiedWebhook ? <Check size={12} /> : <Copy size={12} />}
              <span>{copiedWebhook ? "Copiado" : "Copiar"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. KPIs DE RECEITA E PEDIDOS MERCADO PAGO */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <div className="gm-adm-surface rounded-[16px] p-4 border border-emerald-500/25 flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF] font-semibold">
            <span>Receita Aprovada</span>
            <Wallet size={15} className="text-emerald-400" />
          </div>
          <span className="text-xl sm:text-2xl font-black text-emerald-400 tabular-nums">
            {formatCurrencyBRL(summary.totalApprovedBRL)}
          </span>
          <span className="text-[11px] text-[#9CA3AF]">Via Mercado Pago</span>
        </div>

        <div className="gm-adm-surface rounded-[16px] p-4 border border-white/[0.08] flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF] font-semibold">
            <span>Aprovados</span>
            <CheckCircle2 size={15} className="text-emerald-400" />
          </div>
          <span className="gm-adm-title text-xl sm:text-2xl font-black tabular-nums">
            {summary.approvedCount}
          </span>
          <span className="text-[11px] text-[#9CA3AF]">Liberados automaticamente</span>
        </div>

        <div className="gm-adm-surface rounded-[16px] p-4 border border-white/[0.08] flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF] font-semibold">
            <span>Pendentes</span>
            <Clock size={15} className="text-amber-400" />
          </div>
          <span className="gm-adm-title text-xl sm:text-2xl font-black tabular-nums">
            {summary.pendingCount}
          </span>
          <span className="text-[11px] text-[#9CA3AF]">Aguardando pagamento</span>
        </div>

        <div className="gm-adm-surface rounded-[16px] p-4 border border-white/[0.08] flex flex-col gap-1.5">
          <div className="flex items-center justify-between text-xs text-[#9CA3AF] font-semibold">
            <span>Recorrentes</span>
            <Repeat size={15} className="text-sky-400" />
          </div>
          <span className="gm-adm-title text-xl sm:text-2xl font-black tabular-nums">
            {summary.recurringCount}
          </span>
          <span className="text-[11px] text-[#9CA3AF]">Cartão automático</span>
        </div>
      </div>

      {/* 3. BARRA DE FILTROS & PESQUISA */}
      <div className="gm-adm-surface gm-adm-toolbar">
        <div className="gm-adm-tabs-scroll no-scrollbar" role="tablist" aria-label="Filtrar pagamentos Mercado Pago">
          {[
            { id: "todos", label: "Todos", count: orders.length },
            { id: "approved", label: "Aprovados", count: summary.approvedCount },
            { id: "pending", label: "Pendentes", count: summary.pendingCount },
            {
              id: "failed",
              label: "Recusados / Outros",
              count: orders.length - summary.approvedCount - summary.pendingCount,
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id as any)}
              className={`gm-adm-tab ${statusFilter === tab.id ? "is-active" : ""}`}
            >
              <span>{tab.label}</span>
              <span className="gm-adm-tab-count">{tab.count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <div className="gm-adm-search-wrap flex-1">
            <Search size={15} className="gm-adm-search-icon" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar comprador, e-mail, plano ou ID..."
              className="gm-adm-input"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Limpar busca"
                className="gm-adm-search-clear"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="h-10 px-3.5 rounded-[12px] bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.1] text-xs font-bold text-white flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
            title="Recarregar pedidos"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span className="hidden sm:inline">Atualizar</span>
          </button>
        </div>
      </div>

      {/* 4. LISTA DE PEDIDOS MERCADO PAGO */}
      <div className="gm-adm-surface rounded-[18px] border border-white/[0.08] overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.07] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-[3.5px] h-4 rounded-full bg-[var(--gm-primary,#FE540B)]" />
            <h3 className="gm-adm-title text-sm sm:text-[15px] font-bold">
              Histórico de Pagamentos & Assinaturas ({filteredOrders.length})
            </h3>
          </div>
        </div>

        {loading && orders.length === 0 ? (
          <div className="p-10 flex flex-col items-center justify-center gap-2 text-[#9CA3AF] text-xs">
            <Loader2 size={22} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
            <span>Carregando transações do Mercado Pago...</span>
          </div>
        ) : filteredOrders.length === 0 ? (
          <div className="p-10 flex flex-col items-center justify-center text-center gap-2 text-[#9CA3AF]">
            <ShieldCheck size={28} className="text-white/25" />
            <p className="text-sm font-bold text-white/80">Nenhum pedido encontrado</p>
            <p className="text-xs max-w-md">
              Assim que um usuário clicar em assinar um plano pelo Mercado Pago, o pedido aparecerá
              aqui em tempo real junto com a notificação no seu aparelho.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {filteredOrders.map((order) => {
              const meta = STATUS_META[order.status] || STATUS_META.pending;
              const isVerifying = verifyingId === order.id;
              const createdStr = order.created_at
                ? new Date(order.created_at).toLocaleString("pt-BR", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "-";
              const expiresStr = order.expires_at
                ? new Date(order.expires_at).toLocaleDateString("pt-BR")
                : null;

              return (
                <div
                  key={order.id}
                  className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 hover:bg-white/[0.02] transition-colors"
                >
                  {/* Dados do Comprador + Plano */}
                  <div className="flex flex-col gap-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="gm-adm-title text-[14px] font-black truncate">
                        {order.user_name || order.user_email}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase tracking-wider border ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-bold bg-[var(--gm-primary,#FE540B)]/15 text-[var(--gm-primary,#FE540B)] border border-[var(--gm-primary,#FE540B)]/30">
                        Plano {order.plan_name} · {order.period_days}d
                      </span>
                      <span className="px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold bg-white/[0.06] text-[#CBD5E1] border border-white/[0.08]">
                        {order.billing_type === "recurring"
                          ? "Recorrente (Cartão)"
                          : order.payment_method || "Avulso (Pix/Cartão)"}
                      </span>
                    </div>

                    <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[11.5px] text-[#9CA3AF]">
                      <span className="truncate">{order.user_email}</span>
                      {order.whatsapp && (
                        <>
                          <span className="opacity-40">•</span>
                          <span className="font-mono">{order.whatsapp}</span>
                        </>
                      )}
                      <span className="opacity-40">•</span>
                      <span className="tabular-nums">Criado: {createdStr}</span>
                      {expiresStr && (
                        <>
                          <span className="opacity-40">•</span>
                          <span className="text-emerald-400 font-semibold tabular-nums">
                            Ativo até {expiresStr}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[10.5px] font-mono text-[#71717A]">
                      <span>Pedido: {order.id}</span>
                      {order.mp_payment_id && <span>MP Pagamento: #{order.mp_payment_id}</span>}
                      {order.mp_preapproval_id && (
                        <span>MP Assinatura: {order.mp_preapproval_id}</span>
                      )}
                    </div>
                  </div>

                  {/* Valor + Ações */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 lg:gap-4 shrink-0">
                    <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-1">
                      <span className="text-lg font-black text-white tabular-nums">
                        {formatCurrencyBRL(order.amount)}
                      </span>
                      <span className="text-[10.5px] text-[#9CA3AF]">
                        {order.billing_type === "recurring" ? "Assinatura MP" : "Checkout Pro"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {order.status !== "approved" && (
                        <button
                          type="button"
                          disabled={isVerifying}
                          onClick={() => handleVerifyOrder(order)}
                          className="h-9 px-3 rounded-[9px] bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                          title="Consultar agora na API oficial do Mercado Pago"
                        >
                          {isVerifying ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <RefreshCw size={13} />
                          )}
                          <span>Verificar no MP</span>
                        </button>
                      )}

                      {order.status !== "approved" && (
                        <button
                          type="button"
                          onClick={() => onManualApproveOrder(order)}
                          className="h-9 px-3 rounded-[9px] bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                          title="Liberar acesso manualmente para este usuário"
                        >
                          <UserCheck size={13} />
                          <span>Liberar</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleContactBuyerWhatsapp(order)}
                        className="h-9 px-3 rounded-[9px] bg-[#25D366]/12 hover:bg-[#25D366]/22 border border-[#25D366]/35 text-[#25D366] font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors"
                        title="Falar com o assinante no WhatsApp"
                      >
                        <WhatsAppIcon size={13} className="shrink-0" />
                        <span>WhatsApp</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
