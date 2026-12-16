import React, { useState, useEffect, useMemo } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import { 
  Users, ShieldCheck, Clock, CheckCircle2, AlertTriangle, AlertCircle, 
  Search, RefreshCw, Calendar, Plus, ChevronRight, 
  Crown, Check, X, ShieldAlert, ArrowLeft, Trash2, KeyRound, ExternalLink, Copy,
  Phone, Mail, CheckCheck, PauseCircle, Layers, ArrowUpRight, Bell, Send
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
import { TopBannerBackground } from "../components/banners/GlobalBannerOverlay";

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
  const [isSendingNotify, setIsSendingNotify] = useState<boolean>(false);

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

  useEffect(() => {
    loadUsers();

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

  return (
    <div className="gm-adm-page w-full min-h-screen pb-8 text-[#F4F7FA] select-none space-y-5 sm:space-y-6">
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
              className="gm-hero-icon-box w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] rounded-[15px] sm:rounded-[18px] flex items-center justify-center transition-transform active:scale-95 cursor-pointer shrink-0"
              title="Voltar ao Dashboard"
            >
              <ArrowLeft size={20} strokeWidth={2.3} />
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
              onClick={loadUsers}
              disabled={loading}
              className="forge-btn forge-btn--secondary !h-11 !px-4 !rounded-[14px] text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              title="Atualizar lista de usuários"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              <span>Atualizar</span>
            </button>

            <Link
              to="/planos"
              className="forge-btn forge-btn--primary !h-11 !px-4 !rounded-[14px] text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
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
          onClick={loadUsers}
          disabled={loading}
          className="gm-adm-mobile-top-btn gm-adm-surface"
          title="Atualizar lista de usuários"
        >
          <RefreshCw size={14} className={`text-[var(--gm-primary,#FE540B)] shrink-0 ${loading ? "animate-spin" : ""}`} />
          <span className="gm-adm-title truncate">Atualizar</span>
        </button>

        <Link
          to="/planos"
          className="gm-adm-mobile-top-btn gm-adm-mobile-top-btn--primary"
          title="Gerenciar valores e chaves Pix"
        >
          <Crown size={14} className="stroke-[2.2] shrink-0" />
          <span className="truncate">Preços & Pix</span>
        </Link>
      </div>

      {/* 2. RESUMO EXECUTIVO (KPIs INTERATIVOS — DESKTOP 5 COLUNAS / MOBILE 2 COLUNAS) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-3.5">
        {[
          {
            id: "todos" as const,
            label: "Total de usuários",
            value: stats.total,
            sub: "Cadastrados no app",
            icon: Users,
            tone: "primary" as const,
            urgent: false,
            spanFullMobile: true,
          },
          {
            id: "solicitou_liberacao" as const,
            label: "Solicitações",
            value: stats.pendingApproval,
            sub: stats.pendingApproval > 0 ? "Aguardando liberação" : "Sem pendências",
            icon: AlertCircle,
            tone: stats.pendingApproval > 0 ? ("amber" as const) : ("neutral" as const),
            urgent: stats.pendingApproval > 0,
            spanFullMobile: false,
          },
          {
            id: "teste" as const,
            label: "Em teste (7d)",
            value: stats.inTrial,
            sub: "Degustação ativa",
            icon: Clock,
            tone: "sky" as const,
            urgent: false,
            spanFullMobile: false,
          },
          {
            id: "ativo" as const,
            label: "Ativos / Pagos",
            value: stats.active,
            sub: "Assinaturas vigentes",
            icon: CheckCircle2,
            tone: "emerald" as const,
            urgent: false,
            spanFullMobile: false,
          },
          {
            id: "expirado" as const,
            label: "Expirados",
            value: stats.expired,
            sub: "Planos finalizados",
            icon: AlertTriangle,
            tone: "rose" as const,
            urgent: false,
            spanFullMobile: false,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          const isSelected = selectedFilter === kpi.id;
          return (
            <button
              key={kpi.id}
              type="button"
              onClick={() => setSelectedFilter(kpi.id)}
              className={`gm-adm-kpi ${kpi.spanFullMobile ? "col-span-2 sm:col-span-1" : ""} ${
                isSelected ? "is-selected" : kpi.urgent ? "is-urgent" : ""
              }`}
            >
              <div className="gm-adm-kpi-top">
                <span className="gm-adm-kpi-label">{kpi.label}</span>
                <span className={`gm-adm-kpi-icon gm-adm-tone--${kpi.tone}`}>
                  <Icon size={16} strokeWidth={2.2} />
                </span>
              </div>

              <div className="gm-adm-kpi-mid">
                <span className="gm-adm-kpi-value">{kpi.value}</span>
                {kpi.urgent && (
                  <span className="gm-adm-urgent-pill">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
                    <span>Atenção</span>
                  </span>
                )}
              </div>

              <span className="gm-adm-kpi-sub">{kpi.sub}</span>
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
            placeholder="Buscar por nome ou e-mail..."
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

      {/* 4. DIRETÓRIO DE USUÁRIOS — DESKTOP ALINHADO POR COLUNA FIXA + MOBILE CARDS PREMIUM */}
      <div className="gm-adm-surface gm-adm-directory">
        {/* Cabeçalho limpo da lista */}
        <div className="gm-adm-dir-header">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-[3.5px] h-4 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
            <h2 className="gm-adm-title text-[15px] sm:text-[16px] font-bold tracking-[-0.015em] truncate">
              Usuários & Assinaturas
            </h2>
          </div>
          <span className="gm-adm-count-chip">
            {filteredUsers.length} {filteredUsers.length === 1 ? "conta" : "contas"}
          </span>
        </div>

        {filteredUsers.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2.5">
            <div className="gm-adm-empty-icon">
              <Users size={22} />
            </div>
            <p className="gm-adm-title text-[14.5px] font-bold">Nenhum usuário encontrado</p>
            <p className="gm-adm-muted text-[12.5px]">
              Ajuste o filtro ou a busca para visualizar outras contas.
            </p>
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
                              : "Mensal"}
                          </span>
                          <span aria-hidden="true" className="opacity-45">·</span>
                          <span>{formattedDate}</span>
                        </div>
                      </div>

                      {/* Col 3: Status Moderno (Dot Indicator) */}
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
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse shrink-0" />
                              <span>Solicitou liberação</span>
                            </span>
                            {u.requestedAt && (
                              <span className="text-[11px] font-semibold text-amber-400/90 pl-2 leading-none">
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

                      {/* Col 4: Ações Compactas & 100% Alinhadas (Largura fixa 296px) */}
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
                              <Plus size={13} className="text-[var(--gm-primary,#FE540B)] group-hover:rotate-90 transition-transform duration-200 shrink-0" />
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
                            <ShieldCheck size={13} className="opacity-75 shrink-0" />
                            <span>Conta protegida</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* MOBILE VIEW (< lg): Cards Nativos Touch-Friendly & Organizados */}
            <div className="lg:hidden p-3 sm:p-4 space-y-3">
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
                    key={`m-${u.id || "usr"}-${(u.email || "").toLowerCase()}-${idx}`}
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
                          <div className="gm-adm-title text-[14px] font-bold truncate leading-tight">
                            {u.name}
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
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

                      <div className="shrink-0">
                        {isMaster && (
                          <span className="gm-adm-status gm-adm-status--master gm-adm-status--sm">
                            <ShieldCheck size={11.5} />
                            <span>Master</span>
                          </span>
                        )}
                        {isPending && (
                          <span className="gm-adm-status gm-adm-status--pending gm-adm-status--sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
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

                    {/* Metadados Plano + Data */}
                    <div className="gm-adm-meta-strip">
                      <div className="min-w-0 truncate">
                        <span className="gm-adm-title text-[12.5px] font-semibold">
                          {isPending && u.requestedPlanId
                            ? `Solicitou: ${PLANS_DATA[u.requestedPlanId]?.name || "Criador"}`
                            : u.planName}
                        </span>
                        {isPending && u.requestedAt && (
                          <span className="text-amber-400 text-[11px] font-semibold ml-1.5">· Pix anexado</span>
                        )}
                      </div>
                      <span className="gm-adm-muted text-[11.5px] flex items-center gap-1 shrink-0 tabular-nums">
                        <Calendar size={11.5} className="opacity-70" />
                        <span>{formattedDate}</span>
                      </span>
                    </div>

                    {/* Ações Touch-Friendly */}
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
                            <Plus size={14} className="text-[var(--gm-primary,#FE540B)]" />
                            <span>+ Teste</span>
                          </button>
                        </div>

                        <div className={`grid gap-2 ${isActive ? "grid-cols-4" : "grid-cols-3"}`}>
                          <button
                            type="button"
                            onClick={() => handleContactWhatsApp(u)}
                            className="gm-adm-mobile-sub-btn gm-adm-icon-btn--whatsapp"
                            title="WhatsApp"
                          >
                            <WhatsAppIcon size={14} className="text-[#25D366] shrink-0" />
                            {!isActive && <span>WhatsApp</span>}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenNotifyModal(u)}
                            className="gm-adm-mobile-sub-btn gm-adm-icon-btn--notify"
                            title="Notificar"
                          >
                            <Bell size={14} className="shrink-0" />
                            {!isActive && <span>Notificar</span>}
                          </button>

                          {isActive && (
                            <button
                              type="button"
                              onClick={() => handleConfirmExpireUser(u)}
                              className="gm-adm-mobile-sub-btn gm-adm-icon-btn--pause"
                              title="Pausar / Expirar"
                            >
                              <AlertTriangle size={14} className="shrink-0" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setDeleteModalUser(u)}
                            className="gm-adm-mobile-sub-btn gm-adm-icon-btn--delete"
                            title="Excluir"
                          >
                            <Trash2 size={14} className="shrink-0" />
                            {!isActive && <span>Excluir</span>}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="gm-adm-protected-mobile">
                        <ShieldCheck size={13.5} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                        <span>Conta administrativa protegida</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* =========================================================================
          MODAIS ADMINISTRATIVOS (FORGE SPEC SYSTEM)
         ========================================================================= */}

      {/* MODAL 1: LIBERAR ACESSO / APROVAR PLANO */}
      {approvalModalUser && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in"
          onClick={() => setApprovalModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "560px", width: "100%" }}
            className="bg-[#12141A] border border-white/10 rounded-[22px] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden text-[#F2F2F3]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white/[0.02] border-b border-white/[0.08] px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                  <ShieldCheck size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-[#F2F2F3] tracking-tight truncate">
                    Liberar Acesso
                  </h3>
                  <p className="text-[12px] text-[#8B8B92] truncate">
                    Defina o plano e a validade da assinatura
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setApprovalModalUser(null)}
                className="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              {/* Resumo do Usuário */}
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--gm-primary,#FE540B)] text-[var(--gm-primary-foreground,#0b0b0c)] font-bold text-sm flex items-center justify-center shrink-0">
                  {approvalModalUser.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-bold text-sm text-[#f2f2f3] truncate">{approvalModalUser.name}</span>
                  <span className="text-xs text-[#8b8b92] truncate">{approvalModalUser.email}</span>
                </div>
              </div>

              {/* Escolha do Plano */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Plano a liberar
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(["basico", "intermediario", "avancado"] as PlanId[]).map((pid) => {
                    const p = PLANS_DATA[pid];
                    const isSel = selectedPlanForApproval === pid;
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => setSelectedPlanForApproval(pid)}
                        className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                          isSel
                            ? "bg-[var(--gm-primary,#FE540B)]/14 border-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                            : "bg-white/[0.03] border-white/[0.08] text-[#9CA3AF] hover:border-white/20 hover:text-[#f2f2f3]"
                        }`}
                      >
                        <div className="text-xs font-bold truncate">{p.name}</div>
                        <div className="text-sm font-bold text-[#f2f2f3] mt-1 tabular-nums">R$ {p.price.toFixed(2)}</div>
                        <div className="text-[11px] text-[#8b8b92]">por mês</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Período de Validade */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Validade
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { days: 30, label: "30 dias (1 mês)" },
                    { days: 90, label: "90 dias (3 meses)" },
                    { days: 365, label: "365 dias (1 ano)" },
                  ].map((item) => (
                    <button
                      key={item.days}
                      type="button"
                      onClick={() => setApprovalDurationDays(item.days)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-center ${
                        approvalDurationDays === item.days
                          ? "bg-emerald-500/18 border-emerald-500/70 text-emerald-300"
                          : "bg-white/[0.03] border-white/[0.08] text-[#9CA3AF] hover:text-[#f2f2f3] hover:border-white/20"
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Observações */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Observações (opcional)
                </label>
                <input
                  type="text"
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Ex: Pagamento confirmado via Pix"
                  className="w-full h-11 px-3.5 !rounded-xl bg-white/[0.04] border border-white/10 focus:border-emerald-500 text-xs sm:text-[13px] text-[#f2f2f3] outline-none"
                />
              </div>

              {/* CANAIS DE NOTIFICAÇÃO (WHATSAPP + SISTEMA) */}
              <div className="p-4 rounded-2xl bg-white/[0.025] border border-white/[0.08] space-y-3">
                <div className="text-xs font-bold text-[var(--gm-primary,#FE540B)] flex items-center gap-1.5">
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
                      className="w-4 h-4 rounded bg-[#131315] border-white/15 text-[var(--gm-primary,#FE540B)] focus:ring-0 cursor-pointer accent-[var(--gm-primary,#FE540B)]"
                    />
                    <span className="text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5">
                      <WhatsAppIcon size={14} className="text-[#25D366]" />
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
                        className="w-full h-10 px-3.5 !rounded-xl bg-white/[0.04] border border-white/10 focus:border-[#25D366] text-xs text-[#f2f2f3] outline-none"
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
                    className="w-4 h-4 rounded bg-[#131315] border-white/15 text-[var(--gm-primary,#FE540B)] focus:ring-0 cursor-pointer accent-[var(--gm-primary,#FE540B)]"
                  />
                  <span className="text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-emerald-400" />
                    <span>Enviar alerta no app (sino e push)</span>
                  </span>
                </label>
              </div>

              {/* Botões do Rodapé */}
              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setApprovalModalUser(null)}
                  className="h-11 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#D1D5DB] hover:text-white transition-colors cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={handleConfirmApproval}
                  className="h-11 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#05120B] font-bold text-xs flex items-center gap-2 cursor-pointer transition-all shadow-[0_4px_16px_rgba(16,185,129,0.28)] active:scale-[0.98] disabled:opacity-50"
                >
                  <Check size={15} className="stroke-[2.8]" />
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
          className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in"
          onClick={() => setExtendModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "520px", width: "100%" }}
            className="bg-[#12141A] border border-white/10 rounded-[22px] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden text-[#F2F2F3]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white/[0.02] border-b border-white/[0.08] px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center shrink-0">
                  <Clock size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-[#F2F2F3] tracking-tight truncate">
                    Estender Teste
                  </h3>
                  <p className="text-[12px] text-[#8B8B92] truncate">
                    Adicione dias extras de acesso gratuito
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExtendModalUser(null)}
                className="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5 max-h-[82dvh] overflow-y-auto">
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400 flex items-center justify-center shrink-0">
                  <Clock size={16} />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-bold text-sm text-[#f2f2f3] truncate">{extendModalUser.name}</span>
                  <span className="text-xs text-[#8b8b92] truncate">{extendModalUser.email}</span>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Dias adicionais
                </label>
                <div className="grid grid-cols-3 gap-2.5">
                  {[7, 15, 30].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setExtraTrialDays(days)}
                      className={`p-3.5 rounded-2xl border text-center transition-all cursor-pointer ${
                        extraTrialDays === days
                          ? "bg-sky-500/18 border-sky-500/70 text-sky-300 font-bold"
                          : "bg-white/[0.03] border-white/[0.08] text-[#9CA3AF] hover:text-[#f2f2f3] hover:border-white/20"
                      }`}
                    >
                      <div className="text-base font-bold tabular-nums">+{days} dias</div>
                      <div className="text-[11px] text-[#8b8b92]">Gratuito</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* CANAIS DE NOTIFICAÇÃO (WHATSAPP + SISTEMA) */}
              <div className="p-4 rounded-2xl bg-white/[0.025] border border-white/[0.08] space-y-3">
                <div className="text-xs font-bold text-[var(--gm-primary,#FE540B)] flex items-center gap-1.5">
                  <Bell size={14} />
                  <span>Notificações ao usuário</span>
                </div>

                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={extendSendWhatsApp}
                      onChange={(e) => setExtendSendWhatsApp(e.target.checked)}
                      className="w-4 h-4 rounded bg-[#131315] border-white/15 text-[var(--gm-primary,#FE540B)] focus:ring-0 cursor-pointer accent-[var(--gm-primary,#FE540B)]"
                    />
                    <span className="text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5">
                      <WhatsAppIcon size={14} className="text-[#25D366]" />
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
                        className="w-full h-10 px-3.5 !rounded-xl bg-white/[0.04] border border-white/10 focus:border-[#25D366] text-xs text-[#f2f2f3] outline-none"
                      />
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={extendSendSystem}
                    onChange={(e) => setExtendSendSystem(e.target.checked)}
                    className="w-4 h-4 rounded bg-[#131315] border-white/15 text-[var(--gm-primary,#FE540B)] focus:ring-0 cursor-pointer accent-[var(--gm-primary,#FE540B)]"
                  />
                  <span className="text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-sky-400" />
                    <span>Enviar alerta no app (sino e push)</span>
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setExtendModalUser(null)}
                  className="h-11 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#D1D5DB] hover:text-white transition-colors cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={handleConfirmExtendTrial}
                  className="h-11 px-5 rounded-xl bg-sky-500 hover:bg-sky-400 text-[#04111A] font-bold text-xs flex items-center gap-2 cursor-pointer transition-all shadow-[0_4px_16px_rgba(14,165,233,0.28)] active:scale-[0.98] disabled:opacity-50"
                >
                  <Check size={15} className="stroke-[2.8]" />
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
          className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in"
          onClick={() => setDeleteModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "460px", width: "100%" }}
            className="bg-[#12141A] border border-rose-500/30 rounded-[22px] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden text-[#F2F2F3]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-rose-500/[0.05] border-b border-white/[0.08] px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 size={17} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-[#F2F2F3] tracking-tight truncate">
                    Excluir Registro
                  </h3>
                  <p className="text-[12px] text-[#9CA3AF] truncate">
                    Esta ação remove o cadastro da gestão
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteModalUser(null)}
                className="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5">
              <p className="text-sm text-[#9CA3AF] leading-relaxed">
                Confirma a remoção do usuário abaixo do painel administrativo?
              </p>

              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 size={16} />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-bold text-sm text-[#f2f2f3] truncate">{deleteModalUser.name}</span>
                  <span className="text-xs text-[#8b8b92] truncate">{deleteModalUser.email}</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setDeleteModalUser(null)}
                  className="h-11 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#D1D5DB] hover:text-white transition-colors cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isProcessingAction}
                  onClick={handleConfirmDeleteUser}
                  className="h-11 px-5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs active:scale-[0.98] disabled:opacity-50 cursor-pointer shadow-[0_4px_16px_rgba(225,29,72,0.28)] transition-all"
                >
                  Excluir registro
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* MODAL 4: DISPARAR NOTIFICAÇÃO DIRETA NO APP DO USUÁRIO */}
      {notifyModalUser && (
        <div
          className="fixed inset-0 z-[100000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-fade-in"
          onClick={() => setNotifyModalUser(null)}
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: "560px", width: "100%" }}
            className="bg-[#12141A] border border-white/10 rounded-[22px] shadow-[0_28px_70px_rgba(0,0,0,0.75)] overflow-hidden text-[#F2F2F3]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white/[0.02] border-b border-white/[0.08] px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/30 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                  <Bell size={17} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[15px] font-bold text-[#F2F2F3] tracking-tight truncate">
                    Enviar Notificação
                  </h3>
                  <p className="text-[12px] text-[#8B8B92] truncate">
                    Alerta direto para o aplicativo do usuário
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNotifyModalUser(null)}
                className="w-9 h-9 rounded-full bg-white/[0.05] hover:bg-white/[0.11] border border-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {/* Resumo do Usuário Destinatário */}
              <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[var(--gm-primary,#FE540B)] text-[var(--gm-primary-foreground,#0b0b0c)] font-bold text-sm flex items-center justify-center shrink-0">
                    {notifyModalUser.name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-bold text-sm text-[#f2f2f3] truncate">{notifyModalUser.name}</span>
                    <span className="text-xs text-[#8b8b92] truncate">{notifyModalUser.email}</span>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[var(--gm-primary,#FE540B)]/12 border border-[var(--gm-primary,#FE540B)]/30 text-[var(--gm-primary,#FE540B)] shrink-0">
                  {notifyModalUser.planName}
                </span>
              </div>

              {/* Modelos Rápidos de Aviso */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Modelos rápidos
                </label>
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
                      className="py-2 px-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.08] hover:border-[var(--gm-primary,#FE540B)]/45 text-[11.5px] font-semibold text-[#D1D5DB] hover:text-white transition-all cursor-pointer text-center"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Título */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Título
                </label>
                <input
                  type="text"
                  value={notifyTitle}
                  onChange={(e) => setNotifyTitle(e.target.value)}
                  placeholder="Ex: Atualização da assinatura"
                  className="w-full h-11 px-3.5 !rounded-xl bg-white/[0.04] border border-white/10 focus:border-[var(--gm-primary,#FE540B)] text-xs sm:text-[13px] text-[#f2f2f3] outline-none"
                />
              </div>

              {/* Mensagem */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Mensagem
                </label>
                <textarea
                  rows={4}
                  value={notifyMessage}
                  onChange={(e) => setNotifyMessage(e.target.value)}
                  placeholder="Digite o aviso que aparecerá no sino e push do usuário..."
                  className="w-full p-3.5 !rounded-xl bg-white/[0.04] border border-white/10 focus:border-[var(--gm-primary,#FE540B)] text-xs sm:text-[13px] text-[#f2f2f3] outline-none resize-none leading-relaxed"
                />
              </div>

              {/* Tela de Destino ao Tocar */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#A1A1AA] block">
                  Abrir tela ao tocar
                </label>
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
                      className={`py-2.5 px-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer text-center ${
                        notifyUrl === dest.path
                          ? "bg-[var(--gm-primary,#FE540B)]/15 border-[var(--gm-primary,#FE540B)] text-white"
                          : "bg-white/[0.03] border-white/[0.08] text-[#9CA3AF] hover:text-white"
                      }`}
                    >
                      {dest.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Info de Entrega */}
              <div className="p-3 rounded-xl bg-white/[0.025] border border-white/[0.08] flex items-start gap-2.5 text-xs text-[#9CA3AF]">
                <Bell size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0 mt-0.5" />
                <span>
                  Envia no sino, toast e push em tempo real — ou fica na fila se o app estiver fechado.
                </span>
              </div>

              {/* Rodapé */}
              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setNotifyModalUser(null)}
                  className="h-11 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-[#D1D5DB] hover:text-white transition-colors cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  disabled={isSendingNotify}
                  onClick={handleConfirmDirectNotify}
                  className="h-11 px-5 rounded-xl bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-[#0b0b0c] font-bold text-xs flex items-center gap-2 cursor-pointer transition-all shadow-[0_4px_16px_rgba(var(--gm-primary-rgb,246,90,26),0.28)] active:scale-[0.98] disabled:opacity-50"
                >
                  <Send size={14} className="stroke-[2.4]" />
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
