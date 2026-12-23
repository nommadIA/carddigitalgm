import React, { useEffect, useRef, useState } from "react";
import {
  CloudDownload,
  Upload,
  Sparkles,
  Trash2,
  Link as LinkIcon,
  Send,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  BookmarkCheck,
  Image as ImageIcon,
  Share2,
} from "lucide-react";
import { WhatsAppIcon } from "../ui/WhatsAppIcon";
import GoogleDrivePickerModal from "./GoogleDrivePickerModal";
import {
  buildDeliveryShareMessage,
  buildTelegramShareUrl,
  copyDeliveryBannerImageToClipboard,
  DEFAULT_DELIVERY_HEADLINE,
  generateBranded1080CardBlob,
  getPublicDeliveryUrl,
  isMobileDevice,
  normalizeExternalDownloadUrl,
  resolvePublicDeliveryOrigin,
  resolvePublicDeliveryUrl,
  saveUserDeliveryDefaults,
  shareDeliveryWithCardFile,
  uploadDeliveryCard1080,
} from "../../lib/budgetDelivery";
import { useAutoGrowTextarea } from "../../lib/autoGrowTextarea";
import { openWhatsapp } from "../../services/whatsApp";
import { pushToast } from "../../store/toast";

interface AgencyDeliverySectionProps {
  tenantId: string;
  budgetId?: string | null;
  clientName?: string;
  clientPhone?: string | null;
  projectTitle?: string;
  companyName?: string | null;
  brandPrimary?: string | null;
  deliveryLink: string;
  onDeliveryLinkChange: (val: string) => void;
  deliveryCardUrl: string;
  onDeliveryCardUrlChange: (val: string) => void;
  deliveryMessage: string;
  onDeliveryMessageChange: (val: string) => void;
  saveAsDefault: boolean;
  onSaveAsDefaultChange: (val: boolean) => void;
  onBeforeShare?: () => Promise<void>;
  hideNumberPrefix?: boolean;
  variant?: "embedded" | "modal";
}

export default function AgencyDeliverySection({
  tenantId,
  budgetId,
  clientName,
  clientPhone,
  projectTitle,
  companyName,
  brandPrimary,
  deliveryLink,
  onDeliveryLinkChange,
  deliveryCardUrl,
  onDeliveryCardUrlChange,
  deliveryMessage,
  onDeliveryMessageChange,
  saveAsDefault,
  onSaveAsDefaultChange,
  onBeforeShare,
  hideNumberPrefix = false,
  variant = "embedded",
}: AgencyDeliverySectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const linkTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const messageTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [uploadingCard, setUploadingCard] = useState(false);
  const [generatingCard, setGeneratingCard] = useState(false);
  const [savingDefaultNow, setSavingDefaultNow] = useState(false);
  const [driveModalOpen, setDriveModalOpen] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [copiedBanner, setCopiedBanner] = useState(false);

  const isModal = variant === "modal";

  useEffect(() => {
    resolvePublicDeliveryOrigin().catch(() => {});
  }, []);

  useAutoGrowTextarea(linkTextareaRef, deliveryLink, [isModal]);
  useAutoGrowTextarea(messageTextareaRef, deliveryMessage, [isModal]);

  const hasValidLink = Boolean(deliveryLink.trim());
  const normalizedLink = normalizeExternalDownloadUrl(deliveryLink);
  const sharePageUrl = budgetId ? getPublicDeliveryUrl(budgetId) : null;
  const charCount = deliveryMessage.length;
  const canNativeShare =
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    if (!file.type.startsWith("image/")) {
      pushToast({
        type: "error",
        title: "Formato inválido",
        message: "Envie uma imagem (JPG, PNG ou WebP) para o card 1080×1080.",
      });
      return;
    }

    setUploadingCard(true);
    try {
      const publicUrl = await uploadDeliveryCard1080(tenantId, file);
      onDeliveryCardUrlChange(publicUrl);
      if (saveAsDefault && tenantId) {
        await saveUserDeliveryDefaults(tenantId, {
          cardUrl: publicUrl,
          customMessage: deliveryMessage,
        });
      }
      pushToast({
        type: "success",
        title: "Card 1080×1080 pronto!",
        message: "Imagem ajustada automaticamente para 1080×1080px otimizada para WhatsApp e Telegram.",
      });
    } catch (err: any) {
      pushToast({
        type: "error",
        title: "Erro ao enviar card",
        message: err?.message || "Não foi possível processar a imagem.",
      });
    } finally {
      setUploadingCard(false);
    }
  };

  const handleGenerateStarterCard = async () => {
    setGeneratingCard(true);
    try {
      const blob = await generateBranded1080CardBlob({
        companyName: companyName || "Agência & Design",
        brandPrimary: brandPrimary || "#FE540B",
        headline: "SEUS ARQUIVOS ESTÃO PRONTOS",
      });
      const publicUrl = await uploadDeliveryCard1080(tenantId, blob);
      onDeliveryCardUrlChange(publicUrl);
      if (saveAsDefault && tenantId) {
        await saveUserDeliveryDefaults(tenantId, {
          cardUrl: publicUrl,
          customMessage: deliveryMessage,
        });
      }
      pushToast({
        type: "success",
        title: "Capa 1080×1080 gerada!",
        message: "Card padrão criado com a identidade da sua conta.",
      });
    } catch (err: any) {
      pushToast({
        type: "error",
        title: "Erro ao gerar capa",
        message: err?.message || "Tente novamente.",
      });
    } finally {
      setGeneratingCard(false);
    }
  };

  const handleSaveDefaultExplicit = async () => {
    if (!tenantId) return;
    setSavingDefaultNow(true);
    try {
      await saveUserDeliveryDefaults(tenantId, {
        cardUrl: deliveryCardUrl,
        customMessage: deliveryMessage,
      });
      pushToast({
        type: "success",
        title: "Personalização salva!",
        message: "Seu card 1080×1080 e texto serão usados automaticamente nos próximos orçamentos Agência & Design.",
      });
    } catch (err: any) {
      pushToast({
        type: "error",
        title: "Erro ao salvar padrão",
        message: err?.message || "Tente novamente.",
      });
    } finally {
      setSavingDefaultNow(false);
    }
  };

  const resolvePreferredCardLink = async (): Promise<{
    cardUrl: string | null;
    isPublicOgReady: boolean;
  }> => {
    const publicOg = await resolvePublicDeliveryUrl(budgetId);
    if (publicOg) {
      return { cardUrl: publicOg, isPublicOgReady: true };
    }
    if (budgetId) {
      return { cardUrl: getPublicDeliveryUrl(budgetId), isPublicOgReady: false };
    }
    return { cardUrl: null, isPublicOgReady: false };
  };

  const handleShareWhatsApp = async () => {
    if (!hasValidLink) {
      pushToast({
        type: "info",
        title: "Informe o link de download",
        message: "Cole um link ou conecte o Google Drive antes de compartilhar.",
      });
      return;
    }
    if (onBeforeShare) {
      try {
        await onBeforeShare();
      } catch {}
    }

    const { cardUrl: preferredCardUrl, isPublicOgReady } = await resolvePreferredCardLink();
    const mobile = isMobileDevice();

    if (mobile && !isPublicOgReady && deliveryCardUrl && typeof navigator.share === "function") {
      try {
        const mode = await shareDeliveryWithCardFile({
          cardUrl: deliveryCardUrl,
          shareUrl: preferredCardUrl,
          deliveryLink: normalizedLink,
          customMessage: deliveryMessage,
          title: `${DEFAULT_DELIVERY_HEADLINE} · ${projectTitle || clientName || "Arquivos"}`,
        });
        if (mode === "native_file") return;
      } catch {
        // fallback para abertura direta do WhatsApp abaixo
      }
    }

    const msg = buildDeliveryShareMessage({
      shareUrl: preferredCardUrl,
      deliveryLink: normalizedLink,
      customMessage: deliveryMessage,
      clientName,
      projectTitle,
    });
    openWhatsapp(clientPhone || "", msg);
  };

  const handleShareTelegram = async () => {
    if (!hasValidLink) {
      pushToast({
        type: "info",
        title: "Informe o link de download",
        message: "Cole um link ou conecte o Google Drive antes de compartilhar.",
      });
      return;
    }
    if (onBeforeShare) {
      try {
        await onBeforeShare();
      } catch {}
    }
    const { cardUrl: preferredCardUrl } = await resolvePreferredCardLink();
    const url = buildTelegramShareUrl({
      shareUrl: preferredCardUrl,
      cardUrl: deliveryCardUrl,
      deliveryLink: normalizedLink,
      customMessage: deliveryMessage,
    });
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleCopyMessage = async () => {
    if (!hasValidLink) return;
    if (onBeforeShare) {
      try {
        await onBeforeShare();
      } catch {}
    }
    const { cardUrl: preferredCardUrl } = await resolvePreferredCardLink();
    const msg = buildDeliveryShareMessage({
      shareUrl: preferredCardUrl,
      deliveryLink: normalizedLink,
      customMessage: deliveryMessage,
      clientName,
      projectTitle,
    });
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2000);
      pushToast({
        type: "success",
        title: "Link do card copiado!",
        message: "Cole no WhatsApp ou Telegram para enviar o card clicável, texto e emojis juntos.",
      });
    } catch {
      pushToast({
        type: "error",
        title: "Erro ao copiar",
        message: "Não foi possível copiar para a área de transferência.",
      });
    }
  };

  const handleCopyBannerImage = async () => {
    if (!deliveryCardUrl) {
      pushToast({
        type: "info",
        title: "Nenhum banner selecionado",
        message: "Suba ou gere sua capa 1080×1080 antes de copiar.",
      });
      return;
    }
    const ok = await copyDeliveryBannerImageToClipboard(deliveryCardUrl);
    if (ok) {
      setCopiedBanner(true);
      setTimeout(() => setCopiedBanner(false), 2200);
      pushToast({
        type: "success",
        title: "Banner 1080×1080 copiado!",
        message: "Cole no WhatsApp Web ou Telegram como imagem.",
      });
    } else {
      pushToast({
        type: "info",
        title: "Cópia bloqueada",
        message: "Seu navegador bloqueou cópia de imagem direta.",
      });
    }
  };

  const handleNativeShare = async () => {
    if (!hasValidLink) return;
    if (onBeforeShare) {
      try {
        await onBeforeShare();
      } catch {}
    }
    const { cardUrl: preferredCardUrl } = await resolvePreferredCardLink();
    try {
      const mode = await shareDeliveryWithCardFile({
        cardUrl: deliveryCardUrl,
        shareUrl: preferredCardUrl,
        deliveryLink: normalizedLink,
        customMessage: deliveryMessage,
        title: `${DEFAULT_DELIVERY_HEADLINE} · ${projectTitle || clientName || "Arquivos"}`,
      });
      if (mode === "unsupported") {
        await handleCopyMessage();
      }
    } catch {
      // cancelled
    }
  };

  const content = (
    <>
      {/* Embedded Header (shown only when embedded inside NewBudgetModal, never duplicated in BudgetDeliveryModal) */}
      {!isModal && (
        <div className="flex items-start justify-between gap-3 flex-wrap pb-1">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="gm-nb-title text-[15px] sm:text-[16px] font-extrabold tracking-[-0.018em] inline-flex items-center gap-2">
                <CloudDownload size={16} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                <span>
                  {hideNumberPrefix
                    ? "Entrega de Arquivos & Card 1080×1080"
                    : "04. Entrega de Arquivos & Card 1080×1080"}
                </span>
              </h3>
              <span className="gm-nb-muted text-[11.5px] font-semibold">
                · Agência &amp; Design
              </span>
            </div>
            <p className="gm-nb-muted text-[12.5px] mt-1 leading-relaxed">
              Envie os arquivos concluídos com capa 1080×1080px visível no WhatsApp e Telegram, texto personalizado e link de download.
            </p>
          </div>

          <button
            type="button"
            disabled={savingDefaultNow}
            onClick={handleSaveDefaultExplicit}
            className="gm-delivery-btn gm-delivery-glass-btn px-4 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 whitespace-nowrap"
            title="Salvar este card 1080×1080 e texto como padrão individual da sua conta"
          >
            {savingDefaultNow ? (
              <Loader2 size={14} className="animate-spin shrink-0" />
            ) : (
              <BookmarkCheck size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
            )}
            <span>Salvar padrão</span>
          </button>
        </div>
      )}

      {/* Main 2-Column Studio Grid */}
      <div
        className={`grid grid-cols-1 lg:grid-cols-12 items-start ${
          isModal ? "gap-6 lg:gap-7" : "gap-5"
        }`}
      >
        {/* LEFT: 1080×1080 Cover Studio */}
        <div className={`${isModal ? "lg:col-span-5" : "lg:col-span-4"} space-y-3`}>
          <div className="flex items-center justify-between gap-2">
            <span className="gm-nb-title text-[12.5px] font-bold tracking-[-0.01em]">
              Capa da Entrega
            </span>
            <span className="gm-nb-muted text-[11.5px] font-medium tabular-nums">
              1080 × 1080 · 1:1
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleUploadFile}
            className="hidden"
          />

          <div
            onClick={() => !uploadingCard && fileInputRef.current?.click()}
            className="gm-delivery-cover-frame group relative w-full aspect-square rounded-[20px] overflow-hidden flex flex-col items-center justify-center cursor-pointer transition-all"
          >
            {deliveryCardUrl ? (
              <>
                <img
                  src={deliveryCardUrl}
                  alt="Card de entrega 1080x1080"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover block transition-transform duration-300 group-hover:scale-[1.02]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col items-center justify-center gap-2 p-4 text-center">
                  <div className="w-11 h-11 rounded-full bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center text-white">
                    <Upload size={18} />
                  </div>
                  <span className="text-white text-[12.5px] font-bold tracking-tight">
                    Trocar imagem 1080×1080
                  </span>
                </div>
                <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md text-white/95 text-[10.5px] font-semibold tracking-wide border border-white/15 tabular-nums pointer-events-none">
                  1080 × 1080 px
                </span>
              </>
            ) : (
              <div className="p-6 text-center space-y-3">
                <div className="w-14 h-14 mx-auto rounded-[16px] bg-[var(--gm-primary,#FE540B)]/12 border border-[var(--gm-primary,#FE540B)]/28 flex items-center justify-center text-[var(--gm-primary,#FE540B)]">
                  {uploadingCard ? (
                    <Loader2 size={22} className="animate-spin" />
                  ) : (
                    <ImageIcon size={22} />
                  )}
                </div>
                <div className="space-y-1">
                  <p className="gm-nb-title text-[13.5px] font-bold">
                    {uploadingCard ? "Ajustando para 1080×1080..." : "Enviar capa 1080×1080"}
                  </p>
                  <p className="gm-nb-muted text-[12px] leading-relaxed max-w-[220px] mx-auto">
                    Clique para subir sua arte. O enquadramento 1:1 é feito automaticamente.
                  </p>
                </div>
              </div>
            )}

            {uploadingCard && deliveryCardUrl && (
              <div className="absolute inset-0 bg-black/72 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-white">
                <Loader2 size={22} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
                <span className="text-[12px] font-bold">Otimizando 1080×1080...</span>
              </div>
            )}
          </div>

          {/* Cover Action Bar — uniform height (40px), radius (12px), gap (10px) */}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={uploadingCard}
              onClick={() => fileInputRef.current?.click()}
              className="gm-delivery-btn gm-delivery-glass-btn flex-1 px-3.5 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Upload size={14} className="shrink-0" />
              <span>{deliveryCardUrl ? "Trocar" : "Subir arte"}</span>
            </button>

            <button
              type="button"
              disabled={generatingCard || uploadingCard}
              onClick={handleGenerateStarterCard}
              title="Gerar capa 1080×1080 automática com sua marca"
              className="gm-delivery-btn gm-delivery-glass-btn flex-1 px-3.5 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              {generatingCard ? (
                <Loader2 size={14} className="animate-spin shrink-0" />
              ) : (
                <Sparkles size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
              )}
              <span>Gerar capa</span>
            </button>

            {deliveryCardUrl && (
              <button
                type="button"
                onClick={() => onDeliveryCardUrlChange("")}
                title="Remover capa"
                aria-label="Remover capa"
                className="gm-delivery-btn-icon gm-delivery-danger-icon flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>

          <p className="gm-nb-muted text-[11.5px] leading-relaxed">
            Exibida automaticamente como capa clicável ao compartilhar no WhatsApp e Telegram.
          </p>
        </div>

        {/* RIGHT: Composer (Auto-Growing Link + Auto-Growing Message + Rich Preview) */}
        <div
          className={`${isModal ? "lg:col-span-7" : "lg:col-span-8"} space-y-5`}
        >
          {/* 1. Link dos Arquivos (Auto-Expanding URL Box) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-3">
              <label
                htmlFor="gm-delivery-link-field"
                className="gm-nb-title flex items-center gap-1.5 text-[12.5px] font-bold tracking-[-0.01em]"
              >
                <LinkIcon size={13} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                <span>Link dos Arquivos</span>
              </label>

              <button
                type="button"
                onClick={() => setDriveModalOpen(true)}
                className="gm-delivery-btn gm-delivery-drive-btn px-4 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0 active:scale-[0.98]"
              >
                <svg viewBox="0 0 87.3 78" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                  <path
                    d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8h-27.5c0 1.55.4 3.1 1.2 4.5z"
                    fill="#0066da"
                  />
                  <path
                    d="m43.65 25-13.75-23.8c-1.35.8-2.5 1.9-3.3 3.3l-25.4 44a9.06 9.06 0 0 0 -1.2 4.5h27.5z"
                    fill="#00ac47"
                  />
                  <path
                    d="m73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5h-27.502l5.852 11.5z"
                    fill="#ea4335"
                  />
                  <path
                    d="m43.65 25 13.75-23.8c-1.35-.8-2.9-1.2-4.5-1.2h-18.5c-1.6 0-3.15.45-4.5 1.2z"
                    fill="#00832d"
                  />
                  <path
                    d="m59.8 53h-32.3l-13.75 23.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
                    fill="#2684fc"
                  />
                  <path
                    d="m73.4 26.5-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3l-13.75 23.8 16.15 28h27.45c0-1.55-.4-3.1-1.2-4.5z"
                    fill="#ffba00"
                  />
                </svg>
                <span>Google Drive</span>
              </button>
            </div>

            <div className="flex items-start gap-2.5">
              <textarea
                id="gm-delivery-link-field"
                ref={linkTextareaRef}
                rows={1}
                data-autogrow="true"
                data-autogrow-min="40"
                data-autogrow-max="132"
                inputMode="url"
                spellCheck={false}
                value={deliveryLink}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                  }
                }}
                onChange={(e) =>
                  onDeliveryLinkChange(e.target.value.replace(/[\r\n]+/g, ""))
                }
                placeholder="https://drive.google.com/drive/folders/... ou link do seu site"
                className="gm-nb-field gm-delivery-field gm-autogrow-textarea flex-1 min-h-[40px] px-3.5 py-2 rounded-[12px] text-[13px] leading-[1.55] break-all resize-none"
              />
              {hasValidLink && (
                <a
                  href={normalizedLink}
                  target="_blank"
                  rel="noreferrer"
                  title="Testar link de download"
                  aria-label="Testar link de download"
                  className="gm-delivery-btn-icon gm-delivery-glass-btn flex items-center justify-center shrink-0"
                >
                  <ExternalLink size={15} />
                </a>
              )}
            </div>
          </div>

          {/* 2. Mensagem Personalizada (Comfortable Default Height + Smooth Auto-Grow) */}
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <label
                htmlFor="gm-delivery-message-field"
                className="gm-nb-title text-[12.5px] font-bold tracking-[-0.01em]"
              >
                Mensagem Personalizada
              </label>
              <span className="gm-nb-muted text-[11px] font-medium tabular-nums shrink-0">
                {charCount} {charCount === 1 ? "caractere" : "caracteres"}
              </span>
            </div>

            <textarea
              id="gm-delivery-message-field"
              ref={messageTextareaRef}
              rows={4}
              data-autogrow="true"
              data-autogrow-min="120"
              data-autogrow-max="360"
              value={deliveryMessage}
              onChange={(e) => onDeliveryMessageChange(e.target.value)}
              placeholder="Ex: Seus arquivos finais em alta resolução já estão prontos para download. Qualquer dúvida, estamos à disposição!"
              className="gm-nb-field gm-delivery-field gm-autogrow-textarea w-full min-h-[120px] px-4 py-3 rounded-[14px] text-[13.5px] leading-[1.6] resize-none"
            />

            <div className="flex items-center justify-between gap-3 flex-wrap pt-0.5">
              <span className="gm-nb-muted text-[11.5px]">
                Cabeçalho fixo:{" "}
                <span className="gm-nb-title font-semibold">
                  {DEFAULT_DELIVERY_HEADLINE}
                </span>
              </span>

              {/* Sleek Toggle Switch for Per-User Defaults */}
              <button
                type="button"
                role="switch"
                aria-checked={saveAsDefault}
                onClick={() => onSaveAsDefaultChange(!saveAsDefault)}
                className="inline-flex items-center gap-2 text-[11.5px] font-semibold gm-nb-muted hover:text-[var(--gm-primary,#FE540B)] transition-colors cursor-pointer select-none"
              >
                <span
                  className={`relative inline-flex h-[18px] w-[32px] shrink-0 items-center rounded-full transition-colors ${
                    saveAsDefault
                      ? "bg-[var(--gm-primary,#FE540B)]"
                      : "bg-zinc-600/50"
                  }`}
                >
                  <span
                    className={`inline-block h-[14px] w-[14px] rounded-full bg-white shadow-sm transition-transform ${
                      saveAsDefault ? "translate-x-[16px]" : "translate-x-[2px]"
                    }`}
                  />
                </span>
                <span>Manter como padrão da conta</span>
              </button>
            </div>
          </div>

          {/* 3. Realistic Live Share Preview (WhatsApp & Telegram) */}
          <div className="gm-delivery-preview-card rounded-[18px] p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11.5px] gm-nb-muted font-semibold">
                <span className="gm-nb-title font-bold">Prévia do Envio</span>
                <span aria-hidden="true">·</span>
                <span>WhatsApp &amp; Telegram</span>
              </div>
              {sharePageUrl && hasValidLink && (
                <a
                  href={sharePageUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11.5px] font-semibold text-[var(--gm-primary,#FE540B)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <span>Abrir card</span>
                  <ExternalLink size={11} />
                </a>
              )}
            </div>

            {/* Simulated Rich Card Message Bubble */}
            <div className="gm-delivery-bubble rounded-[14px] p-3 flex items-start gap-3.5">
              <div className="w-[68px] h-[68px] rounded-[11px] overflow-hidden bg-black/30 border border-white/10 shrink-0 flex items-center justify-center">
                {deliveryCardUrl ? (
                  <img
                    src={deliveryCardUrl}
                    alt="Miniatura 1080x1080"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ImageIcon size={20} className="gm-nb-muted opacity-50" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <p className="gm-nb-title text-[13px] font-extrabold leading-snug">
                  {DEFAULT_DELIVERY_HEADLINE}
                </p>
                <p className="gm-nb-muted text-[12px] leading-[1.45] whitespace-pre-line line-clamp-4">
                  {deliveryMessage.trim() ||
                    "Digite acima a mensagem personalizada que acompanhará o card e o link."}
                </p>
                <p className="text-[11px] font-mono text-[var(--gm-primary,#FE540B)] truncate pt-0.5">
                  {hasValidLink
                    ? sharePageUrl || normalizedLink
                    : "Informe o link de download acima para habilitar o envio"}
                </p>
              </div>
            </div>

            {/* Share Actions — Identical Height (40px), Curvature (12px), and Spacing (10px) */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={!hasValidLink}
                  onClick={handleShareWhatsApp}
                  className="gm-delivery-btn gm-delivery-share-wa px-4 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                  <WhatsAppIcon size={14} />
                  <span>WhatsApp</span>
                </button>

                <button
                  type="button"
                  disabled={!hasValidLink}
                  onClick={handleShareTelegram}
                  className="gm-delivery-btn gm-delivery-share-tg px-4 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                  <Send size={13.5} className="shrink-0" />
                  <span>Telegram</span>
                </button>

                <button
                  type="button"
                  disabled={!hasValidLink}
                  onClick={handleCopyMessage}
                  className="gm-delivery-btn gm-delivery-glass-btn px-4 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                  {copiedMsg ? (
                    <Check size={14} className="text-emerald-400 shrink-0" />
                  ) : (
                    <Copy size={14} className="shrink-0" />
                  )}
                  <span>{copiedMsg ? "Copiado" : "Copiar Link"}</span>
                </button>
              </div>

              {(deliveryCardUrl || canNativeShare) && (
                <div
                  className={`grid gap-2.5 ${
                    deliveryCardUrl && canNativeShare
                      ? "grid-cols-1 sm:grid-cols-2"
                      : "grid-cols-1"
                  }`}
                >
                  {deliveryCardUrl && (
                    <button
                      type="button"
                      onClick={handleCopyBannerImage}
                      className="gm-delivery-btn gm-delivery-glass-btn px-4 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap active:scale-[0.98]"
                      title="Copia o banner 1080×1080 para colar com Ctrl+V no WhatsApp Web ou Telegram"
                    >
                      {copiedBanner ? (
                        <Check size={14} className="text-emerald-400 shrink-0" />
                      ) : (
                        <ImageIcon size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                      )}
                      <span>{copiedBanner ? "Banner copiado!" : "Copiar Banner"}</span>
                    </button>
                  )}

                  {canNativeShare && (
                    <button
                      type="button"
                      disabled={!hasValidLink}
                      onClick={handleNativeShare}
                      className="gm-delivery-btn gm-delivery-glass-btn px-4 text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98]"
                      title="Enviar imagem 1080×1080 + texto direto no celular"
                    >
                      <Share2 size={14} className="shrink-0" />
                      <span>Compartilhar no App</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Google Drive Modal */}
      <GoogleDrivePickerModal
        open={driveModalOpen}
        onClose={() => setDriveModalOpen(false)}
        onSelectLink={(url, item) => {
          onDeliveryLinkChange(url);
          pushToast({
            type: "success",
            title: "Link do Google Drive inserido!",
            message: item.name,
          });
        }}
      />
    </>
  );

  if (isModal) {
    return <div className="space-y-5">{content}</div>;
  }

  return (
    <section className="gm-nb-card rounded-[20px] p-4 sm:p-5 space-y-4">
      {content}
    </section>
  );
}
