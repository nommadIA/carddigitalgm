import React, { useState, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  X,
  Check,
  Copy,
  ExternalLink,
  QrCode,
  ShieldCheck,
  MessageCircle,
  Loader2,
  CheckCircle2,
  ChevronLeft,
  LogOut,
  AlertCircle,
  Sparkles,
  RefreshCw,
  CreditCard,
  Zap,
  Lock,
  ArrowRight,
  ImagePlus,
  Pencil,
  Calendar,
} from "lucide-react";
import * as QRCode from "qrcode";
import {
  PlanId,
  PLANS_DATA,
  MASTER_TENANT_ID,
  getStoredPlansConfig,
  fetchPlansConfigFromCloud,
  generatePlanPixPayment,
  setUserSubscription,
} from "../../lib/subscriptionPlans";
import {
  MpBillingType,
  MpOrderRecord,
  MpPeriodDays,
  calculateAnnualSavings,
  calculatePeriodAmount,
  createMercadoPagoOrder,
  formatCurrencyBRL,
  formatWhatsappInput,
  getMercadoPagoStatus,
  isSafeMercadoPagoUrl,
  toCheckoutPlanId,
  verifyMercadoPagoOrder,
} from "../../lib/mercadoPagoClient";
import {
  createEmptySlotConfig,
  resolveBannerVariantForViewport,
  uploadGlobalBannerImage,
} from "../../lib/globalBanners";
import { useGlobalBanners } from "../../store/GlobalBannersContext";
import { TopBannerBackground } from "../banners/GlobalBannerOverlay";
import defaultCheckoutBanner from "../../src/assets/images/checkout_premium_banner_1797617286558.jpg";
import { openWhatsapp } from "../../services/whatsApp";
import { CURRENCY_FORMATTER } from "../../constants";
import { useAuth } from "../../store/AuthContext";
import { pushToast } from "../../store/toast";
import { broadcastAppNotification, sendRemoteUserNotification } from "../../lib/syncHub";

interface PlanCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedPlanId: PlanId;
  onPlanActivated?: () => void;
  initialOrder?: MpOrderRecord | null;
}

/**
 * Selo vetorial refinado do Mercado Pago (aperto de mãos oficial estilizado).
 */
function MercadoPagoHandshakeMark({ className = "w-7 h-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 34"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="24" cy="17" rx="22" ry="15" fill="#009EE3" stroke="#002F6C" strokeWidth="2.2" />
      <path
        d="M9.5 16.5C12.5 13 16.2 12 19.8 14.3L23.5 16.7C24.7 17.5 26.2 17.2 27.1 16.1L29.6 13.4C32.4 12.2 35.6 13.4 38.5 16.5"
        stroke="#FFFFFF"
        strokeWidth="2.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M15.2 20.8C17.8 22.8 20.6 23.6 24 23.6C27.4 23.6 30.2 22.8 32.8 20.8"
        stroke="#FFFFFF"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path
        d="M18 18.8L21.3 21.1M22.5 18.5L25.8 20.8M26.8 17.6L29.8 19.7"
        stroke="#002F6C"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

const WHATSAPP_STORAGE_KEY = "gm_checkout_whatsapp_v1";

export default function PlanCheckoutModal({
  isOpen,
  onClose,
  selectedPlanId,
  onPlanActivated,
  initialOrder = null,
}: PlanCheckoutModalProps) {
  const { tenantId, user, isAdmin } = useAuth();
  const { banners, isMobileViewport, canEditBanners, saveSlots } = useGlobalBanners();
  const navigate = useNavigate();
  const location = useLocation();

  const [config, setConfig] = useState(() => getStoredPlansConfig());

  // Estado do fluxo Mercado Pago (3 estágios: Configuração -> Pagamento -> Aprovação)
  const [periodDays, setPeriodDays] = useState<MpPeriodDays>(30);
  const [billingType, setBillingType] = useState<MpBillingType>("one_time");
  const [whatsapp, setWhatsapp] = useState<string>(() => {
    try {
      return localStorage.getItem(WHATSAPP_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });

  const [mpStatus, setMpStatus] = useState<{
    checked: boolean;
    configured: boolean;
    mode: "live" | "sandbox" | "unconfigured";
  }>({ checked: false, configured: true, mode: "live" });

  const [activeOrder, setActiveOrder] = useState<MpOrderRecord | null>(initialOrder);
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [verifyingOrder, setVerifyingOrder] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [approvedSuccess, setApprovedSuccess] = useState(false);
  const [copiedOrderId, setCopiedOrderId] = useState(false);

  // Fallback opcional: Pix manual direto (QR Code / Copia e Cola)
  const [showManualPix, setShowManualPix] = useState(false);
  const [qrCodeUrl, setQrCodeUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [activatingAdmin, setActivatingAdmin] = useState(false);

  // Upload rápido do banner global do checkout pela conta ADM
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [defaultBannerFailed, setDefaultBannerFailed] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  const checkoutPlanId = toCheckoutPlanId(selectedPlanId);
  const plan = PLANS_DATA[checkoutPlanId] || PLANS_DATA.intermediario;

  const customCheckoutBannerVariant = resolveBannerVariantForViewport(
    banners.slots.checkout_mercadopago,
    isMobileViewport
  );
  const hasCustomCheckoutBanner = Boolean(customCheckoutBannerVariant?.url);

  // Sincroniza configurações de preços na nuvem e status do Mercado Pago ao abrir
  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;

    setConfig(getStoredPlansConfig());
    setOrderError(null);

    if (initialOrder) {
      setActiveOrder(initialOrder);
      setPeriodDays(initialOrder.period_days === 365 ? 365 : 30);
      setBillingType(initialOrder.billing_type === "recurring" ? "recurring" : "one_time");
      setApprovedSuccess(initialOrder.status === "approved");
    } else {
      setActiveOrder(null);
      setApprovedSuccess(false);
      setShowManualPix(false);
    }

    fetchPlansConfigFromCloud(tenantId)
      .then((cloud) => {
        if (isMounted && cloud) setConfig(cloud);
      })
      .catch(() => {});

    getMercadoPagoStatus()
      .then((status) => {
        if (isMounted) {
          setMpStatus({
            checked: true,
            configured: status.configured,
            mode: status.mode,
          });
        }
      })
      .catch(() => {
        if (isMounted) {
          setMpStatus({ checked: true, configured: false, mode: "unconfigured" });
        }
      });

    const onUpdated = () => setConfig(getStoredPlansConfig());
    window.addEventListener("gm_plans_config_updated", onUpdated);
    window.addEventListener("gm_settings_updated", onUpdated);

    return () => {
      isMounted = false;
      window.removeEventListener("gm_plans_config_updated", onUpdated);
      window.removeEventListener("gm_settings_updated", onUpdated);
    };
  }, [isOpen, tenantId, selectedPlanId, initialOrder]);

  // Fecha no Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  const monthlyPrice =
    checkoutPlanId === "basico"
      ? config.priceBasico
      : checkoutPlanId === "avancado"
      ? config.priceAvancado
      : config.priceIntermediario;

  const totalAmount = useMemo(() => {
    if (activeOrder) return activeOrder.amount;
    return calculatePeriodAmount(monthlyPrice, periodDays);
  }, [activeOrder, monthlyPrice, periodDays]);

  const annualSavings = useMemo(() => calculateAnnualSavings(monthlyPrice), [monthlyPrice]);

  const estimatedExpiryDate = useMemo(() => {
    if (activeOrder?.expires_at) {
      return new Date(activeOrder.expires_at).toLocaleDateString("pt-BR");
    }
    const days = activeOrder ? activeOrder.period_days : periodDays;
    const target = new Date();
    target.setDate(target.getDate() + days);
    return target.toLocaleDateString("pt-BR");
  }, [activeOrder, periodDays]);

  const pixPayment = useMemo(
    () => generatePlanPixPayment(checkoutPlanId, config),
    [checkoutPlanId, config]
  );

  useEffect(() => {
    if (!isOpen || !showManualPix) return;
    QRCode.toDataURL(pixPayment.payload, {
      width: 240,
      margin: 1,
      color: { dark: "#090B0E", light: "#ffffff" },
    })
      .then((url) => setQrCodeUrl(url))
      .catch(() => {});
  }, [isOpen, showManualPix, pixPayment.payload]);

  if (!isOpen) return null;

  const safeCheckoutUrl =
    activeOrder?.checkout_url && isSafeMercadoPagoUrl(activeOrder.checkout_url)
      ? activeOrder.checkout_url
      : null;

  const effectivePeriod = activeOrder ? activeOrder.period_days : periodDays;
  const effectiveBilling = activeOrder ? activeOrder.billing_type : billingType;
  const currentStep: 1 | 2 | 3 = approvedSuccess ? 3 : activeOrder ? 2 : 1;

  const handleQuickBannerUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !canEditBanners) return;

    setUploadingBanner(true);
    try {
      const targetDevice = isMobileViewport ? "mobile" : "desktop";
      const uploadedUrl = await uploadGlobalBannerImage("checkout_mercadopago", targetDevice, file);
      const currentSlot = banners.slots.checkout_mercadopago || createEmptySlotConfig();

      const nextSlot = {
        ...currentSlot,
        desktop:
          targetDevice === "desktop" || !currentSlot.desktop?.url
            ? {
                ...(currentSlot.desktop || createEmptySlotConfig().desktop),
                url: uploadedUrl,
                posX: 50,
                posY: 50,
                zoom: 1,
                preset: "center" as const,
              }
            : currentSlot.desktop,
        mobile:
          targetDevice === "mobile" || !currentSlot.mobile?.url
            ? {
                ...(currentSlot.mobile || createEmptySlotConfig().mobile),
                url: uploadedUrl,
                posX: 50,
                posY: 50,
                zoom: 1,
                preset: "center" as const,
              }
            : currentSlot.mobile,
      };

      await saveSlots({
        ...banners.slots,
        checkout_mercadopago: nextSlot,
      });

      pushToast({
        title: "Banner do Checkout Atualizado!",
        message: "A nova arte foi publicada globalmente e já está visível para todos os usuários.",
        type: "success",
      });
    } catch (err: any) {
      pushToast({
        title: "Não foi possível atualizar o banner",
        message: err?.message || "Use uma imagem JPG, PNG, WEBP ou GIF de até 8 MB.",
        type: "error",
      });
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleOpenFullBannerEditor = () => {
    onClose();
    navigate("/admin/banners?tab=checkout&slot=checkout_mercadopago", {
      state: { from: location.pathname },
    });
  };

  const handleWhatsappChange = (val: string) => {
    const formatted = formatWhatsappInput(val);
    setWhatsapp(formatted);
    try {
      localStorage.setItem(WHATSAPP_STORAGE_KEY, formatted);
    } catch {}
  };

  const handleCopyOrderId = async () => {
    if (!activeOrder?.id) return;
    try {
      await navigator.clipboard.writeText(activeOrder.id);
      setCopiedOrderId(true);
      setTimeout(() => setCopiedOrderId(false), 2200);
    } catch {}
  };

  const handleContinueToMercadoPago = async () => {
    setOrderError(null);
    setCreatingOrder(true);
    try {
      const res = await createMercadoPagoOrder({
        planId: checkoutPlanId,
        periodDays,
        billingType,
        whatsapp: whatsapp.trim(),
        tenantId,
      });

      if (!res.ok || !res.order) {
        setOrderError(res.error || "Não foi possível gerar o pedido no Mercado Pago.");
        pushToast({
          title: "Atenção no Checkout",
          message: res.error || "Não foi possível conectar ao Mercado Pago agora.",
          type: "error",
        });
        return;
      }

      if (!isSafeMercadoPagoUrl(res.order.checkout_url)) {
        setOrderError("Link de pagamento retornado é inválido. Tente novamente.");
        return;
      }

      setActiveOrder(res.order);
      pushToast({
        title: "Pedido gerado com segurança!",
        message: "Clique no botão do Mercado Pago para finalizar com Pix, cartão ou boleto.",
        type: "success",
      });
    } finally {
      setCreatingOrder(false);
    }
  };

  const handleVerifyApproval = async () => {
    if (!activeOrder) return;
    setOrderError(null);
    setVerifyingOrder(true);
    try {
      const res = await verifyMercadoPagoOrder({ orderId: activeOrder.id });
      if (res.order) {
        setActiveOrder(res.order);
      }

      if (res.ok && res.approved) {
        setApprovedSuccess(true);
        setUserSubscription(tenantId, checkoutPlanId, effectivePeriod, user?.email);
        pushToast({
          title: `Plano ${plan.name} Ativado!`,
          message: res.message || "Pagamento aprovado pelo Mercado Pago e acesso liberado.",
          type: "success",
        });
        onPlanActivated?.();
      } else if (res.ok) {
        pushToast({
          title: "Pagamento ainda pendente",
          message:
            res.message ||
            "Ainda não recebemos a aprovação do Mercado Pago. Assim que concluir o pagamento, clique novamente.",
          type: "info",
        });
      } else {
        setOrderError(res.error || "Não foi possível verificar o pagamento.");
        pushToast({
          title: "Erro na verificação",
          message: res.error || "Tente novamente em alguns segundos.",
          type: "error",
        });
      }
    } finally {
      setVerifyingOrder(false);
    }
  };

  const handleCopyPix = async () => {
    try {
      await navigator.clipboard.writeText(pixPayment.payload);
      setCopied(true);
      pushToast({
        title: "Código Pix Copiado!",
        message: "Cole no app do seu banco para concluir o pagamento.",
        type: "success",
      });
      setTimeout(() => setCopied(false), 3000);
    } catch {
      pushToast({
        title: "Falha ao copiar",
        message: "Selecione o código manualmente.",
        type: "error",
      });
    }
  };

  const handleOpenWhatsappReceipt = async () => {
    try {
      const { recordPaymentActivationRequest } = await import("../../lib/adminUsersService");
      if (user?.email) {
        await recordPaymentActivationRequest({
          email: user.email,
          name: user.full_name || undefined,
          planId: checkoutPlanId,
          tenantId: tenantId || undefined,
          gateway: "pix",
        });

        await broadcastAppNotification(tenantId, {
          title: `Solicitação do Plano ${plan.name} Enviada`,
          message: `Recebemos seu comprovante Pix manual. Assim que o ADM confirmar, seu plano será liberado no app.`,
          type: "system",
          url: "/planos",
          skipInAppToast: true,
        });

        await sendRemoteUserNotification({
          targetTenantId: MASTER_TENANT_ID,
          targetEmail: "gmedificacao@gmail.com",
          title: `Comprovante Pix Manual: ${plan.name} 💳`,
          message: `${user.full_name || user.email} (${user.email}) enviou pedido de liberação do Plano ${plan.name} via Pix manual.`,
          type: "system",
          url: "/admin/usuarios",
          createdBy: user.email,
        });
      }
    } catch {}

    const text =
      `Olá! Gostaria de confirmar o pagamento da minha assinatura no aplicativo CardDigital GM:\n\n` +
      `📦 *Plano Escolhido:* ${plan.name}\n` +
      `💰 *Valor:* ${CURRENCY_FORMATTER.format(monthlyPrice)}\n` +
      `👤 *E-mail da Conta:* ${user?.email || "Meu e-mail"}\n\n` +
      `Estou enviando o comprovante em anexo para ativação imediata!`;
    openWhatsapp(config.whatsappContact || "5598981120686", text);
  };

  const handleAdminImmediateActivation = () => {
    setActivatingAdmin(true);
    setTimeout(() => {
      setUserSubscription(tenantId, checkoutPlanId, periodDays, user?.email);
      void broadcastAppNotification(tenantId, {
        title: `Plano ${plan.name} Aplicado`,
        message: `O plano ${plan.name} foi ativado imediatamente na sua conta (${periodDays} dias).`,
        type: "system",
        url: "/planos",
        skipInAppToast: true,
      });
      setActivatingAdmin(false);
      pushToast({
        title: "Plano Ativado com Sucesso!",
        message: `O plano ${plan.name} foi aplicado à sua conta.`,
        type: "success",
      });
      onPlanActivated?.();
      onClose();
    }, 350);
  };

  return (
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center p-2.5 sm:p-5 overflow-y-auto bg-[#040508]/85 backdrop-blur-xl animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Checkout Seguro Mercado Pago - Plano ${plan.name}`}
        className="w-full max-w-[960px] max-h-[94vh] overflow-y-auto rounded-[24px] border border-white/[0.11] bg-[#090B0E] text-[#F3F4F6] shadow-[0_32px_110px_rgba(0,0,0,0.88)] flex flex-col select-text"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 1. BANNER CINEMATOGRÁFICO EDITÁVEL PELO ADM PARA TODOS OS USUÁRIOS */}
        <div className="relative overflow-hidden rounded-t-[23px] min-h-[208px] sm:min-h-[240px] flex flex-col justify-between p-5 sm:p-7 bg-[#0B0E14] border-b border-white/[0.08]">
          {/* Arte global personalizada pelo ADM ou arte studio padrão */}
          {hasCustomCheckoutBanner ? (
            <TopBannerBackground
              slotId="checkout_mercadopago"
              group="checkout"
              showEditButton={false}
              scrimBackground="linear-gradient(100deg, rgba(7,9,13,0.88) 0%, rgba(7,9,13,0.52) 52%, rgba(7,9,13,0.70) 100%)"
            />
          ) : (
            <div
              aria-hidden="true"
              className="absolute inset-0 z-0 overflow-hidden pointer-events-none select-none"
              style={{
                background:
                  "linear-gradient(115deg, #090B10 0%, #101520 55%, #1D150D 100%)",
              }}
            >
              {!defaultBannerFailed && (
                <img
                  src={defaultCheckoutBanner}
                  alt=""
                  loading="eager"
                  decoding="sync"
                  referrerPolicy="no-referrer"
                  onError={() => setDefaultBannerFailed(true)}
                  className="w-full h-full object-cover object-center opacity-95"
                />
              )}
              <div
                className="absolute inset-0"
                style={{
                  background:
                    "linear-gradient(102deg, rgba(7,9,13,0.88) 0%, rgba(7,9,13,0.46) 54%, rgba(7,9,13,0.68) 100%)",
                }}
              />
            </div>
          )}

          {/* Fusão suave do rodapé do banner com a superfície principal */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-28 z-[1] pointer-events-none"
            style={{
              background:
                "linear-gradient(180deg, rgba(9,11,14,0) 0%, rgba(9,11,14,0.84) 72%, rgba(9,11,14,1) 100%)",
            }}
          />

          {/* Linha superior: Selo Oficial Mercado Pago + Controles ADM de Banner + Fechar */}
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="flex flex-col gap-2">
              <div className="gm-checkout-banner-glass inline-flex items-center gap-2.5 w-fit px-3.5 py-2 rounded-[14px]">
                <MercadoPagoHandshakeMark className="w-7 h-5 shrink-0" />
                <span className="h-4 w-px bg-white/15" aria-hidden="true" />
                <div className="flex items-center gap-1.5 text-[12px] font-bold tracking-tight text-white whitespace-nowrap">
                  <span>Mercado Pago</span>
                  <span className="text-white/40" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#FFE600] font-semibold">Checkout Oficial</span>
                </div>
              </div>
              <p className="text-[13px] sm:text-[14px] font-medium text-white/80 max-w-[360px] leading-snug">
                Pague com segurança à vista no Pix ou parcelado no cartão com liberação imediata.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {mpStatus.checked && mpStatus.mode === "sandbox" && (
                <span className="text-[11px] font-mono font-semibold text-amber-300 bg-black/60 border border-amber-400/35 px-2.5 py-1 rounded-[8px] backdrop-blur-md whitespace-nowrap">
                  Ambiente de teste
                </span>
              )}

              {/* Controles exclusivos da Conta ADM para substituir o banner globalmente */}
              {canEditBanners && (
                <div className="gm-checkout-banner-glass inline-flex items-center gap-1 p-1 rounded-[14px]">
                  <input
                    ref={bannerInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleQuickBannerUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingBanner}
                    onClick={() => bannerInputRef.current?.click()}
                    title="Substituir banner do checkout para todos os usuários"
                    className="h-8 px-2.5 sm:px-3 rounded-[9px] bg-white/[0.08] hover:bg-[var(--gm-primary,#FE540B)] hover:text-[#090B0E] text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    {uploadingBanner ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <ImagePlus size={13.5} />
                    )}
                    <span className="hidden sm:inline">
                      {uploadingBanner ? "Publicando..." : "Trocar banner"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenFullBannerEditor}
                    title="Ajustar enquadramento Desktop e Smartphone no Editor Global de Banners"
                    aria-label="Abrir editor completo de banner do checkout"
                    className="w-8 h-8 rounded-[9px] hover:bg-white/[0.12] text-white/80 hover:text-white inline-flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Pencil size={13} />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onClose}
                className="gm-checkout-banner-glass gm-checkout-banner-close w-11 h-11 rounded-[14px] text-white flex items-center justify-center transition-all cursor-pointer shrink-0"
                aria-label="Fechar checkout"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {/* Rodapé do Banner: Título do Plano à esquerda + Valor Destaque à direita */}
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-7">
            <div className="flex flex-col gap-1 min-w-0">
              <h2 className="text-[26px] sm:text-[32px] font-black tracking-[-0.03em] text-white leading-[1.08] [text-wrap:balance]">
                Plano {plan.name}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] sm:text-[13.5px] font-medium text-white/75 tabular-nums">
                <span>
                  {effectivePeriod === 365 ? "Ciclo anual · 365 dias (-16%)" : "Ciclo mensal · 30 dias"}
                </span>
                <span aria-hidden="true" className="text-white/35">
                  ·
                </span>
                <span>
                  {effectiveBilling === "recurring" ? "Renovação automática" : "Compra avulsa"}
                </span>
                {canEditBanners && (
                  <>
                    <span aria-hidden="true" className="text-white/35 hidden sm:inline">
                      ·
                    </span>
                    <span className="text-[11.5px] text-white/55 hidden sm:inline">
                      {hasCustomCheckoutBanner
                        ? "Banner global ADM ativo"
                        : "Banner padrão (substituível pelo ADM)"}
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex sm:flex-col items-baseline sm:items-end gap-1.5 sm:gap-0 shrink-0 tabular-nums">
              <span className="text-[26px] sm:text-[32px] font-black tracking-[-0.03em] text-white leading-none">
                {formatCurrencyBRL(totalAmount)}
              </span>
              <span className="text-[12px] font-medium text-white/65">
                {effectivePeriod === 365
                  ? `equivale a ${formatCurrencyBRL(totalAmount / 12)}/mês`
                  : "por 30 dias de acesso"}
              </span>
            </div>
          </div>
        </div>

        {/* 2. BARRA DE ETAPAS E SEGURANÇA CRIPTOGRAFADA */}
        <div className="px-5 sm:px-7 py-3 border-b border-white/[0.07] bg-[#0C0F14] flex flex-wrap items-center justify-between gap-3">
          <ol className="flex items-center gap-2 sm:gap-3 text-[12px] font-semibold">
            {[
              { step: 1 as const, label: "Plano e cobrança" },
              { step: 2 as const, label: "Pagamento" },
              { step: 3 as const, label: "Acesso liberado" },
            ].map((item, idx) => {
              const isCompleted = currentStep > item.step;
              const isCurrent = currentStep === item.step;
              return (
                <li key={item.step} className="inline-flex items-center gap-2">
                  <span
                    className={`w-5 h-5 rounded-full text-[11px] font-bold tabular-nums inline-flex items-center justify-center transition-colors ${
                      isCompleted
                        ? "bg-emerald-500 text-[#052E16]"
                        : isCurrent
                          ? "bg-[var(--gm-primary,#FE540B)] text-[#090B0E]"
                          : "bg-white/[0.07] text-white/45"
                    }`}
                  >
                    {isCompleted ? <Check size={11} strokeWidth={3} /> : item.step}
                  </span>
                  <span
                    className={`whitespace-nowrap ${
                      isCurrent
                        ? "text-white font-bold"
                        : isCompleted
                          ? "text-emerald-400"
                          : "text-white/45"
                    }`}
                  >
                    {item.label}
                  </span>
                  {idx < 2 && (
                    <span className="text-white/20 hidden sm:inline" aria-hidden="true">
                      /
                    </span>
                  )}
                </li>
              );
            })}
          </ol>

          <div className="hidden md:inline-flex items-center gap-1.5 text-[12px] font-medium text-white/60">
            <Lock size={13} className="text-emerald-400 shrink-0" />
            <span>Conexão criptografada</span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <ShieldCheck size={13.5} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
            <span>Processado pelo Mercado Pago</span>
          </div>
        </div>

        {/* 3. CORPO ARQUITETÔNICO EM 12 COLUNAS (5 ESQUERDA RESUMO | 7 DIREITA PAGAMENTO) */}
        <div className="p-4 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-stretch">
          {/* COLUNA ESQUERDA (5/12) — RESUMO DO PEDIDO */}
          <div className="lg:col-span-5 rounded-[18px] border border-white/[0.08] bg-[#0F1218] p-5 sm:p-6 flex flex-col justify-between gap-6">
            <div className="flex flex-col gap-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="text-[12px] font-medium text-white/50">Resumo do pedido</span>
                  <h3 className="text-[19px] font-extrabold text-white tracking-[-0.02em] leading-tight">
                    Plano {plan.name}
                  </h3>
                  <p className="text-[12.5px] text-white/60 leading-relaxed">{plan.tagline}</p>
                </div>
              </div>

              {/* Seletor de Período (30 dias vs 365 dias -16%) */}
              {!activeOrder && (
                <div className="flex flex-col gap-2">
                  <div
                    role="tablist"
                    aria-label="Escolha o período de acesso"
                    className="grid grid-cols-2 gap-1.5 p-1 rounded-[13px] bg-[#090B0E] border border-white/[0.08]"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={periodDays === 30}
                      onClick={() => setPeriodDays(30)}
                      className={`min-h-[42px] px-3 py-2 rounded-[10px] text-[12.5px] font-bold transition-all cursor-pointer tabular-nums whitespace-nowrap ${
                        periodDays === 30
                          ? "bg-[var(--gm-primary,#FE540B)] text-[#090B0E] shadow-[0_4px_14px_rgba(var(--gm-primary-rgb,254,84,11),0.32)]"
                          : "text-white/65 hover:text-white hover:bg-white/[0.04]"
                      }`}
                    >
                      30 dias · {formatCurrencyBRL(monthlyPrice)}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={periodDays === 365}
                      onClick={() => setPeriodDays(365)}
                      className={`min-h-[42px] px-3 py-2 rounded-[10px] text-[12.5px] font-bold transition-all cursor-pointer tabular-nums whitespace-nowrap ${
                        periodDays === 365
                          ? "bg-[var(--gm-primary,#FE540B)] text-[#090B0E] shadow-[0_4px_14px_rgba(var(--gm-primary-rgb,254,84,11),0.32)]"
                          : "text-white/65 hover:text-white hover:bg-white/[0.04]"
                      }`}
                    >
                      365 dias · -16%
                    </button>
                  </div>

                  {periodDays === 365 && annualSavings > 0 && (
                    <div className="flex items-center justify-between text-[12px] px-1 text-emerald-400 font-semibold tabular-nums">
                      <span>Desconto anual aplicado</span>
                      <span>Você economiza {formatCurrencyBRL(annualSavings)}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Linhas detalhadas do pedido com divisores sutis e tabular-nums */}
              <dl className="divide-y divide-white/[0.06] border-t border-white/[0.07] text-[13px]">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-white/55">Plano escolhido</dt>
                  <dd className="font-semibold text-white">{plan.name}</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-white/55">Duração do acesso</dt>
                  <dd className="font-semibold text-white tabular-nums">
                    {effectivePeriod === 365 ? "365 dias (1 ano)" : "30 dias"}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-white/55 inline-flex items-center gap-1.5">
                    <Calendar size={13} className="text-white/40" />
                    <span>Validade prevista</span>
                  </dt>
                  <dd className="font-semibold text-white tabular-nums">
                    Até {estimatedExpiryDate}
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <dt className="text-white/55">Modalidade</dt>
                  <dd className="font-semibold text-white text-right">
                    {effectiveBilling === "recurring"
                      ? "Renovação automática"
                      : "Compra única sem recorrência"}
                  </dd>
                </div>
                {effectivePeriod === 365 && annualSavings > 0 && (
                  <div className="py-2.5 flex items-center justify-between gap-3 text-emerald-400">
                    <dt className="font-medium">Economia anual (-16%)</dt>
                    <dd className="font-bold tabular-nums">-{formatCurrencyBRL(annualSavings)}</dd>
                  </div>
                )}
              </dl>
            </div>

            {/* Bloco de Destaque: Total a Pagar */}
            <div className="pt-4 border-t border-white/[0.09] flex flex-col gap-3">
              <div className="flex items-end justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[12px] font-semibold text-white/60">Total a pagar</span>
                  <span className="text-[12px] text-white/45">
                    {effectiveBilling === "recurring"
                      ? "Cobrança recorrente no cartão"
                      : "Pix instantâneo, cartão ou boleto"}
                  </span>
                </div>
                <span className="text-[28px] font-black text-white tracking-[-0.03em] leading-none tabular-nums">
                  {formatCurrencyBRL(totalAmount)}
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11.5px] text-emerald-400/90 font-medium">
                <CheckCircle2 size={13.5} className="shrink-0" />
                <span>Liberação automática assim que o pagamento for confirmado</span>
              </div>
            </div>
          </div>

          {/* COLUNA DIREITA (7/12) — FORMA DE PAGAMENTO / FINALIZAR NO MP / APROVADO */}
          <div className="lg:col-span-7 rounded-[18px] border border-white/[0.08] bg-[#0F1218] p-5 sm:p-6 flex flex-col justify-between gap-5">
            {approvedSuccess ? (
              /* ETAPA 3: PAGAMENTO APROVADO */
              <div className="flex flex-col items-center justify-center text-center gap-5 my-auto py-6">
                <div className="w-16 h-16 rounded-[18px] bg-emerald-500/15 border border-emerald-500/35 text-emerald-400 flex items-center justify-center shadow-[0_0_40px_rgba(16,185,129,0.2)]">
                  <CheckCircle2 size={34} strokeWidth={2.2} />
                </div>
                <div className="flex flex-col gap-2 max-w-md">
                  <h3 className="text-[24px] font-black tracking-[-0.025em] text-white">
                    Assinatura liberada com sucesso
                  </h3>
                  <p className="text-[13.5px] text-white/70 leading-relaxed">
                    Seu <strong className="text-white">Plano {plan.name}</strong> foi ativado
                    automaticamente pelo Mercado Pago com acesso válido até{" "}
                    <strong className="text-emerald-400 tabular-nums">{estimatedExpiryDate}</strong>
                    .
                  </p>
                </div>
                {activeOrder?.id && (
                  <div className="text-[11.5px] font-mono text-white/60 bg-[#090B0E] px-3.5 py-2 rounded-[10px] border border-white/[0.07]">
                    Pedido #{activeOrder.id}
                  </div>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full max-w-sm h-12 rounded-[12px] bg-emerald-500 hover:bg-emerald-400 text-[#052E16] font-extrabold text-[14px] flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_8px_24px_rgba(16,185,129,0.28)]"
                >
                  <Sparkles size={16} />
                  <span>Começar a usar agora</span>
                </button>
              </div>
            ) : !activeOrder ? (
              /* ETAPA 1: CONFIGURAÇÃO DA FORMA DE PAGAMENTO */
              <div className="flex flex-col justify-between gap-5 h-full">
                <div className="flex flex-col gap-4">
                  {/* Cabeçalho + Seletor Segmentado Mercado Pago / Pix Manual */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div>
                      <h3 className="text-[16px] font-extrabold text-white tracking-[-0.015em]">
                        Forma de pagamento
                      </h3>
                      <p className="text-[12px] text-white/55 mt-0.5">
                        Escolha a modalidade ideal para concluir sua assinatura
                      </p>
                    </div>

                    <div
                      role="tablist"
                      aria-label="Canal de pagamento"
                      className="inline-flex items-center p-1 rounded-[11px] bg-[#090B0E] border border-white/[0.08]"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={!showManualPix}
                        onClick={() => setShowManualPix(false)}
                        className={`h-8 px-3 rounded-[8px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                          !showManualPix
                            ? "bg-white/[0.12] text-white"
                            : "text-white/55 hover:text-white"
                        }`}
                      >
                        Mercado Pago
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={showManualPix}
                        onClick={() => setShowManualPix(true)}
                        className={`h-8 px-3 rounded-[8px] text-[12px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                          showManualPix
                            ? "bg-white/[0.12] text-white"
                            : "text-white/55 hover:text-white"
                        }`}
                      >
                        Pix QR Code
                      </button>
                    </div>
                  </div>

                  {!showManualPix ? (
                    <>
                      <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Tipo de cobrança">
                        {/* Opção 1: Renovação automática · Cartão */}
                        <button
                          type="button"
                          role="radio"
                          aria-checked={billingType === "recurring"}
                          onClick={() => setBillingType("recurring")}
                          className={`group w-full text-left p-4 rounded-[14px] border transition-all cursor-pointer flex items-start gap-3.5 ${
                            billingType === "recurring"
                              ? "border-[var(--gm-primary,#FE540B)] bg-[var(--gm-primary,#FE540B)]/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                              : "border-white/[0.08] bg-[#0B0E14] hover:border-white/[0.18]"
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                              billingType === "recurring"
                                ? "border-[var(--gm-primary,#FE540B)]"
                                : "border-white/30 group-hover:border-white/50"
                            }`}
                          >
                            {billingType === "recurring" && (
                              <span className="w-2.5 h-2.5 rounded-full bg-[var(--gm-primary,#FE540B)]" />
                            )}
                          </span>

                          <div className="flex-1 min-w-0 flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <CreditCard
                                  size={15}
                                  className={
                                    billingType === "recurring"
                                      ? "text-[var(--gm-primary,#FE540B)] shrink-0"
                                      : "text-white/55 shrink-0"
                                  }
                                />
                                <span className="text-[14px] font-bold text-white truncate">
                                  Renovação automática · Cartão
                                </span>
                              </div>
                              <span className="text-[11px] font-bold text-[var(--gm-primary,#FE540B)] whitespace-nowrap shrink-0">
                                Prático
                              </span>
                            </div>
                            <p className="text-[12.5px] text-white/60 leading-relaxed">
                              Cobrança recorrente no cartão de crédito via Mercado Pago. Mantém seu
                              acesso contínuo sem precisar renovar manualmente.
                            </p>
                          </div>
                        </button>

                        {/* Opção 2: Pagamento avulso · Pix ou Cartão */}
                        <button
                          type="button"
                          role="radio"
                          aria-checked={billingType === "one_time"}
                          onClick={() => setBillingType("one_time")}
                          className={`group w-full text-left p-4 rounded-[14px] border transition-all cursor-pointer flex items-start gap-3.5 ${
                            billingType === "one_time"
                              ? "border-[var(--gm-primary,#FE540B)] bg-[var(--gm-primary,#FE540B)]/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                              : "border-white/[0.08] bg-[#0B0E14] hover:border-white/[0.18]"
                          }`}
                        >
                          <span
                            className={`mt-0.5 w-[18px] h-[18px] rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                              billingType === "one_time"
                                ? "border-[var(--gm-primary,#FE540B)]"
                                : "border-white/30 group-hover:border-white/50"
                            }`}
                          >
                            {billingType === "one_time" && (
                              <span className="w-2.5 h-2.5 rounded-full bg-[var(--gm-primary,#FE540B)]" />
                            )}
                          </span>

                          <div className="flex-1 min-w-0 flex flex-col gap-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <Zap
                                  size={15}
                                  className={
                                    billingType === "one_time"
                                      ? "text-[var(--gm-primary,#FE540B)] shrink-0"
                                      : "text-white/55 shrink-0"
                                  }
                                />
                                <span className="text-[14px] font-bold text-white truncate">
                                  Pagamento avulso · Pix ou Cartão
                                </span>
                              </div>
                              <span className="text-[11px] font-semibold text-emerald-400 whitespace-nowrap shrink-0">
                                Aprovação imediata
                              </span>
                            </div>
                            <p className="text-[12.5px] text-white/60 leading-relaxed">
                              Pagamento único para {periodDays} dias via Pix instantâneo, cartão em
                              até 12x ou boleto, sem cobrança recorrente automática.
                            </p>
                          </div>
                        </button>
                      </div>

                      {/* Campo WhatsApp com ícone */}
                      <div className="flex flex-col gap-1.5">
                        <label
                          htmlFor="mp-checkout-whatsapp"
                          className="text-[12px] font-semibold text-white/75 flex items-center justify-between gap-2"
                        >
                          <span>WhatsApp para confirmação e suporte</span>
                          <span className="text-[11px] font-normal text-white/40">Opcional</span>
                        </label>
                        <div className="relative flex items-center">
                          <MessageCircle
                            size={16}
                            className="absolute left-3.5 text-white/40 pointer-events-none"
                          />
                          <input
                            id="mp-checkout-whatsapp"
                            type="tel"
                            inputMode="tel"
                            value={whatsapp}
                            onChange={(e) => handleWhatsappChange(e.target.value)}
                            placeholder="(98) 99999-9999"
                            className="w-full h-12 pl-10 pr-4 rounded-[12px] bg-[#0B0E14] border border-white/[0.1] focus:border-[var(--gm-primary,#FE540B)] focus:ring-2 focus:ring-[var(--gm-primary,#FE540B)]/25 text-white placeholder-white/30 text-[14px] font-semibold tabular-nums outline-none transition-all"
                          />
                        </div>
                      </div>

                      {/* Aviso discreto quando token MP não estiver configurado no ambiente */}
                      {mpStatus.checked && !mpStatus.configured && (
                        <div className="p-3.5 rounded-[12px] bg-amber-500/[0.08] border border-amber-500/25 flex items-start gap-2.5 text-[12px] text-amber-100/90">
                          <AlertCircle size={15} className="text-amber-400 shrink-0 mt-0.5" />
                          <div className="flex flex-col gap-0.5 leading-snug">
                            <span className="font-bold text-amber-100">
                              Chave do Mercado Pago ainda não configurada neste servidor
                            </span>
                            <span className="text-amber-200/75">
                              Configure <code className="font-mono text-amber-100">MERCADOPAGO_ACCESS_TOKEN</code>{" "}
                              ou finalize agora usando a aba{" "}
                              <button
                                type="button"
                                onClick={() => setShowManualPix(true)}
                                className="underline font-bold text-white cursor-pointer"
                              >
                                Pix QR Code
                              </button>
                              .
                            </span>
                          </div>
                        </div>
                      )}

                      {orderError && (
                        <div className="p-3.5 rounded-[12px] bg-red-500/10 border border-red-500/30 flex items-start gap-2.5 text-[12px] text-red-200">
                          <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
                          <span>{orderError}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    /* FALLBACK: PIX MANUAL DIRETO (VISUAL REFINADO) */
                    <div className="flex flex-col sm:flex-row items-center gap-5 py-2">
                      <div className="shrink-0">
                        {qrCodeUrl ? (
                          <div className="p-3 bg-white rounded-[16px] shadow-[0_12px_36px_rgba(0,0,0,0.45)]">
                            <img
                              src={qrCodeUrl}
                              alt="QR Code Pix para pagamento do plano"
                              className="w-40 h-40 object-contain"
                            />
                          </div>
                        ) : (
                          <div className="w-44 h-44 rounded-[16px] bg-[#090B0E] border border-white/10 flex items-center justify-center text-xs text-white/55">
                            Gerando QR Code...
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0 w-full flex flex-col gap-3">
                        <div className="flex flex-col gap-1">
                          <span className="text-[13.5px] font-bold text-white">
                            Escaneie o QR Code ou copie o código Pix
                          </span>
                          <span className="text-[12px] text-white/60 leading-relaxed">
                            Favorecido:{" "}
                            <strong className="text-white/90">
                              {config.pixReceiverName || "GM EDIFICACAO"}
                            </strong>{" "}
                            · Chave: <span className="font-mono">{config.pixKey}</span>
                          </span>
                        </div>

                        <div className="w-full flex items-center gap-1.5 bg-[#090B0E] border border-white/[0.1] rounded-[11px] p-1.5">
                          <input
                            type="text"
                            readOnly
                            value={pixPayment.payload}
                            aria-label="Código Pix Copia e Cola"
                            className="bg-transparent border-0 text-[11.5px] text-white/80 font-mono flex-1 outline-none truncate px-2"
                          />
                          <button
                            type="button"
                            onClick={handleCopyPix}
                            className="h-9 px-3.5 rounded-[8px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-[#090B0E] text-[12px] font-extrabold flex items-center gap-1.5 cursor-pointer shrink-0 transition-all"
                          >
                            {copied ? <Check size={13.5} /> : <Copy size={13.5} />}
                            <span>{copied ? "Copiado" : "Copiar"}</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={handleOpenWhatsappReceipt}
                          className="w-full h-11 rounded-[11px] bg-[#25D366]/12 hover:bg-[#25D366] border border-[#25D366]/45 text-[#25D366] hover:text-[#042412] font-bold text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
                        >
                          <MessageCircle size={16} />
                          <span>Enviar comprovante no WhatsApp</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Botão Principal Etapa 1 + Meios aceitos */}
                {!showManualPix && (
                  <div className="flex flex-col gap-3 pt-1">
                    <button
                      type="button"
                      disabled={creatingOrder}
                      onClick={handleContinueToMercadoPago}
                      className="w-full h-[54px] px-6 rounded-[13px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 disabled:opacity-60 text-[#090B0E] font-black text-[15px] tracking-[-0.01em] flex items-center justify-center gap-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_12px_32px_rgba(var(--gm-primary-rgb,254,84,11),0.34)] transition-all cursor-pointer active:scale-[0.985]"
                    >
                      {creatingOrder ? (
                        <>
                          <Loader2 size={18} className="animate-spin" />
                          <span>Gerando pedido seguro...</span>
                        </>
                      ) : (
                        <>
                          <span>Continuar para o Mercado Pago</span>
                          <ArrowRight size={18} strokeWidth={2.5} />
                        </>
                      )}
                    </button>

                    <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[11.5px] text-white/45 font-medium">
                      <span>Pix instantâneo</span>
                      <span aria-hidden="true">·</span>
                      <span>Cartão em até 12x</span>
                      <span aria-hidden="true">·</span>
                      <span>Boleto</span>
                      <span aria-hidden="true">·</span>
                      <span>Compra protegida</span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* ETAPA 2: FINALIZAR NO MERCADO PAGO */
              <div className="flex flex-col justify-between gap-5 h-full">
                <div className="flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[16px] font-extrabold text-white tracking-[-0.015em]">
                        Finalizar pagamento no Mercado Pago
                      </h3>
                      <p className="text-[12px] text-white/55 mt-0.5">
                        Seu pedido foi reservado com segurança
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveOrder(null);
                        setOrderError(null);
                      }}
                      className="h-8 px-3 rounded-[9px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[12px] font-semibold text-white/75 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Alterar opção
                    </button>
                  </div>

                  {/* Painel do Pedido Pendente */}
                  <div className="rounded-[14px] border border-amber-400/30 bg-amber-500/[0.07] p-4 flex flex-col gap-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-bold text-amber-100">
                        Aguardando conclusão do pagamento
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyOrderId}
                        className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-200/80 hover:text-white transition-colors cursor-pointer"
                        title="Copiar código do pedido"
                      >
                        {copiedOrderId ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedOrderId ? "Copiado" : "Copiar ID"}</span>
                      </button>
                    </div>
                    <p className="text-[12.5px] text-white/75 leading-relaxed">
                      Toque no botão oficial do Mercado Pago abaixo para pagar com Pix, cartão de
                      crédito ou boleto. Após pagar, volte aqui e toque em{" "}
                      <strong className="text-white">Verificar aprovação</strong>.
                    </p>
                    <span className="text-[11px] font-mono text-white/50 break-all">
                      Pedido: {activeOrder.id}
                    </span>
                  </div>

                  {orderError && (
                    <div className="p-3 rounded-[11px] bg-red-500/10 border border-red-500/30 flex items-start gap-2 text-[12px] text-red-200">
                      <AlertCircle size={15} className="text-red-400 shrink-0 mt-0.5" />
                      <span>{orderError}</span>
                    </div>
                  )}

                  {/* Botão Oficial Amarelo Mercado Pago */}
                  {safeCheckoutUrl ? (
                    <div className="flex flex-col gap-2">
                      <a
                        href={safeCheckoutUrl}
                        className="w-full h-[58px] px-6 rounded-[14px] bg-[#FFE600] hover:bg-[#F7DF00] text-[#002F6C] font-black text-[15px] flex items-center justify-between gap-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_12px_34px_rgba(255,230,0,0.22)] transition-all active:scale-[0.985]"
                      >
                        <span className="inline-flex items-center gap-2.5">
                          <MercadoPagoHandshakeMark className="w-8 h-6 shrink-0" />
                          <span className="tracking-tight">Pagar com Mercado Pago</span>
                        </span>
                        <ArrowRight size={18} strokeWidth={2.6} />
                      </a>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-[12px] bg-red-500/10 border border-red-500/30 text-xs text-red-200 text-center">
                      Link do Mercado Pago indisponível. Clique em &ldquo;Alterar opção&rdquo; e
                      tente novamente.
                    </div>
                  )}

                  {/* Ações secundárias lado a lado */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={verifyingOrder}
                      onClick={handleVerifyApproval}
                      className="h-11 px-4 rounded-[11px] bg-[#161B24] hover:bg-[#1E2633] border border-white/[0.11] text-white font-bold text-[13px] flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      {verifyingOrder ? (
                        <>
                          <Loader2 size={15} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
                          <span>Consultando...</span>
                        </>
                      ) : (
                        <>
                          <RefreshCw size={15} className="text-emerald-400" />
                          <span>Verificar aprovação</span>
                        </>
                      )}
                    </button>

                    {safeCheckoutUrl ? (
                      <a
                        href={safeCheckoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-11 px-4 rounded-[11px] bg-[#0B0E14] hover:bg-white/[0.06] border border-white/[0.1] text-white/85 hover:text-white font-semibold text-[13px] flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <span>Abrir em nova aba</span>
                        <ExternalLink size={14} />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={onClose}
                        className="h-11 px-4 rounded-[11px] bg-[#0B0E14] hover:bg-white/[0.06] border border-white/[0.1] text-white/85 font-semibold text-[13px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <ChevronLeft size={15} />
                        <span>Voltar ao app</span>
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full h-10 rounded-[11px] bg-transparent hover:bg-white/[0.04] border border-white/[0.07] text-white/70 hover:text-white font-semibold text-[12.5px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ChevronLeft size={15} />
                  <span>Voltar para o CardDigital GM</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Atalho exclusivo de ativação imediata para ADM Master */}
        {isAdmin && (
          <div className="px-4 sm:px-7 pb-4">
            <div className="rounded-[14px] border border-white/[0.09] bg-[#0E1117] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[12.5px] text-white/75">
                <QrCode size={15} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                <span>
                  <strong className="text-white">Atalho ADM:</strong> aplicar {plan.name} (
                  {effectivePeriod}d) diretamente na sua conta sem cobrança.
                </span>
              </div>
              <button
                type="button"
                disabled={activatingAdmin}
                onClick={handleAdminImmediateActivation}
                className="h-9 px-4 rounded-[10px] bg-white/[0.08] hover:bg-[var(--gm-primary,#FE540B)] hover:text-[#090B0E] text-white font-bold text-[12px] flex items-center justify-center gap-1.5 cursor-pointer shrink-0 transition-colors whitespace-nowrap"
              >
                <Check size={14} strokeWidth={2.8} />
                <span>{activatingAdmin ? "Ativando..." : "Ativar imediato"}</span>
              </button>
            </div>
          </div>
        )}

        {/* 4. RODAPÉ LIMPO DO CHECKOUT */}
        <div className="px-5 sm:px-7 py-4 border-t border-white/[0.07] bg-[#0C0F14] rounded-b-[23px] flex flex-col sm:flex-row items-center justify-between gap-3">
          <span className="text-[12px] text-white/50 text-center sm:text-left">
            Você pode sair do checkout a qualquer momento sem perder seus dados.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-[10px] bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.09] text-white/85 hover:text-white font-semibold text-[12px] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <LogOut size={13.5} />
            <span>Sair do checkout</span>
          </button>
        </div>
      </div>
    </div>
  );
}
