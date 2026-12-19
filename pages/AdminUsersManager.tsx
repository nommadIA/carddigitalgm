import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import { 
  Users, ShieldCheck, Clock, CheckCircle2, AlertTriangle, AlertCircle, 
  Search, RefreshCw, Calendar, Plus, ChevronRight, 
  Crown, Check, X, ShieldAlert, ArrowLeft, Trash2, KeyRound, ExternalLink, Copy,
  Phone, Mail, CheckCheck, PauseCircle, Layers, ArrowUpRight, Bell, Send, CreditCard
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { 
  fetchConsolidatedUsers, RegisteredUserRecord, approveUserAccess, 
  extendUserTrial, expireUserAccess, deleteUserFromRegistry, UserSubscriptionStatus 
} from "../lib/adminUsersService";
import { PlanId, PLANS_DATA } from "../lib/subscriptionPlans";
import { pushToast } from "../store/toast";
import { openWhatsapp } from "../services/whatsApp";
import { isUserAdminEmail } from "../constants";
import { sendRemoteUserNotification } from "../lib/syncHub";
import { WhatsAppIcon } from "../components/ui/WhatsAppIcon";
import { BannerSlotIcon, TopBannerBackground } from "../components/banners/GlobalBannerOverlay";
import { fetchAdminMercadoPagoOrders, type MpOrderRecord } from "../lib/mercadoPagoClient";
import AdminMercadoPagoPanel from "../components/admin/AdminMercadoPagoPanel";

function formatPhoneBR(value: string) {
  const digits = (value || "").replace(/\D/g, "").slice(0, 11);
  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export default function AdminUsersManager() {
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();

  const [usersList, setUsersList] = useState<RegisteredUserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<"todos" | "solicitou_liberacao" | "teste" | "ativo" | "expirado">("todos");

  // Aba principal do painel: Usuários & Assinaturas vs Pagamentos Mercado Pago
  const [activeSection, setActiveSection] = useState<"users" | "mercadopago">("users");
  const [mpOrders, setMpOrders] = useState<MpOrderRecord[]>([]);
  const [mpLoading, setMpLoading] = useState(false);
  const [mpConfigured, setMpConfigured] = useState(false);
  const [mpMode, setMpMode] = useState<"live" | "sandbox" | "unconfigured">("unconfigured");

  // Modais de ação administrativa
  const [approvalModalUser, setApprovalModalUser] = useState<RegisteredUserRecord | null>(null);
  const [selectedPlanForApproval, setSelectedPlanForApproval] = useState<PlanId>("intermediario");
  const [approvalDurationDays, setApprovalDurationDays] = useState<number>(30);
  const [adminNotes, setAdminNotes] = useState<string>("");
  const [isProcessingAction, setIsProcessingAction] = useState(false);

  // Notificações simultâneas no Modal de Liberação
  const [approvalPhone, setApprovalPhone] = useState<string>("");
  const [approvalSendWhatsApp, setApprovalSendWhatsApp] = useState<boolean>(true);
  const [approvalSendSystem, setApprovalSendSystem] = useState<boolean>(true);

  // Modal estender teste
  const [extendModalUser, setExtendModalUser] = useState<RegisteredUserRecord | null>(null);
  const [extraTrialDays, setExtraTrialDays] = useState<number>(7);
  const [extendPhone, setExtendPhone] = useState<string>("");
  const [extendSendWhatsApp, setExtendSendWhatsApp] = useState<boolean>(true);
  const [extendSendSystem, setExtendSendSystem] = useState<boolean>(true);

  // Modal deletar usuário
  const [deleteModalUser, setDeleteModalUser] = useState<RegisteredUserRecord | null>(null);

  // Modal disparo de notificação direta no app do usuário
  const [notifyModalUser, setNotifyModalUser] = useState<RegisteredUserRecord | null>(null);
  const [notifyTitle, setNotifyTitle] = useState<string>("");
  const [notifyMessage, setNotifyMessage] = useState<string>("");
  const [notifyUrl, setNotifyUrl] = useState<string>("/planos");
  const [notifyType, setNotifyType] = useState<"system" | "direct" | "update">("direct");
  const [activeNotifyPreset, setActiveNotifyPreset] = useState<"vencimento" | "pagamento" | "mudanca_plano" | "aviso_geral" | null>(null);
  const [isSendingNotify, setIsSendingNotify] = useState<boolean>(false);

  const loadMpOrders = async () => {
    setMpLoading(true);
    try {
      const res = await fetchAdminMercadoPagoOrders();
      if (res.ok) {
        setMpOrders(res.orders);
        setMpConfigured(res.configured);
        setMpMode(res.mode);
      }
    } catch (err) {
      console.error("Erro ao carregar pedidos Mercado Pago:", err);
    } finally {
      setMpLoading(false);
    }
  };

  const loadUsers = async () => {
    setLoading(true);
    try {
      const data = await fetchConsolidatedUsers();
      setUsersList(data);
    } catch (err) {
      console.error("Erro ao carregar usuários:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshAll = () => {
    void loadUsers();
    void loadMpOrders();
  };

  useEffect(() => {
    void loadUsers();
    void loadMpOrders();

    const handleRegistryUpdated = (e: any) => {
      if (e?.detail) setUsersList(e.detail);
    };
    window.addEventListener("gm_users_registry_updated", handleRegistryUpdated);
    return () => {
      window.removeEventListener("gm_users_registry_updated", handleRegistryUpdated);
    };
  }, []);

  useEffect(() => {
    if (!approvalModalUser && !extendModalUser && !deleteModalUser && !notifyModalUser) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (notifyModalUser) {
        setNotifyModalUser(null);
        return;
      }
      if (deleteModalUser) {
        setDeleteModalUser(null);
        return;
      }
      if (extendModalUser) {
        setExtendModalUser(null);
        return;
      }
      if (approvalModalUser) setApprovalModalUser(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [approvalModalUser, extendModalUser, deleteModalUser, notifyModalUser]);

  // Estatísticas e contadores
  const stats = useMemo(() => {
    const total = usersList.length;
    const pendingApproval = usersList.filter((u) => u.status === "solicitou_liberacao").length;
    const inTrial = usersList.filter((u) => u.status === "teste").length;
    const active = usersList.filter((u) => u.status === "ativo").length;
    const expired = usersList.filter((u) => u.status === "expirado").length;
    return { total, pendingApproval, inTrial, active, expired };
  }, [usersList]);

  // Lista filtrada
  const filteredUsers = useMemo(() => {
    return usersList.filter((u) => {
      // Filtro por tab
      if (selectedFilter !== "todos" && u.status !== selectedFilter) {
        return false;
      }

      // Filtro por busca de texto
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = u.name.toLowerCase().includes(q);
        const matchEmail = u.email.toLowerCase().includes(q);
        const matchPlan = u.planName.toLowerCase().includes(q);
        return matchName || matchEmail || matchPlan;
      }

      return true;
    });
  }, [usersList, selectedFilter, searchQuery]);

  const handleCopyEmail = (email: string) => {
    navigator.clipboard.writeText(email);
    pushToast({
      title: "E-mail Copiado!",
      message: email,
      type: "success",
    });
  };

  const handleOpenApprovalModal = (userRecord: RegisteredUserRecord) => {
    setApprovalModalUser(userRecord);
    setSelectedPlanForApproval(userRecord.requestedPlanId || userRecord.planId !== "adm" ? (userRecord.requestedPlanId || (userRecord.planId as PlanId)) : "intermediario");
    setApprovalDurationDays(30);
    setAdminNotes("");
    setApprovalPhone(userRecord.phone ? formatPhoneBR(userRecord.phone) : "");
    setApprovalSendWhatsApp(true);
    setApprovalSendSystem(true);
  };

  const handleManualApproveMpOrder = (order: MpOrderRecord) => {
    const existingUser = usersList.find(
      (u) => u.email.toLowerCase() === order.user_email.toLowerCase()
    );
    const targetRecord: RegisteredUserRecord = existingUser || {
      id: order.user_id || `mp_${order.id}`,
      email: order.user_email,
      name: order.user_name || order.user_email.split("@")[0],
      tenantId: order.tenant_id || undefined,
      phone: order.whatsapp || undefined,
      planId: order.plan_id,
      planName: PLANS_DATA[order.plan_id]?.name || order.plan_name,
      daysRemaining: 0,
      requestedPlanId: order.plan_id,
      status: "solicitou_liberacao",
      createdAt: order.created_at,
      expiresAt: new Date().toISOString(),
    };
    setApprovalModalUser(targetRecord);
    setSelectedPlanForApproval(order.plan_id);
    setApprovalDurationDays(order.period_days || 30);
    setAdminNotes(`Pedido Mercado Pago: ${order.id}`);
    setApprovalPhone(order.whatsapp ? formatPhoneBR(order.whatsapp) : targetRecord.phone ? formatPhoneBR(targetRecord.phone) : "");
    setApprovalSendWhatsApp(true);
    setApprovalSendSystem(true);
  };

  const handleOpenExtendModal = (userRecord: RegisteredUserRecord) => {
    setExtendModalUser(userRecord);
    setExtraTrialDays(7);
    setExtendPhone(userRecord.phone ? formatPhoneBR(userRecord.phone) : "");
    setExtendSendWhatsApp(true);
    setExtendSendSystem(true);
  };

  const handleConfirmApproval = async () => {
    if (!approvalModalUser) return;
    setIsProcessingAction(true);
    const planName = PLANS_DATA[selectedPlanForApproval].name;
    const isPlanSwitch =
      approvalModalUser.status === "ativo" &&
      approvalModalUser.planId !== "adm" &&
      approvalModalUser.planId !== selectedPlanForApproval;
    const wasPendingPayment = approvalModalUser.status === "solicitou_liberacao";

    const ok = await approveUserAccess(approvalModalUser.email, selectedPlanForApproval, approvalDurationDays, adminNotes);
    setIsProcessingAction(false);

    if (ok) {
      let systemNotifResult: { ok: boolean; dbSaved: boolean; realtimeSent: boolean } | null = null;

      // 1. Notificação Direcionada ao App / Dispositivo Instalado do Usuário
      if (approvalSendSystem) {
        try {
          const notifTitle = wasPendingPayment
            ? `Pagamento Confirmado · Plano ${planName} Liberado! 🚀`
            : isPlanSwitch
            ? `Seu Plano foi Alterado para ${planName}! 🔄`
            : `Plano ${planName} Ativado no App! 🚀`;

          const notifMessage = wasPendingPayment
            ? `Seu pagamento foi confirmado! O Plano ${planName} está ativo por ${approvalDurationDays} dias no seu CardDigital GM.`
            : isPlanSwitch
            ? `Sua assinatura foi alterada para o Plano ${planName} com validade de ${approvalDurationDays} dias. Recursos atualizados no seu app!`
            : `Seu Plano ${planName} foi liberado por ${approvalDurationDays} dias no CardDigital GM! Todas as funcionalidades correspondentes já estão ativas.`;

          systemNotifResult = await sendRemoteUserNotification({
            targetTenantId: approvalModalUser.tenantId || null,
            targetEmail: approvalModalUser.email,
            title: notifTitle,
            message: notifMessage,
            type: "system",
            url: "/planos",
            createdBy: user?.email || "gmedificacao@gmail.com",
          });
        } catch (err) {
          console.warn("Aviso ao disparar notificação no app do usuário:", err);
        }
      }

      // 2. Notificação no WhatsApp do Usuário
      if (approvalSendWhatsApp) {
        try {
          const appUrl = window.location.origin;
          const phoneTarget = (approvalPhone || approvalModalUser.phone || "").replace(/\D/g, "");
          const text = `Olá, *${approvalModalUser.name}*! 👋\n\n` +
            `🎉 *Seu acesso ao CardDigital GM foi liberado com sucesso!*\n\n` +
            `📦 *Plano Ativado:* ${planName}\n` +
            `⏳ *Validade:* ${approvalDurationDays} dias\n` +
            `✨ *Status:* 100% Desbloqueado e Pronto para Uso\n\n` +
            `Você já pode emitir orçamentos em PDF A4 timbrado, gerenciar clientes e usar todas as ferramentas:\n` +
            `🔗 ${appUrl}\n\n` +
            `Qualquer dúvida ou suporte, estamos à sua disposição!`;
          
          openWhatsapp(phoneTarget || "5598984242784", text);
        } catch (err) {
          console.warn("Aviso ao abrir WhatsApp:", err);
        }
      }

      const appNotifStatus = approvalSendSystem
        ? systemNotifResult?.dbSaved
          ? "Notificação enviada e salva na fila do app do usuário."
          : systemNotifResult?.realtimeSent
          ? "Notificação enviada ao app em tempo real."
          : "Execute o SQL de notificações no Supabase para entrega offline."
        : "Notificação interna do app desmarcada.";

      pushToast({
        title: "Acesso Liberado com Sucesso!",
        message: `${approvalModalUser.name} atualizado no plano ${planName} (${approvalDurationDays}d). ${appNotifStatus}`,
        type: "success",
      });
      setApprovalModalUser(null);
      loadUsers();
    } else {
      pushToast({
        title: "Erro ao liberar",
        message: "Não foi possível atualizar o plano do usuário.",
        type: "error",
      });
    }
  };

  const handleConfirmExtendTrial = async () => {
    if (!extendModalUser) return;
    setIsProcessingAction(true);
    const ok = await extendUserTrial(extendModalUser.email, extraTrialDays);
    setIsProcessingAction(false);

    if (ok) {
      // 1. Notificação Direcionada ao App / Dispositivo Instalado do Usuário
      if (extendSendSystem) {
        try {
          await sendRemoteUserNotification({
            targetTenantId: extendModalUser.tenantId || null,
            targetEmail: extendModalUser.email,
            title: "Período de Teste Estendido! ⏳",
            message: `Você ganhou mais +${extraTrialDays} dias de degustação no CardDigital GM! Aproveite para criar orçamentos e gerenciar clientes.`,
            type: "system",
            url: "/planos",
            createdBy: user?.email || "gmedificacao@gmail.com",
          });
        } catch (err) {
          console.warn("Aviso ao disparar notificação no app do usuário:", err);
        }
      }

      // 2. Notificação no WhatsApp do Usuário
      if (extendSendWhatsApp) {
        try {
          const appUrl = window.location.origin;
          const phoneTarget = (extendPhone || extendModalUser.phone || "").replace(/\D/g, "");
          const text = `Olá, *${extendModalUser.name}*! 👋\n\n` +
            `🎁 *Boas notícias! Seu período de teste no CardDigital GM foi estendido!*\n\n` +
            `⏳ *Dias Adicionais Concedidos:* +${extraTrialDays} dias de cortesia gratuita\n` +
            `✨ *Acesso:* 100% Liberado no Sistema\n\n` +
            `Aproveite para criar orçamentos profissionais, testar materiais e fechar novas obras:\n` +
            `🔗 ${appUrl}\n\n` +
            `Desejamos muito sucesso na sua produção!`;

          openWhatsapp(phoneTarget || "5598984242784", text);
        } catch (err) {
          console.warn("Aviso ao abrir WhatsApp:", err);
        }
      }

      pushToast({
        title: "Período de Teste Estendido!",
        message: `Adicionados +${extraTrialDays} dias de teste para ${extendModalUser.name}. Notificação enviada ao app do usuário!`,
        type: "success",
      });
      setExtendModalUser(null);
      loadUsers();
    } else {
      pushToast({
        title: "Erro ao estender",
        message: "Não foi possível estender o teste do usuário.",
        type: "error",
      });
    }
  };

  const handleConfirmExpireUser = async (userRecord: RegisteredUserRecord) => {
    if (confirm(`Tem certeza que deseja bloquear/expirar o acesso de ${userRecord.name} (${userRecord.email})?`)) {
      const ok = await expireUserAccess(userRecord.email);
      if (ok) {
        try {
          await sendRemoteUserNotification({
            targetTenantId: userRecord.tenantId || null,
            targetEmail: userRecord.email,
            title: "Plano Pausado / Expirado ⚠️",
            message: "Seu plano ou período de acesso no CardDigital GM foi encerrado ou pausado. Acesse a tela de Planos para renovar ou reativar.",
            type: "system",
            url: "/planos",
            createdBy: user?.email || "gmedificacao@gmail.com",
          });
        } catch {}

        pushToast({
          title: "Acesso Expirado",
          message: `O acesso do usuário ${userRecord.email} foi encerrado e o aviso enviado ao app.`,
          type: "info",
        });
        loadUsers();
      }
    }
  };

  const applyNotifyPreset = (
    preset: "vencimento" | "pagamento" | "mudanca_plano" | "aviso_geral",
    target: RegisteredUserRecord
  ) => {
    setActiveNotifyPreset(preset);
    if (preset === "vencimento") {
      setNotifyTitle("Aviso de Vencimento de Plano ⏳");
      setNotifyMessage(
        `Olá ${target.name}! Seu plano ${target.planName} no CardDigital GM está próximo do vencimento ou pendente de renovação. Acesse a aba Planos para manter tudo ativo.`
      );
      setNotifyUrl("/planos");
      setNotifyType("system");
    } else if (preset === "pagamento") {
      setNotifyTitle("Pagamento Confirmado no Sistema ✅");
      setNotifyMessage(
        `Olá ${target.name}! Confirmamos o recebimento do seu pagamento no CardDigital GM. Seu plano ${target.planName} segue ativo e liberado no app.`
      );
      setNotifyUrl("/planos");
      setNotifyType("system");
    } else if (preset === "mudanca_plano") {
      setNotifyTitle("Atualização de Plano Aplicada 🔄");
      setNotifyMessage(
        `Olá ${target.name}! Houve uma atualização no seu plano (${target.planName}) dentro do CardDigital GM. Confira seus novos recursos na tela de Planos.`
      );
      setNotifyUrl("/planos");
      setNotifyType("system");
    } else {
      setNotifyTitle("Aviso Importante · CardDigital GM 🔔");
      setNotifyMessage(
        `Olá ${target.name}! Temos uma atualização importante para a sua conta no aplicativo CardDigital GM.`
      );
      setNotifyUrl("/");
      setNotifyType("direct");
    }
  };

  const handleOpenNotifyModal = (userRecord: RegisteredUserRecord) => {
    setNotifyModalUser(userRecord);
    if (userRecord.status === "solicitou_liberacao") {
      applyNotifyPreset("pagamento", userRecord);
    } else if (userRecord.status === "expirado") {
      applyNotifyPreset("vencimento", userRecord);
    } else {
      applyNotifyPreset("aviso_geral", userRecord);
    }
  };

  const handleConfirmDirectNotify = async () => {
    if (!notifyModalUser) return;
    if (!notifyTitle.trim() || !notifyMessage.trim()) {
      pushToast({
        title: "Campos obrigatórios",
        message: "Preencha o título e a mensagem da notificação.",
        type: "error",
      });
      return;
    }

    setIsSendingNotify(true);
    const result = await sendRemoteUserNotification({
      targetTenantId: notifyModalUser.tenantId || null,
      targetEmail: notifyModalUser.email,
      title: notifyTitle.trim(),
      message: notifyMessage.trim(),
      type: notifyType,
      url: notifyUrl || "/planos",
      createdBy: user?.email || "gmedificacao@gmail.com",
    });
    setIsSendingNotify(false);

    if (result.ok) {
      pushToast({
        title: "Notificação Disparada!",
        message: result.dbSaved
          ? `Aviso enviado para o app de ${notifyModalUser.name} (entrega em tempo real + fila garantida para dispositivo instalado).`
          : `Aviso transmitido em tempo real para o dispositivo de ${notifyModalUser.name}.`,
        type: "success",
      });
      setNotifyModalUser(null);
    } else {
      pushToast({
        title: "Atenção na entrega",
        message: "Verifique se o SQL de user_notifications já foi executado no seu Supabase.",
        type: "error",
      });
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!deleteModalUser) return;
    setIsProcessingAction(true);
    const ok = await deleteUserFromRegistry(deleteModalUser.email);
    setIsProcessingAction(false);

    if (ok) {
      pushToast({
        title: "Usuário Removido",
        message: `${deleteModalUser.name} foi removido da lista administrativa.`,
        type: "info",
      });
      setDeleteModalUser(null);
      loadUsers();
    }
  };

  const handleContactWhatsApp = (userRecord: RegisteredUserRecord) => {
    const text = `Olá ${userRecord.name}! Aqui é da administração do aplicativo CardDigital GM. Estamos entrando em contato a respeito da sua conta (${userRecord.email}). Como podemos te ajudar?`;
    openWhatsapp(userRecord.phone || "5598984242784", text);
  };

  const hasActiveFilter = selectedFilter !== "todos" || searchQuery.trim().length > 0;

  return (
    <div className="gm-adm-page w-full min-h-screen pb-8 text-[#F4F7FA] select-none space-y-4 sm:space-y-5">
      {/* 1. TOP HERO HEADER */}
      <section
        aria-label="Cabeçalho Administrativo"
        className="gm-enf-hero gm-page-hero relative overflow-hidden"
      >
        <TopBannerBackground slotId="hero_admin" />
        <div className="relative z-10 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3.5 sm:gap-5 w-full">
          <div className="gm-hero-brand-row flex items-center gap-3 sm:gap-5 w-full lg:w-auto min-w-0 pr-7 sm:pr-0">
            <Link
              to="/"
              className="gm-hero-icon-box w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] rounded-[15px] sm:rounded-[18px] flex items-center justify-center transition-transform active:scale-95 cursor-pointer shrink-0 overflow-hidden"
              title="Voltar ao Dashboard"
            >
              <BannerSlotIcon
                slotId="hero_admin"
                fallback={<ArrowLeft size={20} strokeWidth={2.3} />}
              />
            </Link>
            <div className="flex flex-col items-start justify-center min-w-0 flex-1 text-left">
              <h1 className="flex items-center gap-2 truncate max-w-full md:whitespace-normal [text-wrap:balance]">
                <span className="truncate">Gestão de Usuários</span>
                <ShieldCheck size={20} className="hidden sm:inline text-white shrink-0" />
              </h1>
              <div className="gm-hero-kicker flex items-center gap-2 flex-wrap leading-tight mt-0.5">
                <span>Módulo Master ADM</span>
                <span className="hidden md:inline opacity-65">·</span>
                <span className="hidden md:inline opacity-90">gmedificacao@gmail.com</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2">
                <span className="gm-hero-badge-dark inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-extrabold tabular-nums leading-snug">
                  {stats.total} {stats.total === 1 ? "usuário" : "usuários"}
                </span>
                <span className="gm-hero-badge-glass inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-bold tabular-nums leading-snug">
                  {stats.pendingApproval} {stats.pendingApproval === 1 ? "solicitação" : "solicitações"}
                </span>
              </div>
            </div>
          </div>

          <div className="gm-hero-desktop-actions hidden md:flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleRefreshAll}
              disabled={loading || mpLoading}
              className="forge-btn forge-btn--secondary !h-11 !px-4 !rounded-[14px] text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              title="Atualizar usuários e pagamentos Mercado Pago"
            >
              <RefreshCw size={14} className={loading || mpLoading ? "animate-spin" : ""} />
              <span>Atualizar</span>
            </button>

            <Link
              to="/planos"
              className="forge-btn forge-btn--primary !h-11 !px-4 !rounded-[14px] text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
              title="Gerenciar valores e chaves Pix"
            >
              <Crown size={15} className="stroke-[2.2]" />
              <span>Preços & Pix dos Planos</span>
            </Link>
          </div>
        </div>
      </section>

      {/* AÇÕES MOBILE FORA E ABAIXO DO BANNER SUPERIOR */}
      <div className="grid grid-cols-2 gap-2.5 md:hidden">
        <button
          type="button"
          onClick={handleRefreshAll}
          disabled={loading || mpLoading}
          className="gm-adm-mobile-top-btn gm-adm-surface"
          title="Atualizar usuários e pagamentos Mercado Pago"
        >
          <RefreshCw size={15} className={`gm-adm-refresh-ico shrink-0 ${loading || mpLoading ? "animate-spin" : ""}`} />
          <span className="gm-adm-title truncate">Atualizar</span>
        </button>

        <Link
          to="/planos"
          className="gm-adm-mobile-top-btn gm-adm-mobile-top-btn--primary"
          title="Gerenciar valores e chaves Pix"
        >
          <Crown size={15} className="stroke-[2.2] shrink-0" />
          <span className="truncate">Preços & Pix</span>
        </Link>
      </div>

      {/* SELETOR DE SEÇÃO: USUÁRIOS & ASSINATURAS | PAGAMENTOS MERCADO PAGO */}
      <div className="gm-adm-surface rounded-[16px] p-1.5 border border-white/[0.08] grid grid-cols-2 gap-1.5">
        <button
          type="button"
          onClick={() => setActiveSection("users")}
          className={`h-11 px-3 sm:px-4 rounded-[12px] font-bold text-xs sm:text-[13px] flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeSection === "users"
              ? "bg-[var(--gm-primary,#FE540B)] text-[#0B0B0C] shadow-sm"
              : "text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white"
          }`}
        >
          <Users size={15} className="shrink-0" />
          <span className="truncate">Usuários & Assinaturas</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono font-black tabular-nums ${
              activeSection === "users"
                ? "bg-black/20 text-[#0B0B0C]"
                : "bg-white/[0.08] text-white"
            }`}
          >
            {stats.total}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveSection("mercadopago");
            void loadMpOrders();
          }}
          className={`h-11 px-3 sm:px-4 rounded-[12px] font-bold text-xs sm:text-[13px] flex items-center justify-center gap-2 transition-all cursor-pointer ${
            activeSection === "mercadopago"
              ? "bg-[var(--gm-primary,#FE540B)] text-[#0B0B0C] shadow-sm"
              : "text-[#CBD5E1] hover:bg-white/[0.05] hover:text-white"
          }`}
        >
          <CreditCard size={15} className="shrink-0" />
          <span className="truncate">Pagamentos Mercado Pago</span>
          <span
            className={`px-2 py-0.5 rounded-full text-[10.5px] font-mono font-black tabular-nums ${
              activeSection === "mercadopago"
                ? "bg-black/20 text-[#0B0B0C]"
                : mpOrders.some((o) => o.status === "pending")
                ? "bg-amber-500/25 text-amber-300"
                : "bg-white/[0.08] text-white"
            }`}
          >
            {mpOrders.length}
          </span>
        </button>
      </div>

      {activeSection === "mercadopago" ? (
        <AdminMercadoPagoPanel
          orders={mpOrders}
          loading={mpLoading}
          mpConfigured={mpConfigured}
          mpMode={mpMode}
          onRefresh={() => void loadMpOrders()}
          onOrderVerified={handleRefreshAll}
          onManualApproveOrder={handleManualApproveMpOrder}
        />
      ) : (
        <>
      {/* 2. RESUMO EXECUTIVO (KPIs INTERATIVOS — MOBILE COMPACTO SEM TRUNCAMENTO / DESKTOP 5 COLUNAS) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 sm:gap-3.5">
        {[
          {
            id: "todos" as const,
            label: "Total de usuários",
            value: stats.total,
            sub: "Cadastrados no app",
            icon: Users,
            tone: "primary" as const,
            urgent: false,
            heroMobile: true,
          },
          {
            id: "solicitou_liberacao" as const,
            label: "Solicitações",
            value: stats.pendingApproval,
            sub: stats.pendingApproval > 0 ? "Aguardando aval" : "Sem pendências",
            icon: Bell,
            tone: stats.pendingApproval > 0 ? ("amber" as const) : ("neutral" as const),
            urgent: stats.pendingApproval > 0,
            heroMobile: false,
          },
          {
            id: "teste" as const,
            label: "Em teste",
            value: stats.inTrial,
            sub: "Degustação 7d",
            icon: Clock,
            tone: "sky" as const,
            urgent: false,
            heroMobile: false,
          },
          {
            id: "ativo" as const,
            label: "Ativos",
            value: stats.active,
            sub: "Planos vigentes",
            icon: CheckCircle2,
            tone: "emerald" as const,
            urgent: false,
            heroMobile: false,
          },
          {
            id: "expirado" as const,
            label: "Expirados",
            value: stats.expired,
            sub: "Planos vencidos",
            icon: AlertTriangle,
            tone: "rose" as const,
            urgent: false,
            heroMobile: false,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          const isSelected = selectedFilter === kpi.id;
          return (
            <button
              key={kpi.id}
              type="button"
              onClick={() => setSelectedFilter(kpi.id)}
              className={`gm-adm-kpi ${
                kpi.heroMobile ? "col-span-2 sm:col-span-1 gm-adm-kpi--hero-mobile" : ""
              } ${isSelected ? "is-selected" : kpi.urgent ? "is-urgent" : ""}`}
            >
              {kpi.heroMobile ? (
                <>
                  {/* Versão mobile horizontal enxuta (< sm) */}
                  <div className="flex sm:hidden items-center justify-between gap-3 w-full">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`gm-adm-kpi-icon gm-adm-tone--${kpi.tone}`}>
                        <Icon size={17} strokeWidth={2.2} />
                      </span>
                      <div className="flex flex-col items-start min-w-0">
                        <span className="gm-adm-kpi-label">{kpi.label}</span>
                        <span className="gm-adm-kpi-sub">{kpi.sub}</span>
                      </div>
                    </div>
                    <span className="gm-adm-kpi-value gm-adm-kpi-value--hero shrink-0">{kpi.value}</span>
                  </div>

                  {/* Versão tablet/desktop padrão (sm+) */}
                  <div className="hidden sm:flex flex-col justify-between gap-3 w-full h-full">
                    <div className="gm-adm-kpi-top">
                      <span className="gm-adm-kpi-label">{kpi.label}</span>
                      <span className={`gm-adm-kpi-icon gm-adm-tone--${kpi.tone}`}>
                        <Icon size={16} strokeWidth={2.2} />
                      </span>
                    </div>
                    <div className="gm-adm-kpi-mid">
                      <span className="gm-adm-kpi-value">{kpi.value}</span>
                    </div>
                    <span className="gm-adm-kpi-sub">{kpi.sub}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="gm-adm-kpi-top">
                    <span className="gm-adm-kpi-label">{kpi.label}</span>
                    <span className={`gm-adm-kpi-icon gm-adm-tone--${kpi.tone}`}>
                      <Icon size={16} strokeWidth={2.2} />
                    </span>
                  </div>

                  <div className="gm-adm-kpi-mid">
                    <span className={`gm-adm-kpi-value ${kpi.urgent ? "is-urgent-val" : ""}`}>
                      {kpi.value}
                    </span>
                  </div>

                  <span className={`gm-adm-kpi-sub ${kpi.urgent ? "is-urgent-sub" : ""}`}>
                    {kpi.sub}
                  </span>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* 3. BARRA DE FILTROS & PESQUISA PREMIUM */}
      <div className="gm-adm-surface gm-adm-toolbar">
        <div className="gm-adm-tabs-scroll no-scrollbar" role="tablist" aria-label="Filtrar usuários por status">
          {[
            { id: "todos", label: "Todos", count: stats.total },
            { id: "solicitou_liberacao", label: "Solicitações", count: stats.pendingApproval, highlight: true },
            { id: "teste", label: "Em teste", count: stats.inTrial },
            { id: "ativo", label: "Ativos", count: stats.active },
            { id: "expirado", label: "Expirados", count: stats.expired },
          ].map((tab) => {
            const isSelected = selectedFilter === tab.id;
            const isAmberActive = isSelected && tab.highlight && stats.pendingApproval > 0;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedFilter(tab.id as any)}
                className={`gm-adm-tab ${
                  isAmberActive
                    ? "is-active-amber"
                    : isSelected
                    ? "is-active"
                    : ""
                }`}
              >
                <span>{tab.label}</span>
                <span className="gm-adm-tab-count">{tab.count}</span>
              </button>
            );
          })}
        </div>

        <div className="gm-adm-search-wrap">
          <Search size={15} className="gm-adm-search-icon" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por nome, e-mail ou plano..."
            className="gm-adm-input"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Limpar busca"
              className="gm-adm-search-clear"
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>

      {/* 4. DIRETÓRIO DE USUÁRIOS — DESKTOP ALINHADO POR COLUNA FIXA + MOBILE CASCATA PREMIUM */}
      <div className="gm-adm-surface gm-adm-directory">
        {/* Cabeçalho limpo da lista */}
        <div className="gm-adm-dir-header">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-[3.5px] h-4 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
            <h2 className="gm-adm-title text-[15px] sm:text-[16px] font-bold tracking-[-0.015em] truncate">
              Usuários & Assinaturas
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSelectedFilter("todos");
                  setSearchQuery("");
                }}
                className="gm-adm-reset-btn"
              >
                Limpar
              </button>
            )}
            <span className="gm-adm-count-chip">
              {filteredUsers.length} {filteredUsers.length === 1 ? "conta" : "contas"}
            </span>
          </div>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2.5">
            <div className="gm-adm-empty-icon">
              <Users size={22} />
            </div>
            <p className="gm-adm-title text-[14.5px] font-bold">Nenhum usuário encontrado</p>
            <p className="gm-adm-muted text-[12.5px] max-w-xs mx-auto">
              Ajuste o filtro ou limpe a busca para visualizar todas as contas cadastradas.
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSelectedFilter("todos");
                  setSearchQuery("");
                }}
                className="gm-adm-btn gm-adm-btn--soft mx-auto mt-2"
              >
                Mostrar todos os usuários
              </button>
            )}
          </div>
        ) : (
          <>
            {/* DESKTOP VIEW (lg+): Colunas com largura exata e alinhamento vertical perfeito */}
            <div className="hidden lg:block">
              <div className="gm-adm-grid-row gm-adm-table-head">
                <span>Usuário</span>
                <span>Plano & Cadastro</span>
                <span>Status</span>
                <span className="text-right">Ações</span>
              </div>

              <div className="gm-adm-rows">
                {filteredUsers.map((u, idx) => {
                  const isMaster = u.status === "adm" || isUserAdminEmail(u.email);
                  const isPending = u.status === "solicitou_liberacao";
                  const isTrial = u.status === "teste";
                  const isActive = u.status === "ativo";
                  const isExpired = u.status === "expirado";

                  let formattedDate = "—";
                  try {
                    if (u.createdAt) {
                      const d = new Date(u.createdAt);
                      formattedDate = d.toLocaleDateString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "numeric",
                      });
                    }
                  } catch {}

                  return (
                    <div
                      key={`${u.id || "usr"}-${(u.email || "").toLowerCase()}-${idx}`}
                      className={`gm-adm-grid-row gm-adm-row ${isPending ? "is-pending" : ""}`}
                    >
                      {/* Col 1: Avatar + Nome + E-mail */}
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div
                          className={`gm-adm-avatar-box ${
                            isMaster ? "is-master" : isPending ? "is-pending" : ""
                          }`}
                        >
                          {u.name ? u.name.slice(0, 2).toUpperCase() : u.email.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="gm-adm-title text-[13.5px] font-bold truncate leading-snug">
                              {u.name}
                            </span>
                            {isMaster && (
                              <span className="gm-adm-master-chip">Master</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                            <span className="gm-adm-muted text-[12px] truncate">{u.email}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyEmail(u.email)}
                              className="gm-adm-copy-btn"
                              title="Copiar e-mail"
                              aria-label="Copiar e-mail"
                            >
                              <Copy size={12} />
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Col 2: Plano & Data de Cadastro */}
                      <div className="min-w-0">
                        <div className="gm-adm-title text-[13px] font-semibold truncate leading-snug">
                          {isPending && u.requestedPlanId
                            ? `Solicitou: ${PLANS_DATA[u.requestedPlanId]?.name || "Criador"}`
                            : u.planName}
                        </div>
                        <div className="gm-adm-muted text-[11.5px] mt-0.5 flex items-center gap-1.5 truncate tabular-nums">
                          <span>
                            {isMaster
                              ? "Desenvolvedor"
                              : isPending
                              ? "Aguardando aval"
                              : isTrial
                              ? "Teste 7 dias"
                              : "Assinatura mensal"}
                          </span>
                          <span aria-hidden="true" className="opacity-45">·</span>
                          <span>{formattedDate}</span>
                        </div>
                      </div>

                      {/* Col 3: Status Moderno (Sem dot pulsante) */}
                      <div className="min-w-0 flex items-center">
                        {isMaster && (
                          <span className="gm-adm-status gm-adm-status--master">
                            <ShieldCheck size={13} className="shrink-0" />
                            <span>Acesso Master</span>
                          </span>
                        )}

                        {isPending && (
                          <div className="inline-flex flex-col items-start gap-1">
                            <span className="gm-adm-status gm-adm-status--pending">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                              <span>Solicitou liberação</span>
                            </span>
                            {u.requestedAt && (
                              <span className="gm-adm-pix-note pl-2 leading-none">
                                Pix anexado
                              </span>
                            )}
                          </div>
                        )}

                        {isTrial && (
                          <span className="gm-adm-status gm-adm-status--trial">
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                            <span>Em teste · {u.daysRemaining}d</span>
                          </span>
                        )}

                        {isActive && !isMaster && (
                          <span className="gm-adm-status gm-adm-status--active">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                            <span>Ativo · {u.daysRemaining}d</span>
                          </span>
                        )}

                        {isExpired && (
                          <span className="gm-adm-status gm-adm-status--expired">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
                            <span>Expirado</span>
                          </span>
                        )}
                      </div>

                      {/* Col 4: Ações Compactas & 100% Alinhadas */}
                      <div className="flex items-center justify-end gap-1.5">
                        {!isMaster ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleOpenApprovalModal(u)}
                              className={`gm-adm-btn ${
                                isPending ? "gm-adm-btn--primary" : "gm-adm-btn--plan"
                              }`}
                              title="Liberar ou alterar plano do usuário"
                            >
                              <Check size={13.5} strokeWidth={2.6} className="shrink-0" />
                              <span>{isPending ? "Liberar" : "Plano"}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenExtendModal(u)}
                              className="gm-adm-btn gm-adm-btn--soft group"
                              title="Estender período de teste"
                            >
                              <Plus size={13} className="gm-adm-plus-ico group-hover:rotate-90 transition-transform duration-200 shrink-0" />
                              <span>Teste</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleContactWhatsApp(u)}
                              className="gm-adm-icon-btn gm-adm-icon-btn--whatsapp"
                              title="Contatar no WhatsApp Oficial"
                              aria-label="Contatar no WhatsApp Oficial"
                            >
                              <WhatsAppIcon size={15} className="text-[#25D366]" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleOpenNotifyModal(u)}
                              className="gm-adm-icon-btn gm-adm-icon-btn--notify"
                              title="Enviar notificação no app do usuário"
                              aria-label="Enviar notificação no app do usuário"
                            >
                              <Bell size={14.5} />
                            </button>

                            {isActive && (
                              <button
                                type="button"
                                onClick={() => handleConfirmExpireUser(u)}
                                className="gm-adm-icon-btn gm-adm-icon-btn--pause"
                                title="Pausar / Expirar Acesso"
                                aria-label="Pausar / Expirar Acesso"
                              >
                                <AlertTriangle size={14.5} />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setDeleteModalUser(u)}
                              className="gm-adm-icon-btn gm-adm-icon-btn--delete"
                              title="Excluir Usuário"
                              aria-label="Excluir Usuário"
                            >
                              <Trash2 size={14.5} />
                            </button>
                          </>
                        ) : (
                          <span className="gm-adm-protected-tag">
                            <ShieldCheck size={13} className="shrink-0" />
                            <span>Conta protegida</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* MOBILE VIEW (< lg): Cards em Cascata Touch-Friendly com Distribuição Premium */}
            <div className="lg:hidden gm-adm-mobile-cascade">
              {filteredUsers.map((u, idx) => {
                const isMaster = u.status === "adm" || isUserAdminEmail(u.email);
                const isPending = u.status === "solicitou_liberacao";
                const isTrial = u.status === "teste";
                const isActive = u.status === "ativo";
                const isExpired = u.status === "expirado";

                let formattedDate = "—";
                try {
                  if (u.createdAt) {
                    const d = new Date(u.createdAt);
                    formattedDate = d.toLocaleDateString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                    });
                  }
                } catch {}

                const stackOffset = Math.min(idx, 5) * 12;

                return (
                  <article
                    key={`m-${u.id || "usr"}-${(u.email || "").toLowerCase()}-${idx}`}
                    style={
                      {
                        "--adm-stack-top": `calc(68px + env(safe-area-inset-top, 0px) + ${stackOffset}px)`,
                        "--adm-stack-z": `${10 + idx}`,
                      } as React.CSSProperties
                    }
                    className={`gm-adm-mobile-card ${isPending ? "is-pending" : ""}`}
                  >
                    {/* Topo do Card: Avatar + Nome/Email + Status */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div
                          className={`gm-adm-avatar-box ${
                            isMaster ? "is-master" : isPending ? "is-pending" : ""
                          }`}
                        >
                          {u.name ? u.name.slice(0, 2).toUpperCase() : u.email.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="gm-adm-title text-[14.5px] font-bold truncate leading-tight">
                            {u.name}
                          </div>
                          <div className="flex items-center gap-1 mt-0.5 min-w-0">
                            <span className="gm-adm-muted text-[11.5px] truncate">{u.email}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyEmail(u.email)}
                              className="gm-adm-copy-btn"
                              aria-label="Copiar e-mail"
                            >
                              <Copy size={11.5} />
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 pt-0.5">
                        {isMaster && (
                          <span className="gm-adm-status gm-adm-status--master gm-adm-status--sm">
                            <ShieldCheck size={11.5} />
                            <span>Master</span>
                          </span>
                        )}
                        {isPending && (
                          <span className="gm-adm-status gm-adm-status--pending gm-adm-status--sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                            <span>Pendente</span>
                          </span>
                        )}
                        {isTrial && (
                          <span className="gm-adm-status gm-adm-status--trial gm-adm-status--sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                            <span>Teste · {u.daysRemaining}d</span>
                          </span>
                        )}
                        {isActive && !isMaster && (
                          <span className="gm-adm-status gm-adm-status--active gm-adm-status--sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                            <span>Ativo · {u.daysRemaining}d</span>
                          </span>
                        )}
                        {isExpired && (
                          <span className="gm-adm-status gm-adm-status--expired gm-adm-status--sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                            <span>Expirado</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Metadados estruturados em 2 colunas: Plano vs Cadastro */}
                    <div className="gm-adm-mobile-info-grid">
                      <div className="min-w-0">
                        <span className="gm-adm-meta-kicker">
                          {isPending ? "Solicitação" : "Plano"}
                        </span>
                        <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                          <span className="gm-adm-title text-[12.5px] font-semibold truncate">
                            {isPending && u.requestedPlanId
                              ? PLANS_DATA[u.requestedPlanId]?.name || "Criador"
                              : u.planName}
                          </span>
                          {isPending && u.requestedAt && (
                            <span className="gm-adm-pix-pill shrink-0">Pix</span>
                          )}
                        </div>
                      </div>

                      <div className="min-w-0 text-right">
                        <span className="gm-adm-meta-kicker">Cadastro</span>
                        <div className="gm-adm-muted text-[12px] font-medium flex items-center justify-end gap-1 mt-0.5 tabular-nums">
                          <Calendar size={11} className="gm-adm-cal-ico shrink-0" />
                          <span>{formattedDate}</span>
                        </div>
                      </div>
                    </div>

                    {/* Ações Touch-Friendly com Hierarquia Clara */}
                    {!isMaster ? (
                      <div className="space-y-2 pt-0.5">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenApprovalModal(u)}
                            className={`gm-adm-mobile-btn ${
                              isPending ? "gm-adm-btn--primary" : "gm-adm-btn--plan"
                            }`}
                          >
                            <Check size={14} strokeWidth={2.6} />
                            <span>{isPending ? "Liberar acesso" : "Alterar plano"}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenExtendModal(u)}
                            className="gm-adm-mobile-btn gm-adm-btn--soft"
                          >
                            <Plus size={14} className="gm-adm-plus-ico" />
                            <span>Estender teste</span>
                          </button>
                        </div>

                        <div className={`gm-adm-mobile-utils grid gap-1.5 ${isActive ? "grid-cols-4" : "grid-cols-3"}`}>
                          <button
                            type="button"
                            onClick={() => handleContactWhatsApp(u)}
                            className="gm-adm-mobile-sub-btn gm-adm-icon-btn--whatsapp"
                            title="WhatsApp"
                          >
                            <WhatsAppIcon size={14} className="text-[#25D366] shrink-0" />
                            <span className={isActive ? "text-[10.5px]" : ""}>WhatsApp</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenNotifyModal(u)}
                            className="gm-adm-mobile-sub-btn gm-adm-icon-btn--notify"
                            title="Notificar"
                          >
                            <Bell size={13.5} className="shrink-0" />
                            <span className={isActive ? "text-[10.5px]" : ""}>Notificar</span>
                          </button>

                          {isActive && (
                            <button
                              type="button"
                              onClick={() => handleConfirmExpireUser(u)}
                              className="gm-adm-mobile-sub-btn gm-adm-icon-btn--pause"
                              title="Pausar / Expirar"
                            >
                              <AlertTriangle size={13.5} className="shrink-0" />
                              <span className="text-[10.5px]">Pausar</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setDeleteModalUser(u)}
                            className="gm-adm-mobile-sub-btn gm-adm-icon-btn--delete"
                            title="Excluir"
                          >
                            <Trash2 size={13.5} className="shrink-0" />
                            <span className={isActive ? "text-[10.5px]" : ""}>Excluir</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="gm-adm-protected-mobile">
                        <ShieldCheck size={14} className="shrink-0" />
                        <span>Conta administrativa protegida</span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
        </>
      )}

      {/* =========================================================================
          MODAIS ADMINISTRATIVOS (DARK + LIGHT MODE PARITY & FIELD DISTRIBUTION)
         ========================================================================= */}

      {/* MODAL 1: LIBERAR ACESSO / APROVAR PLANO */}
      {approvalModalUser && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center p-3.5 sm:p-4 bg-black/72 backdrop-blur-md animate-fade-in"
          onClick={() => setApprovalModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "560px", width: "100%" }}
            className="gm-adm-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gm-adm-modal-header">
              <div className="flex items-center gap-3 min-w-0">
                <div className="gm-adm-modal-icon gm-adm-modal-icon--emerald">
                  <ShieldCheck size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="gm-adm-modal-title">Liberar Acesso</h3>
                  <p className="gm-adm-modal-subtitle">
                    Escolha o plano e a validade da assinatura
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setApprovalModalUser(null)}
                className="gm-adm-modal-close"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 max-h-[82dvh] overflow-y-auto">
              {/* Resumo do Usuário */}
              <div className="gm-adm-modal-user-card">
                <div className="w-10 h-10 rounded-xl bg-[var(--gm-primary,#FE540B)] text-white font-bold text-sm flex items-center justify-center shrink-0">
                  {approvalModalUser.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="gm-adm-title font-bold text-[13.5px] truncate">{approvalModalUser.name}</span>
                  <span className="gm-adm-muted text-[12px] truncate">{approvalModalUser.email}</span>
                </div>
              </div>

              {/* Escolha do Plano */}
              <div className="space-y-2">
                <label className="gm-adm-field-label">Plano a liberar</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(["basico", "intermediario", "avancado"] as PlanId[]).map((pid) => {
                    const p = PLANS_DATA[pid];
                    const isSel = selectedPlanForApproval === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setSelectedPlanForApproval(pid)}
                        className={`gm-adm-modal-plan-card ${isSel ? "is-selected" : ""}`}
                      >
                        <div className="flex sm:flex-col items-center sm:items-start justify-between gap-2 w-full">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`gm-adm-plan-dot ${isSel ? "is-selected" : ""}`} />
                            <span className="gm-adm-title text-[12.5px] font-bold truncate">{p.name}</span>
                          </div>
                          <div className="flex sm:flex-col items-baseline sm:items-start gap-1 sm:gap-0 shrink-0 sm:mt-1.5">
                            <span className="gm-adm-title text-[14px] font-extrabold tabular-nums">
                              R$ {p.price.toFixed(2)}
                            </span>
                            <span className="gm-adm-muted text-[11px]">/mês</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Período de Validade (Sempre 3 colunas equilibradas) */}
              <div className="space-y-2">
                <label className="gm-adm-field-label">Validade</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { days: 30, title: "30 dias", sub: "1 mês" },
                    { days: 90, title: "90 dias", sub: "3 meses" },
                    { days: 365, title: "365 dias", sub: "1 ano" },
                  ].map((item) => (
                    <button
                      key={item.days}
                      type="button"
                      onClick={() => setApprovalDurationDays(item.days)}
                      className={`gm-adm-modal-choice gm-adm-modal-choice--emerald ${
                        approvalDurationDays === item.days ? "is-selected" : ""
                      }`}
                    >
                      <span className="text-[13px] font-bold tabular-nums leading-tight">{item.title}</span>
                      <span className="text-[11px] opacity-75 leading-tight">{item.sub}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Observações */}
              <div className="space-y-1.5">
                <label className="gm-adm-field-label">Observações (opcional)</label>
                <input
                  type="text"
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Ex: Pagamento confirmado via Pix"
                  className="gm-adm-modal-input"
                />
              </div>

              {/* CANAIS DE NOTIFICAÇÃO (WHATSAPP + SISTEMA) */}
              <div className="gm-adm-modal-box space-y-3">
                <div className="text-[12px] font-bold text-[var(--gm-primary,#FE540B)] flex items-center gap-1.5">
                  <Bell size={14} />
                  <span>Notificações ao usuário</span>
                </div>

                {/* Notificação via WhatsApp */}
                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={approvalSendWhatsApp}
                      onChange={(e) => setApprovalSendWhatsApp(e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--gm-primary,#FE540B)] cursor-pointer shrink-0"
                    />
                    <span className="gm-adm-modal-check-text flex items-center gap-1.5">
                      <WhatsAppIcon size={14} className="text-[#25D366] shrink-0" />
                      <span>Avisar no WhatsApp sobre a liberação</span>
                    </span>
                  </label>

                  {approvalSendWhatsApp && (
                    <div className="pl-6">
                      <input
                        type="tel"
                        value={approvalPhone}
                        onChange={(e) => setApprovalPhone(formatPhoneBR(e.target.value))}
                        placeholder="WhatsApp (ex: (98) 98424-2784)"
                        className="gm-adm-modal-input gm-adm-modal-input--sm"
                      />
                    </div>
                  )}
                </div>

                {/* Notificação no Sistema */}
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={approvalSendSystem}
                    onChange={(e) => setApprovalSendSystem(e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--gm-primary,#FE540B)] cursor-pointer shrink-0"
                  />
                  <span className="gm-adm-modal-check-text flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="gm-adm-check-emerald shrink-0" />
                    <span>Enviar alerta no app (sino e push)</span>
                  </span>
                </label>
              </div>

              {/* Botões do Rodapé (2 colunas simétricas no mobile) */}
              <div className="gm-adm-modal-footer">
                <button
                  type="button"
                  onClick={() => setApprovalModalUser(null)}
                  className="gm-adm-modal-btn-cancel"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={handleConfirmApproval}
                  className="gm-adm-modal-btn-confirm gm-adm-modal-btn-confirm--emerald"
                >
                  <Check size={15} className="stroke-[2.8] shrink-0" />
                  <span>Confirmar liberação</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* MODAL 2: ESTENDER PERÍODO DE TESTE */}
      {extendModalUser && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center p-3.5 sm:p-4 bg-black/72 backdrop-blur-md animate-fade-in"
          onClick={() => setExtendModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "520px", width: "100%" }}
            className="gm-adm-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gm-adm-modal-header">
              <div className="flex items-center gap-3 min-w-0">
                <div className="gm-adm-modal-icon gm-adm-modal-icon--sky">
                  <Clock size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="gm-adm-modal-title">Estender Teste</h3>
                  <p className="gm-adm-modal-subtitle">
                    Adicione dias extras de acesso gratuito
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExtendModalUser(null)}
                className="gm-adm-modal-close"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 max-h-[82dvh] overflow-y-auto">
              <div className="gm-adm-modal-user-card">
                <div className="gm-adm-modal-icon gm-adm-modal-icon--sky">
                  <Clock size={16} />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="gm-adm-title font-bold text-[13.5px] truncate">{extendModalUser.name}</span>
                  <span className="gm-adm-muted text-[12px] truncate">{extendModalUser.email}</span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="gm-adm-field-label">Dias adicionais</label>
                <div className="grid grid-cols-3 gap-2">
                  {[7, 15, 30].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setExtraTrialDays(days)}
                      className={`gm-adm-modal-choice gm-adm-modal-choice--sky ${
                        extraTrialDays === days ? "is-selected" : ""
                      }`}
                    >
                      <span className="text-[15px] font-extrabold tabular-nums leading-tight">+{days}d</span>
                      <span className="text-[11px] opacity-75 leading-tight">Gratuito</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* CANAIS DE NOTIFICAÇÃO (WHATSAPP + SISTEMA) */}
              <div className="gm-adm-modal-box space-y-3">
                <div className="text-[12px] font-bold text-[var(--gm-primary,#FE540B)] flex items-center gap-1.5">
                  <Bell size={14} />
                  <span>Notificações ao usuário</span>
                </div>

                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={extendSendWhatsApp}
                      onChange={(e) => setExtendSendWhatsApp(e.target.checked)}
                      className="w-4 h-4 rounded accent-[var(--gm-primary,#FE540B)] cursor-pointer shrink-0"
                    />
                    <span className="gm-adm-modal-check-text flex items-center gap-1.5">
                      <WhatsAppIcon size={14} className="text-[#25D366] shrink-0" />
                      <span>Avisar no WhatsApp sobre o prazo estendido</span>
                    </span>
                  </label>

                  {extendSendWhatsApp && (
                    <div className="pl-6">
                      <input
                        type="tel"
                        value={extendPhone}
                        onChange={(e) => setExtendPhone(formatPhoneBR(e.target.value))}
                        placeholder="WhatsApp (ex: (98) 98424-2784)"
                        className="gm-adm-modal-input gm-adm-modal-input--sm"
                      />
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={extendSendSystem}
                    onChange={(e) => setExtendSendSystem(e.target.checked)}
                    className="w-4 h-4 rounded accent-[var(--gm-primary,#FE540B)] cursor-pointer shrink-0"
                  />
                  <span className="gm-adm-modal-check-text flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="gm-adm-check-sky shrink-0" />
                    <span>Enviar alerta no app (sino e push)</span>
                  </span>
                </label>
              </div>

              <div className="gm-adm-modal-footer">
                <button
                  type="button"
                  onClick={() => setExtendModalUser(null)}
                  className="gm-adm-modal-btn-cancel"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={handleConfirmExtendTrial}
                  className="gm-adm-modal-btn-confirm gm-adm-modal-btn-confirm--sky"
                >
                  <Check size={15} className="stroke-[2.8] shrink-0" />
                  <span>Aplicar +{extraTrialDays} dias</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* MODAL 3: EXCLUIR USUÁRIO */}
      {deleteModalUser && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center p-3.5 sm:p-4 bg-black/72 backdrop-blur-md animate-fade-in"
          onClick={() => setDeleteModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "460px", width: "100%" }}
            className="gm-adm-modal gm-adm-modal--danger overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gm-adm-modal-header gm-adm-modal-header--danger">
              <div className="flex items-center gap-3 min-w-0">
                <div className="gm-adm-modal-icon gm-adm-modal-icon--rose">
                  <Trash2 size={17} />
                </div>
                <div className="min-w-0">
                  <h3 className="gm-adm-modal-title">Excluir Registro</h3>
                  <p className="gm-adm-modal-subtitle">
                    Remove o cadastro da lista administrativa
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                className="gm-adm-modal-close"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
              <p className="gm-adm-muted text-[13.5px] leading-relaxed">
                Confirma a remoção do usuário abaixo do painel administrativo?
              </p>

              <div className="gm-adm-modal-user-card">
                <div className="gm-adm-modal-icon gm-adm-modal-icon--rose">
                  <Trash2 size={16} />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="gm-adm-title font-bold text-[13.5px] truncate">{deleteModalUser.name}</span>
                  <span className="gm-adm-muted text-[12px] truncate">{deleteModalUser.email}</span>
                </div>
              </div>

              <div className="gm-adm-modal-footer">
                <button
                  type="button"
                  onClick={() => setDeleteModalUser(null)}
                  className="gm-adm-modal-btn-cancel"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={handleConfirmDeleteUser}
                  className="gm-adm-modal-btn-confirm gm-adm-modal-btn-confirm--rose"
                >
                  <Trash2 size={14} className="shrink-0" />
                  <span>Excluir registro</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* MODAL 4: DISPARAR NOTIFICAÇÃO DIRETA NO APP DO USUÁRIO */}
      {notifyModalUser && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center p-3.5 sm:p-4 bg-black/72 backdrop-blur-md animate-fade-in"
          onClick={() => setNotifyModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "560px", width: "100%" }}
            className="gm-adm-modal overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gm-adm-modal-header">
              <div className="flex items-center gap-3 min-w-0">
                <div className="gm-adm-modal-icon gm-adm-modal-icon--primary">
                  <Bell size={17} />
                </div>
                <div className="min-w-0">
                  <h3 className="gm-adm-modal-title">Enviar Notificação</h3>
                  <p className="gm-adm-modal-subtitle">
                    Alerta direto para o aplicativo do usuário
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNotifyModalUser(null)}
                className="gm-adm-modal-close"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 max-h-[82dvh] overflow-y-auto">
              {/* Resumo do Usuário Destinatário */}
              <div className="gm-adm-modal-user-card justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[var(--gm-primary,#FE540B)] text-white font-bold text-sm flex items-center justify-center shrink-0">
                    {notifyModalUser.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="gm-adm-title font-bold text-[13.5px] truncate">{notifyModalUser.name}</span>
                    <span className="gm-adm-muted text-[12px] truncate">{notifyModalUser.email}</span>
                  </div>
                </div>
                <span className="gm-adm-master-chip shrink-0">
                  {notifyModalUser.planName}
                </span>
              </div>

              {/* Modelos Rápidos de Aviso */}
              <div className="space-y-2">
                <label className="gm-adm-field-label">Modelos rápidos</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: "vencimento" as const, label: "Vencimento" },
                    { id: "pagamento" as const, label: "Pagamento" },
                    { id: "mudanca_plano" as const, label: "Plano" },
                    { id: "aviso_geral" as const, label: "Aviso geral" },
                  ].map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyNotifyPreset(preset.id, notifyModalUser)}
                      className={`gm-adm-modal-pill ${
                        activeNotifyPreset === preset.id ? "is-selected" : ""
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Título */}
              <div className="space-y-1.5">
                <label className="gm-adm-field-label">Título</label>
                <input
                  type="text"
                  value={notifyTitle}
                  onChange={(e) => {
                    setNotifyTitle(e.target.value);
                    setActiveNotifyPreset(null);
                  }}
                  placeholder="Ex: Atualização da assinatura"
                  className="gm-adm-modal-input"
                />
              </div>

              {/* Mensagem */}
              <div className="space-y-1.5">
                <label className="gm-adm-field-label">Mensagem</label>
                <textarea
                  rows={4}
                  value={notifyMessage}
                  onChange={(e) => {
                    setNotifyMessage(e.target.value);
                    setActiveNotifyPreset(null);
                  }}
                  placeholder="Digite o aviso que aparecerá no sino e push do usuário..."
                  className="gm-adm-modal-textarea"
                />
              </div>

              {/* Tela de Destino ao Tocar */}
              <div className="space-y-1.5">
                <label className="gm-adm-field-label">Abrir tela ao tocar</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { path: "/planos", label: "Planos" },
                    { path: "/", label: "Início" },
                    { path: "/configuracoes", label: "Ajustes" },
                  ].map((dest) => (
                    <button
                      key={dest.path}
                      type="button"
                      onClick={() => setNotifyUrl(dest.path)}
                      className={`gm-adm-modal-pill ${
                        notifyUrl === dest.path ? "is-selected" : ""
                      }`}
                    >
                      {dest.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Info de Entrega */}
              <div className="gm-adm-modal-box flex items-start gap-2.5 text-[12px]">
                <Bell size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0 mt-0.5" />
                <span className="gm-adm-muted leading-snug">
                  Envia no sino, toast e push em tempo real — ou fica na fila se o app estiver fechado.
                </span>
              </div>

              {/* Rodapé */}
              <div className="gm-adm-modal-footer">
                <button
                  type="button"
                  onClick={() => setNotifyModalUser(null)}
                  className="gm-adm-modal-btn-cancel"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isSendingNotify}
                  onClick={handleConfirmDirectNotify}
                  className="gm-adm-modal-btn-confirm gm-adm-modal-btn-confirm--primary"
                >
                  <Send size={14} className="stroke-[2.4] shrink-0" />
                  <span>{isSendingNotify ? "Enviando..." : "Enviar notificação"}</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
