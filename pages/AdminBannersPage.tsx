import React, { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  CreditCard,
  Crown,
  ExternalLink,
  FileText,
  Film,
  HardDriveDownload,
  Image as ImageIcon,
  LayoutGrid,
  Loader2,
  Minus,
  Monitor,
  Move,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Sparkles,
  StickyNote,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  BannerGalleryIcon,
  BannerGroup,
  BannerIconConfig,
  BannerIconFit,
  BannerImageVariant,
  BannerSlotConfig,
  BannerSlotId,
  BannerSlotMeta,
  CAROUSEL_BANNER_SLOTS,
  CHECKOUT_BANNER_SLOTS,
  DEFAULT_ICON_CONFIG,
  DEFAULT_VARIANT,
  DOWNLOADER_BANNER_SLOTS,
  FramingPreset,
  LOGIN_BANNER_SLOTS,
  PLAN_BANNER_SLOTS,
  PLAN_FULL_BANNER_SLOTS,
  PLAN_MINI_BANNER_SLOTS,
  TOP_BANNER_SLOTS,
  createEmptySlotConfig,
  isBannerGifUrl,
  isBannerVideoUrl,
  normalizeIconConfig,
  normalizeSlotConfig,
  uploadGlobalBannerIcon,
  uploadGlobalBannerImage,
} from "../lib/globalBanners";
import defaultCheckoutBanner from "../src/assets/images/checkout_premium_banner_1797617286558.jpg";
import { useGlobalBanners } from "../store/GlobalBannersContext";
import { useAuth } from "../store/AuthContext";

const FRAMING_PRESETS: Array<{
  id: FramingPreset;
  label: string;
  posX?: number;
  posY?: number;
}> = [
  { id: "center", label: "Centro", posX: 50, posY: 50 },
  { id: "top", label: "Topo", posX: 50, posY: 0 },
  { id: "bottom", label: "Base", posX: 50, posY: 100 },
  { id: "left", label: "Esquerda", posX: 0, posY: 50 },
  { id: "right", label: "Direita", posX: 100, posY: 50 },
  { id: "free", label: "Livre" },
];

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function getDefaultSlotIcon(slotId: BannerSlotId) {
  switch (slotId) {
    case "hero_budgets":
      return FileText;
    case "hero_clients":
      return Users;
    case "hero_financial":
      return Wallet;
    case "hero_expenses":
      return Receipt;
    case "hero_market":
      return ShoppingCart;
    case "hero_notes":
      return StickyNote;
    case "hero_bio":
      return Smartphone;
    case "hero_plans":
      return Crown;
    case "hero_configuracoes":
      return Settings;
    case "hero_admin":
      return ShieldCheck;
    case "motor_download":
      return HardDriveDownload;
    case "checkout_mercadopago":
      return CreditCard;
    default:
      return LayoutGrid;
  }
}

interface SlotCardProps {
  meta: BannerSlotMeta;
  config: BannerSlotConfig;
  highlighted: boolean;
  iconGallery: BannerGalleryIcon[];
  onAddGalleryIcons: (icons: BannerGalleryIcon[]) => void;
  onChange: (slotId: BannerSlotId, next: BannerSlotConfig) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const BannerSlotEditorCard: React.FC<SlotCardProps> = ({
  meta,
  config,
  highlighted,
  iconGallery,
  onAddGalleryIcons,
  onChange,
  onNotify,
}) => {
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [uploading, setUploading] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [showIconPicker, setShowIconPicker] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const iconInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const dragOriginRef = useRef<{
    clientX: number;
    clientY: number;
    startPosX: number;
    startPosY: number;
  } | null>(null);
  const pinchDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const variant: BannerImageVariant = config[device] || DEFAULT_VARIANT;
  const iconConfig: BannerIconConfig = normalizeIconConfig(config.icon);
  const supportsCustomIcon = meta.group === "top" || meta.group === "downloader";
  const DefaultSlotIcon = getDefaultSlotIcon(meta.id);

  useEffect(() => {
    setUrlInput(variant.url || "");
  }, [variant.url, device]);

  const patchVariant = (patch: Partial<BannerImageVariant>) => {
    onChange(meta.id, {
      ...config,
      [device]: {
        ...variant,
        ...patch,
      },
    });
  };

  const patchIcon = (patch: Partial<BannerIconConfig>) => {
    onChange(meta.id, {
      ...config,
      icon: {
        ...iconConfig,
        ...patch,
      },
    });
  };

  const handleIconFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingIcon(true);
    try {
      const publicUrl = await uploadGlobalBannerIcon(file, meta.id);
      const cleanName = file.name.replace(/\.[^/.]+$/, "").slice(0, 40) || meta.title;
      onAddGalleryIcons([
        {
          id: `icon_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          url: publicUrl,
          name: cleanName,
          createdAt: new Date().toISOString(),
        },
      ]);
      patchIcon({ url: publicUrl });
      onNotify(
        `Ícone enviado para ${meta.title} e adicionado à galeria. Clique em "Salvar no banco de dados" para publicar.`
      );
    } catch (err: any) {
      onNotify(err?.message || "Erro ao enviar ícone.", true);
    } finally {
      setUploadingIcon(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploading(true);
    try {
      const publicUrl = await uploadGlobalBannerImage(meta.id, device, file);
      patchVariant({
        url: publicUrl,
        posX: 50,
        posY: 50,
        zoom: 1,
        preset: "center",
      });
      const isVid = isBannerVideoUrl(publicUrl) || file.type.startsWith("video/");
      const isGifFile = isBannerGifUrl(publicUrl) || file.type === "image/gif";
      const kindLabel = isVid ? "Vídeo em loop" : isGifFile ? "GIF animado" : "Imagem";
      onNotify(
        `${kindLabel} (${device === "desktop" ? "Desktop" : "Smartphone"}) enviado para ${meta.title}. Clique em "Salvar no banco de dados" para publicar.`
      );
    } catch (err: any) {
      onNotify(err?.message || "Erro ao enviar mídia.", true);
    } finally {
      setUploading(false);
    }
  };

  const handleResetDefault = () => {
    patchVariant({ ...DEFAULT_VARIANT });
    setUrlInput("");
  };

  const handleUrlCommit = (nextVal: string) => {
    setUrlInput(nextVal);
    const trimmed = nextVal.trim();
    if (!trimmed) {
      patchVariant({ url: null });
      return;
    }
    if (
      trimmed.startsWith("https://") ||
      trimmed.startsWith("http://") ||
      trimmed.startsWith("/")
    ) {
      patchVariant({ url: trimmed });
    }
  };

  const handlePresetClick = (preset: (typeof FRAMING_PRESETS)[number]) => {
    if (preset.id === "free") {
      patchVariant({ preset: "free" });
      return;
    }
    patchVariant({
      preset: preset.id,
      posX: preset.posX ?? 50,
      posY: preset.posY ?? 50,
    });
  };

  const handleZoomChange = (nextZoom: number) => {
    const clamped = Math.round(clamp(nextZoom, 1, 2.5) * 100) / 100;
    patchVariant({ zoom: clamped });
  };

  const handlePreviewPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!variant.url) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    dragOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startPosX: variant.posX,
      startPosY: variant.posY,
    };
  };

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current || !previewRef.current) return;
    const rect = previewRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dx = e.clientX - dragOriginRef.current.clientX;
    const dy = e.clientY - dragOriginRef.current.clientY;
    const sensitivity = 100 / Math.max(0.85, variant.zoom);
    const nextX = round1(
      clamp(dragOriginRef.current.startPosX - (dx / rect.width) * sensitivity, 0, 100)
    );
    const nextY = round1(
      clamp(dragOriginRef.current.startPosY - (dy / rect.height) * sensitivity, 0, 100)
    );
    patchVariant({
      posX: nextX,
      posY: nextY,
      preset: "free",
    });
  };

  const handlePreviewPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragOriginRef.current) {
      dragOriginRef.current = null;
      setDragging(false);
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  const handlePreviewWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!variant.url) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    handleZoomChange(variant.zoom + delta);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!variant.url || e.touches.length !== 2) return;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    const dist = Math.hypot(dx, dy);
    if (pinchDistRef.current === null) {
      pinchDistRef.current = dist;
      pinchStartZoomRef.current = variant.zoom;
      return;
    }
    const ratio = dist / Math.max(1, pinchDistRef.current);
    handleZoomChange(pinchStartZoomRef.current * ratio);
  };

  const handleTouchEnd = () => {
    pinchDistRef.current = null;
  };

  const isCarousel = meta.group === "carousel";
  const isPlan = meta.group === "plans";
  const isLogin = meta.group === "login";
  const isDownloader = meta.group === "downloader";
  const isCheckout = meta.group === "checkout";
  const isFullPlan = meta.id.startsWith("plan_full_");
  const isVideoVariant = isBannerVideoUrl(variant.url);
  const isGifVariant = isBannerGifUrl(variant.url);
  const hasDesktop = Boolean(config.desktop?.url);
  const hasMobile = Boolean(config.mobile?.url);
  const recommendedText =
    device === "desktop" ? meta.desktopRecommended : meta.mobileRecommended;
  const zoomPercent = Math.round(variant.zoom * 100);

  const planVisualMeta = useMemo(() => {
    if (meta.id === "plan_basico" || meta.id === "plan_full_basico") {
      return {
        shortName: "Essencial",
        tabCode: "01 · ESSENCIAL",
        kicker: "PARA O DIA A DIA",
        badge: "ESSENCIAL",
        tabBadge: null as string | null,
        accent: "#38BDF8",
        tabBg: "rgba(16, 32, 46, 0.90)",
        tabBorder: "rgba(56, 189, 248, 0.35)",
        cardBorder: "rgba(56, 189, 248, 0.42)",
        badgeBg: "rgba(56, 189, 248, 0.20)",
        badgeBorder: "rgba(56, 189, 248, 0.45)",
        badgeText: "#E0F2FE",
        btnBg: "#E2E8F0",
        btnText: "#0F172A",
        fullBtnBg: "rgba(24, 25, 32, 0.85)",
        fullBtnText: "#FFFFFF",
        fullBtnBorder: "rgba(255, 255, 255, 0.16)",
        cta: "Quero ser Essencial →",
        fullCta: "Assinar Essencial →",
        quotaValue: "15",
        quotaLabel: "orçamentos por mês",
        quotaSub: "Renovação mensal da cota",
        features: [
          "Até 15 orçamentos por mês (PDF simples)",
          "Gestão reduzida de até 20 clientes ativos",
          "Resumo Financeiro mensal básico",
        ],
        defaultBg: "#111827",
      };
    }
    if (meta.id === "plan_avancado" || meta.id === "plan_full_avancado") {
      return {
        shortName: "Profissional",
        tabCode: "03 · PROFISSIONAL",
        kicker: "MAIS COMPLETO • ACESSO TOTAL",
        badge: "★ VIP · DESTAQUE",
        tabBadge: "VIP",
        accent: "#34D399",
        tabBg: "rgba(15, 36, 29, 0.90)",
        tabBorder: "rgba(16, 185, 129, 0.35)",
        cardBorder: "rgba(16, 185, 129, 0.45)",
        badgeBg: "rgba(16, 185, 129, 0.22)",
        badgeBorder: "rgba(52, 211, 153, 0.45)",
        badgeText: "#D1FAE5",
        btnBg: "#10B981",
        btnText: "#052E16",
        fullBtnBg: "rgba(16, 185, 129, 0.18)",
        fullBtnText: "#6EE7B7",
        fullBtnBorder: "rgba(16, 185, 129, 0.42)",
        cta: "Quero ser Profissional →",
        fullCta: "Assinar Profissional →",
        quotaValue: "∞",
        quotaLabel: "orçamentos ilimitados",
        quotaSub: "Sem limites de cadastros",
        features: [
          "100% dos módulos e recursos sem limites",
          "Minha Bio / Portfólio Website ilimitado",
          "Notificações Push e suporte VIP prioritário",
        ],
        defaultBg: "#0B1F19",
      };
    }
    return {
      shortName: "Criador",
      tabCode: "02 · CRIADOR",
      kicker: "MAIS ESPAÇO PARA CRIAR",
      badge: "★ MAIS ESCOLHIDO",
      tabBadge: "MAIS ESCOLHIDO",
      accent: "var(--gm-primary, #FE540B)",
      tabBg: "rgba(42, 21, 11, 0.90)",
      tabBorder: "rgba(var(--gm-primary-rgb, 254, 84, 11), 0.48)",
      cardBorder: "var(--gm-primary, #FE540B)",
      badgeBg: "rgba(var(--gm-primary-rgb, 254, 84, 11), 0.24)",
      badgeBorder: "rgba(var(--gm-primary-rgb, 254, 84, 11), 0.55)",
      badgeText: "#FFFFFF",
      btnBg: "var(--gm-primary, #FE540B)",
      btnText: "var(--gm-primary-foreground, #FFFFFF)",
      fullBtnBg: "var(--gm-primary, #FE540B)",
      fullBtnText: "var(--gm-primary-foreground, #09090B)",
      fullBtnBorder: "var(--gm-primary, #FE540B)",
      cta: "Quero ser Criador →",
      fullCta: "✓ Assinar Criador",
      quotaValue: "100",
      quotaLabel: "orçamentos por mês",
      quotaSub: "Produção ativa para o dia a dia",
      features: [
        "Até 100 orçamentos por mês",
        "Papel Timbrado A4 Oficial & Relatório DRE",
        "Minha Bio / Portfólio Website liberada",
      ],
      defaultBg: "#1C120C",
    };
  }, [meta.id]);

  return (
    <article
      id={`gm-banner-editor-card-${meta.id}`}
      className={`gm-banner-editor-card scroll-mt-24 rounded-[20px] sm:rounded-[22px] border p-4 sm:p-5 flex flex-col gap-3.5 sm:gap-4 transition-all ${
        highlighted ? "is-highlighted" : ""
      }`}
    >
      {/* Header do Card */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h3 className="gm-banner-card-title text-[15px] sm:text-[16px] font-bold tracking-[-0.02em] leading-snug truncate">
            {meta.title}
          </h3>
          <p className="gm-banner-card-sub text-[11.5px] sm:text-[12px] font-medium mt-0.5 truncate">
            {recommendedText} · {isLogin ? "Imagem/GIF até 8 MB · Vídeo Loop até 25 MB" : "Máx. 8 MB"}
          </p>
        </div>

        {/* Seletor Desktop / Smartphone */}
        <div
          className="gm-banner-device-switch grid grid-cols-2 sm:inline-flex items-center p-1 rounded-full border w-full sm:w-auto shrink-0"
          role="tablist"
          aria-label={`Versão do banner ${meta.title}`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={device === "desktop"}
            onClick={() => setDevice("desktop")}
            className={`gm-banner-device-btn h-8 px-3 rounded-full text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              device === "desktop" ? "is-active" : ""
            }`}
          >
            <Monitor size={13.5} />
            <span>Desktop</span>
            {hasDesktop && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-current opacity-85"
                aria-label="Imagem desktop configurada"
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={device === "mobile"}
            onClick={() => setDevice("mobile")}
            className={`gm-banner-device-btn h-8 px-3 rounded-full text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              device === "mobile" ? "is-active" : ""
            }`}
          >
            <Smartphone size={13.5} />
            <span>Smartphone</span>
            {hasMobile && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-current opacity-85"
                aria-label="Imagem smartphone configurada"
              />
            )}
          </button>
        </div>
      </div>

      {/* Pré-visualização Interativa */}
      <div className="flex justify-center">
        {isLogin ? (
          <div
            ref={previewRef}
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerUp}
            onPointerCancel={handlePreviewPointerUp}
            onWheel={handlePreviewWheel}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`relative overflow-hidden rounded-[22px] border border-white/14 select-none touch-none flex flex-col justify-between transition-all bg-[#07080B] ${
              device === "mobile"
                ? "w-full max-w-[360px] aspect-[2/1] p-4"
                : "w-full aspect-[16/10] sm:aspect-[4/3] max-h-[420px] p-6 sm:p-7"
            } ${
              variant.url
                ? dragging
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            }`}
          >
            {/* Mídia personalizada (Vídeo Loop, GIF animado ou Imagem Banner) */}
            {variant.url ? (
              <>
                {isVideoVariant ? (
                  <video
                    key={variant.url}
                    src={variant.url}
                    autoPlay
                    muted
                    loop
                    playsInline
                    className="w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
                    style={{
                      objectPosition: `${variant.posX}% ${variant.posY}%`,
                      transform: `scale(${variant.zoom})`,
                      transformOrigin: `${variant.posX}% ${variant.posY}%`,
                    }}
                  />
                ) : (
                  <img
                    src={variant.url}
                    alt={meta.title}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
                    style={{
                      objectPosition: `${variant.posX}% ${variant.posY}%`,
                      transform: `scale(${variant.zoom})`,
                      transformOrigin: `${variant.posX}% ${variant.posY}%`,
                    }}
                  />
                )}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      device === "mobile"
                        ? "linear-gradient(180deg, rgba(6,7,10,0.16) 0%, rgba(6,7,10,0.68) 100%)"
                        : "linear-gradient(180deg, rgba(6,7,10,0.22) 0%, rgba(6,7,10,0.15) 45%, rgba(6,7,10,0.88) 100%)",
                  }}
                />
              </>
            ) : (
              <div className="absolute inset-0 pointer-events-none">
                <div
                  className="absolute inset-0 opacity-[0.14]"
                  style={{
                    backgroundImage:
                      "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)",
                    backgroundSize: "36px 36px",
                  }}
                />
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-56 h-56 rounded-full bg-[#FE540B]/20 blur-3xl" />
              </div>
            )}

            {/* Topo da prévia */}
            <div className="relative z-10 flex items-center justify-between gap-2 pointer-events-none">
              <span className="px-2.5 py-1 rounded-full bg-black/60 border border-white/15 text-[10px] font-bold text-white/90 uppercase tracking-wider inline-flex items-center gap-1.5">
                {isVideoVariant ? (
                  <>
                    <Film size={11} className="text-[var(--gm-primary,#FE540B)]" />
                    <span>Vídeo Loop</span>
                  </>
                ) : isGifVariant ? (
                  <>
                    <ImageIcon size={11} className="text-[var(--gm-primary,#FE540B)]" />
                    <span>GIF Animado</span>
                  </>
                ) : variant.url ? (
                  <>
                    <ImageIcon size={11} className="text-[var(--gm-primary,#FE540B)]" />
                    <span>Banner Personalizado</span>
                  </>
                ) : (
                  <span>Logo Animado Padrão</span>
                )}
              </span>

              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#13141A]/85 border border-white/12 text-[10px] font-semibold text-white/85">
                <ShieldCheck size={11} className="text-[#FE540B]" />
                <span>App Oficial</span>
              </span>
            </div>

            {/* Centro da prévia quando vazio (simula logo animado padrão) */}
            {!variant.url && (
              <div className="relative z-10 flex-1 flex flex-col items-center justify-center pointer-events-none my-1">
                <div
                  className={`${
                    device === "mobile" ? "w-12 h-12 rounded-2xl" : "w-20 h-20 rounded-[22px]"
                  } bg-gradient-to-br from-[#FE540B]/70 via-[#FE540B]/20 to-white/15 p-[1.5px] shadow-xl`}
                >
                  <div className="w-full h-full rounded-[inherit] bg-[#222328] flex items-center justify-center font-black text-white text-lg">
                    GM
                  </div>
                </div>
                {device === "desktop" && (
                  <span className="mt-2.5 text-sm font-extrabold text-white tracking-tight">
                    CardDigital <span className="text-[#FE540B]">GM</span>
                  </span>
                )}
              </div>
            )}

            {/* Base da prévia (simula tipografia do painel de login) */}
            <div className="relative z-10 flex items-end justify-between gap-3 pointer-events-none">
              <div className="min-w-0">
                {device === "desktop" ? (
                  <>
                    <span className="text-[9.5px] font-mono uppercase tracking-[0.18em] text-[#FE540B] font-bold block">
                      CARD DIGITAL GM · PLATAFORMA
                    </span>
                    <span className="text-[17px] sm:text-[20px] font-black text-white tracking-tight leading-tight block mt-0.5">
                      Seu estúdio criativo, de volta em um clique.
                    </span>
                  </>
                ) : (
                  <span className="text-[11.5px] font-bold text-white/95 block truncate">
                    Vitrine Mobile · Formato exato 2:1
                  </span>
                )}
              </div>

              {variant.url && (
                <div className="px-2.5 py-1 rounded-full bg-[#0B0C10]/82 border border-white/15 text-[10.5px] font-bold text-white tabular-nums inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                  <Move size={10.5} className="text-[var(--gm-primary,#FE540B)]" />
                  <span>
                    X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : isCarousel ? (
          <div
            className={`w-full rounded-[20px] overflow-hidden border border-white/10 grid grid-cols-2 items-stretch transition-all ${
              device === "mobile"
                ? "max-w-[360px] min-h-[156px]"
                : "min-h-[214px]"
            }`}
          >
            <div
              className={`gm-banner-preview-metric flex flex-col justify-center gap-1 bg-[#131419] min-w-0 ${
                device === "mobile" ? "p-4 min-h-[156px]" : "p-6 sm:p-7 min-h-[214px]"
              }`}
            >
              <span className="text-[11.5px] sm:text-[12.5px] font-bold text-[var(--gm-primary,#FE540B)] truncate">
                {meta.title}
              </span>
              <span
                className={`font-extrabold text-white tracking-[-0.03em] tabular-nums leading-tight truncate ${
                  device === "mobile" ? "text-[19px]" : "text-[26px]"
                }`}
              >
                {meta.sampleValue}
              </span>
              <span className="text-[11px] sm:text-[12px] font-medium text-white/60 line-clamp-2">
                {meta.sampleSub}
              </span>
            </div>

            <div
              ref={previewRef}
              onPointerDown={handlePreviewPointerDown}
              onPointerMove={handlePreviewPointerMove}
              onPointerUp={handlePreviewPointerUp}
              onPointerCancel={handlePreviewPointerUp}
              onWheel={handlePreviewWheel}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              className={`relative self-stretch h-full overflow-hidden bg-[#181920] border-l border-white/[0.08] flex items-center justify-center select-none touch-none ${
                device === "mobile" ? "min-h-[156px]" : "min-h-[214px]"
              } ${
                variant.url
                  ? dragging
                    ? "cursor-grabbing"
                    : "cursor-grab"
                  : "cursor-default"
              }`}
            >
              {variant.url ? (
                <>
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-cover bg-no-repeat pointer-events-none select-none"
                    style={{
                      backgroundImage: `url("${variant.url}")`,
                      backgroundPosition: `${variant.posX}% ${variant.posY}%`,
                      transform: `scale(${Math.max(1, variant.zoom || 1)})`,
                      transformOrigin: `${variant.posX}% ${variant.posY}%`,
                    }}
                  />
                  <img
                    src={variant.url}
                    alt={meta.title}
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className="gm-banner-fill-img w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      objectPosition: `${variant.posX}% ${variant.posY}%`,
                      transform: `scale(${Math.max(1, variant.zoom || 1)})`,
                      transformOrigin: `${variant.posX}% ${variant.posY}%`,
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent pointer-events-none" />
                  <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#0B0C10]/82 border border-white/15 text-[10.5px] font-bold text-white tabular-nums inline-flex items-center gap-1.5 pointer-events-none whitespace-nowrap">
                    <Move size={10.5} className="text-[var(--gm-primary,#FE540B)]" />
                    <span>
                      X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex flex-col items-center gap-2 text-center px-3 pointer-events-none">
                  <div className="w-11 h-11 rounded-[14px] bg-[var(--gm-primary,#FE540B)]/15 border border-[var(--gm-primary,#FE540B)]/35 text-[var(--gm-primary,#FE540B)] flex items-center justify-center">
                    <ImageIcon size={20} />
                  </div>
                  <span className="text-[11px] font-semibold text-white/70">
                    Padrão do tema ativo
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : isPlan && isFullPlan ? (
          <div
            ref={previewRef}
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerUp}
            onPointerCancel={handlePreviewPointerUp}
            onWheel={handlePreviewWheel}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`gm-plan-mini-card relative overflow-hidden rounded-[20px] select-none touch-none flex flex-col justify-between transition-all ${
              device === "mobile"
                ? "w-full max-w-[280px] min-h-[380px]"
                : "w-full max-w-[330px] min-h-[410px]"
            } ${
              variant.url
                ? dragging
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            }`}
            style={{
              backgroundColor: "#131315",
              border: `1.5px solid ${planVisualMeta.cardBorder}`,
            }}
          >
            {variant.url && (
              <img
                src={variant.url}
                alt={meta.title}
                draggable={false}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
                style={{
                  objectPosition: `${variant.posX}% ${variant.posY}%`,
                  transform: `scale(${variant.zoom})`,
                  transformOrigin: `${variant.posX}% ${variant.posY}%`,
                }}
              />
            )}

            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: variant.url
                  ? "linear-gradient(180deg, rgba(10,12,18,0.52) 0%, rgba(10,12,18,0.78) 42%, rgba(10,12,18,0.93) 100%)"
                  : "linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(10,12,18,0.28) 100%)",
              }}
            />

            {/* Aba Superior de Pasta (igual à página /planos) */}
            <div
              className="relative z-10 px-4 py-2.5 flex items-center justify-between gap-2 pointer-events-none"
              style={{
                backgroundColor: planVisualMeta.tabBg,
                borderBottom: `1px solid ${planVisualMeta.tabBorder}`,
              }}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="text-[10px] font-mono font-black uppercase tracking-wider truncate"
                  style={{ color: planVisualMeta.accent }}
                >
                  {planVisualMeta.tabCode}
                </span>
                {planVisualMeta.tabBadge && (
                  <span
                    className="px-1.5 py-0.5 rounded-[4px] text-[8.5px] font-mono font-black uppercase shrink-0"
                    style={{
                      backgroundColor: planVisualMeta.badgeBg,
                      color: planVisualMeta.badgeText,
                      border: `1px solid ${planVisualMeta.badgeBorder}`,
                    }}
                  >
                    {planVisualMeta.tabBadge}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-black text-white tabular-nums shrink-0">
                {meta.sampleValue}
                <span className="text-[9px] font-normal text-white/70">/mês</span>
              </span>
            </div>

            {/* Corpo do Card Vertical em Tamanho Real */}
            <div className="relative z-10 p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3 pointer-events-none">
              <div className="space-y-3">
                <div className="space-y-0.5">
                  <span
                    className="text-[9.5px] font-mono font-bold uppercase tracking-wider block"
                    style={{ color: planVisualMeta.accent }}
                  >
                    {planVisualMeta.kicker}
                  </span>
                  <span className="text-[19px] font-black text-white tracking-tight block leading-tight">
                    {planVisualMeta.shortName}
                  </span>
                  <p className="text-[11px] text-white/75 leading-snug line-clamp-2">
                    {meta.sampleSub}
                  </p>
                </div>

                <div className="flex items-baseline gap-1 tabular-nums">
                  <span className="text-[28px] font-black text-white tracking-tight leading-none">
                    {meta.sampleValue}
                  </span>
                  <span className="text-[11px] text-white/70 font-mono">/mês</span>
                </div>

                <div
                  className="w-full h-9 rounded-full flex items-center justify-center text-[11.5px] font-bold"
                  style={{
                    backgroundColor: planVisualMeta.fullBtnBg,
                    color: planVisualMeta.fullBtnText,
                    border: `1px solid ${planVisualMeta.fullBtnBorder}`,
                  }}
                >
                  {planVisualMeta.fullCta}
                </div>

                <div className="rounded-lg bg-black/55 border border-white/12 px-3 py-2 flex items-center gap-2.5">
                  <span
                    className="text-[20px] font-black font-mono leading-none"
                    style={{ color: planVisualMeta.accent }}
                  >
                    {planVisualMeta.quotaValue}
                  </span>
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold text-white block leading-tight truncate">
                      {planVisualMeta.quotaLabel}
                    </span>
                    <span className="text-[9.5px] text-white/65 font-mono block truncate">
                      {planVisualMeta.quotaSub}
                    </span>
                  </div>
                </div>

                <ul className="space-y-1.5 pt-0.5">
                  {planVisualMeta.features.map((feat) => (
                    <li
                      key={feat}
                      className="flex items-center gap-1.5 text-[10.5px] text-white/85"
                    >
                      <Check
                        size={11}
                        className="shrink-0"
                        style={{ color: planVisualMeta.accent }}
                      />
                      <span className="truncate">{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-white/70">
                <span>Pix &amp; Cartão</span>
                <span className="text-emerald-400 font-bold">Ativação Imediata</span>
              </div>
            </div>

            {variant.url && (
              <div className="absolute top-12 right-3 z-20 px-2.5 py-1 rounded-full bg-[#0B0C10]/85 border border-white/15 text-[10.5px] font-bold text-white tabular-nums inline-flex items-center gap-1.5 pointer-events-none whitespace-nowrap">
                <Move size={10.5} className="text-[var(--gm-primary,#FE540B)]" />
                <span>
                  X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
                </span>
              </div>
            )}
          </div>
        ) : isPlan ? (
          <div
            ref={previewRef}
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerUp}
            onPointerCancel={handlePreviewPointerUp}
            onWheel={handlePreviewWheel}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`gm-plan-mini-card relative overflow-hidden rounded-[20px] border border-white/14 select-none touch-none flex flex-col justify-between transition-all ${
              device === "mobile"
                ? "w-full max-w-[340px] min-h-[214px] p-5"
                : "w-full min-h-[214px] p-5 sm:p-6"
            } ${
              variant.url
                ? dragging
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            }`}
            style={{
              backgroundColor: planVisualMeta.defaultBg,
            }}
          >
            {variant.url && (
              <img
                src={variant.url}
                alt={meta.title}
                draggable={false}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
                style={{
                  objectPosition: `${variant.posX}% ${variant.posY}%`,
                  transform: `scale(${variant.zoom})`,
                  transformOrigin: `${variant.posX}% ${variant.posY}%`,
                }}
              />
            )}

            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: variant.url
                  ? "linear-gradient(180deg, rgba(8,10,16,0.42) 0%, rgba(8,10,16,0.68) 54%, rgba(8,10,16,0.92) 100%)"
                  : "linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(8,10,16,0.45) 100%)",
              }}
            />

            <div className="relative z-10 flex items-start justify-between gap-3 pointer-events-none">
              <span className="text-[20px] font-extrabold text-white tracking-[-0.025em] leading-none">
                {planVisualMeta.shortName}
              </span>
              <span
                className="px-2.5 py-1 rounded-full text-[10px] font-extrabold tracking-[0.06em] uppercase border shrink-0"
                style={{
                  backgroundColor: planVisualMeta.badgeBg,
                  borderColor: planVisualMeta.badgeBorder,
                  color: planVisualMeta.badgeText,
                }}
              >
                {planVisualMeta.badge}
              </span>
            </div>

            <div className="relative z-10 space-y-2.5 pt-8 pointer-events-none">
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span
                  className="text-[24px] font-black tracking-[-0.03em] leading-none"
                  style={{ color: planVisualMeta.accent }}
                >
                  {meta.sampleValue}
                </span>
                <span className="text-[11.5px] font-semibold text-white/75">
                  /mês
                </span>
              </div>
              <p className="text-[12px] font-medium text-white/85 leading-snug line-clamp-1">
                {meta.sampleSub}
              </p>
              <div
                className="w-full h-9 rounded-[11px] flex items-center justify-center text-[12.5px] font-extrabold tracking-[-0.01em]"
                style={{
                  backgroundColor: planVisualMeta.btnBg,
                  color: planVisualMeta.btnText,
                }}
              >
                {planVisualMeta.cta}
              </div>
            </div>

            {variant.url && (
              <div className="absolute top-12 right-4 z-10 px-2.5 py-1 rounded-full bg-[#0B0C10]/82 border border-white/15 text-[11px] font-bold text-white tabular-nums inline-flex items-center gap-1.5 pointer-events-none whitespace-nowrap">
                <Move size={11} className="text-[var(--gm-primary,#FE540B)]" />
                <span>
                  X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
                </span>
              </div>
            )}
          </div>
        ) : isDownloader ? (
          <div
            ref={previewRef}
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerUp}
            onPointerCancel={handlePreviewPointerUp}
            onWheel={handlePreviewWheel}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`relative overflow-hidden rounded-[22px] border border-white/14 select-none touch-none flex items-center justify-between gap-3 transition-all ${
              device === "mobile"
                ? "w-full max-w-[360px] min-h-[104px] px-4 py-5"
                : "w-full min-h-[118px] px-6 py-6"
            } ${
              variant.url
                ? dragging
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            }`}
            style={{
              background:
                "linear-gradient(125deg, #FF5E14 0%, var(--gm-primary, #FE540B) 46%, #A92800 100%)",
            }}
          >
            {variant.url ? (
              <>
                <img
                  src={variant.url}
                  alt={meta.title}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
                  style={{
                    objectPosition: `${variant.posX}% ${variant.posY}%`,
                    transform: `scale(${variant.zoom})`,
                    transformOrigin: `${variant.posX}% ${variant.posY}%`,
                  }}
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      "linear-gradient(96deg, rgba(8,10,16,0.78) 0%, rgba(8,10,16,0.48) 54%, rgba(8,10,16,0.34) 100%)",
                  }}
                />
              </>
            ) : (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    "radial-gradient(62% 130% at 88% 10%, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0) 68%)",
                }}
              />
            )}

            <div className="relative z-10 flex items-center gap-3.5 min-w-0 pointer-events-none">
              <div className="w-12 h-12 rounded-[15px] bg-white text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0 shadow-lg overflow-hidden">
                {iconConfig.url ? (
                  <img
                    src={iconConfig.url}
                    alt={meta.title}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full rounded-[inherit] ${
                      iconConfig.fit === "cover" ? "object-cover" : "object-contain p-1.5"
                    }`}
                  />
                ) : (
                  <HardDriveDownload size={21} strokeWidth={2.2} />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[16px] sm:text-[18px] font-extrabold text-white tracking-[-0.025em] truncate leading-tight">
                    Motor de Download
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-black/55 border border-white/25 text-[10px] font-extrabold text-white whitespace-nowrap shrink-0">
                    4K · MP3
                  </span>
                </div>
                <span className="text-[12px] font-semibold text-white/90 block mt-1 truncate">
                  Vídeo · Áudio · Imagem · {device === "desktop" ? "1600 × 240 px" : "900 × 260 px"}
                </span>
              </div>
            </div>

            <div className="relative z-10 flex items-center gap-2 shrink-0 pointer-events-none">
              <span className="w-10 h-10 rounded-full bg-white/18 border border-white/35 text-white flex items-center justify-center backdrop-blur-md">
                <ChevronDown size={17} strokeWidth={2.5} />
              </span>
            </div>

            {variant.url && (
              <div className="absolute bottom-2 right-3 z-20 px-2.5 py-0.5 rounded-full bg-[#0B0C10]/82 border border-white/15 text-[10.5px] font-bold text-white tabular-nums inline-flex items-center gap-1.5 pointer-events-none whitespace-nowrap">
                <Move size={10.5} className="text-[var(--gm-primary,#FE540B)]" />
                <span>
                  X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
                </span>
              </div>
            )}
          </div>
        ) : isCheckout ? (
          <div
            ref={previewRef}
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerUp}
            onPointerCancel={handlePreviewPointerUp}
            onWheel={handlePreviewWheel}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`relative overflow-hidden rounded-[22px] border border-white/14 select-none touch-none flex flex-col justify-between transition-all bg-[#0B0D12] ${
              device === "mobile"
                ? "w-full max-w-[360px] min-h-[178px] p-4"
                : "w-full min-h-[214px] p-6"
            } ${
              variant.url
                ? dragging
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            }`}
          >
            <img
              src={variant.url || defaultCheckoutBanner}
              alt={meta.title}
              draggable={false}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
              style={
                variant.url
                  ? {
                      objectPosition: `${variant.posX}% ${variant.posY}%`,
                      transform: `scale(${variant.zoom})`,
                      transformOrigin: `${variant.posX}% ${variant.posY}%`,
                    }
                  : { objectPosition: "50% 50%" }
              }
            />
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "linear-gradient(100deg, rgba(8,10,14,0.88) 0%, rgba(8,10,14,0.56) 52%, rgba(8,10,14,0.72) 100%)",
              }}
            />
            <div
              className="absolute inset-x-0 bottom-0 h-20 pointer-events-none"
              style={{
                background:
                  "linear-gradient(180deg, rgba(9,11,14,0) 0%, rgba(9,11,14,0.92) 100%)",
              }}
            />

            <div className="relative z-10 flex items-center justify-between gap-2 pointer-events-none">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[11px] bg-white/[0.08] border border-white/15 backdrop-blur-md">
                <span className="w-2 h-2 rounded-full bg-[#FFE600]" />
                <span className="text-[11px] font-extrabold text-white tracking-tight">
                  Mercado Pago · Checkout Oficial
                </span>
              </div>
              <span className="text-[10.5px] font-semibold text-white/75">
                {variant.url ? "Banner personalizado ativo" : "Arte padrão premium"}
              </span>
            </div>

            <div className="relative z-10 flex items-end justify-between gap-3 pt-6 pointer-events-none">
              <div className="min-w-0">
                <span className="text-[20px] sm:text-[23px] font-black text-white tracking-tight block leading-tight truncate">
                  Plano Criador
                </span>
                <span className="text-[11.5px] text-white/80 font-medium block mt-0.5 truncate tabular-nums">
                  {meta.sampleSub} · {device === "desktop" ? "1600 × 480 px" : "960 × 420 px"}
                </span>
              </div>
              {variant.url && (
                <div className="px-2.5 py-1 rounded-full bg-[#0B0C10]/85 border border-white/15 text-[10.5px] font-bold text-white tabular-nums inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                  <Move size={10.5} className="text-[var(--gm-primary,#FE540B)]" />
                  <span>
                    X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div
            ref={previewRef}
            onPointerDown={handlePreviewPointerDown}
            onPointerMove={handlePreviewPointerMove}
            onPointerUp={handlePreviewPointerUp}
            onPointerCancel={handlePreviewPointerUp}
            onWheel={handlePreviewWheel}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className={`relative overflow-hidden rounded-[18px] border border-white/12 select-none touch-none flex flex-col justify-center transition-all ${
              device === "mobile"
                ? "w-full max-w-[340px] min-h-[168px] p-5"
                : "w-full min-h-[158px] p-6"
            } ${
              variant.url
                ? dragging
                  ? "cursor-grabbing"
                  : "cursor-grab"
                : "cursor-default"
            }`}
            style={{
              backgroundColor: "var(--gm-primary, #FE540B)",
            }}
          >
            {variant.url && (
              <>
                <img
                  src={variant.url}
                  alt={meta.title}
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover absolute inset-0 pointer-events-none select-none"
                  style={{
                    objectPosition: `${variant.posX}% ${variant.posY}%`,
                    transform: `scale(${variant.zoom})`,
                    transformOrigin: `${variant.posX}% ${variant.posY}%`,
                  }}
                />
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      "linear-gradient(95deg, rgba(10,12,18,0.74) 0%, rgba(10,12,18,0.48) 52%, rgba(10,12,18,0.34) 100%)",
                  }}
                />
              </>
            )}

            <div className="relative z-10 flex items-center gap-3.5 sm:gap-4 pointer-events-none">
              <div
                className={`w-12 h-12 sm:w-14 sm:h-14 ${
                  meta.id === "hero_dashboard" ? "rounded-full" : "rounded-[15px]"
                } bg-white text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0 shadow-md overflow-hidden`}
              >
                {iconConfig.url ? (
                  <img
                    src={iconConfig.url}
                    alt={meta.title}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full rounded-[inherit] ${
                      iconConfig.fit === "cover" ? "object-cover" : "object-contain p-1.5"
                    }`}
                  />
                ) : (
                  <DefaultSlotIcon size={22} strokeWidth={2.1} />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <span className="text-[11px] font-bold text-white/85 block">
                  {device === "desktop" ? "Versão Desktop" : "Versão Smartphone"}
                </span>
                <span className="text-[20px] font-extrabold text-white tracking-[-0.025em] leading-tight block mt-0.5 truncate">
                  {meta.title.replace(/^Banner (do |de )?/i, "")}
                </span>
                <span className="text-[12px] font-medium text-white/85 block mt-1 max-w-[92%] truncate">
                  {meta.subtitle}
                </span>
              </div>
            </div>

            {variant.url && (
              <div className="absolute bottom-2.5 right-3 z-10 px-2.5 py-1 rounded-full bg-[#0B0C10]/82 border border-white/15 text-[11px] font-bold text-white tabular-nums inline-flex items-center gap-1.5 pointer-events-none whitespace-nowrap">
                <Move size={11} className="text-[var(--gm-primary,#FE540B)]" />
                <span>
                  X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Status + Proporção */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11.5px] sm:text-[12px]">
        <span className="gm-banner-card-meta min-w-0 truncate">
          Atual:{" "}
          <strong className="gm-banner-card-title font-semibold">
            {variant.url
              ? `${
                  isVideoVariant
                    ? "Vídeo em loop"
                    : isGifVariant
                      ? "GIF animado"
                      : "Imagem personalizada"
                } (${device === "desktop" ? "Desktop" : "Smartphone"})`
              : isLogin
                ? "Logo animado padrão do aplicativo"
                : "Cor padrão do tema"}
          </strong>
        </span>
        <span className="gm-banner-card-meta shrink-0">
          Proporção ideal:{" "}
          <strong className="gm-banner-card-title font-semibold">
            {meta.aspectLabel}
          </strong>
        </span>
      </div>

      {/* Botões Enviar mídia + Usar padrão */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <input
          ref={fileInputRef}
          type="file"
          accept={
            isLogin
              ? "image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              : "image/jpeg,image/png,image/webp,image/gif"
          }
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="gm-banner-upload-btn h-11 px-4 rounded-[14px] text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-60 active:scale-[0.985]"
        >
          {uploading ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Upload size={15} />
          )}
          <span>
            {uploading
              ? "Enviando..."
              : isLogin
                ? "Enviar imagem, GIF ou vídeo"
                : "Enviar imagem"}
          </span>
        </button>

        <button
          type="button"
          onClick={handleResetDefault}
          disabled={
            !variant.url &&
            variant.zoom === 1 &&
            variant.posX === 50 &&
            variant.posY === 50
          }
          className="gm-banner-secondary-btn h-11 px-4 rounded-[14px] text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-45 active:scale-[0.985]"
        >
          <RotateCcw size={14} />
          <span>Usar padrão</span>
        </button>
      </div>

      {/* Link Direto HTTPS */}
      <div className="space-y-1.5">
        <label className="gm-banner-card-meta text-[12px] font-medium block">
          {isLogin ? "Ou colar link direto da imagem, GIF ou vídeo (HTTPS)" : "Ou colar link direto (HTTPS)"}
        </label>
        <input
          type="url"
          value={urlInput}
          onChange={(e) => handleUrlCommit(e.target.value)}
          placeholder={isLogin ? "https://exemplo.com/vitrine.mp4 ou .gif / .webp" : "https://exemplo.com/imagem.webp"}
          className="gm-banner-url-input w-full h-10 px-3.5 rounded-[12px] text-[13px] outline-none transition-colors"
        />
      </div>

      {/* Enquadramento da imagem */}
      <div className="space-y-2.5 pt-1">
        <span className="gm-banner-card-meta text-[12px] font-medium block">
          Enquadramento da imagem
        </span>

        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5">
          {FRAMING_PRESETS.map((preset) => {
            const active = variant.preset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={!variant.url}
                onClick={() => handlePresetClick(preset)}
                className={`gm-banner-preset-btn h-8 px-2.5 sm:px-3 rounded-[10px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 ${
                  active ? "is-active" : ""
                }`}
              >
                {preset.id === "free" && <Move size={12} />}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>

        {/* Zoom */}
        <div className="gm-banner-zoom-bar flex items-center gap-2 sm:gap-2.5 px-2 sm:px-2.5 py-2 rounded-[12px] border">
          <button
            type="button"
            disabled={!variant.url || variant.zoom <= 1}
            onClick={() => handleZoomChange(variant.zoom - 0.1)}
            aria-label="Diminuir zoom"
            className="gm-banner-zoom-step w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
          >
            <Minus size={13} />
          </button>

          <input
            type="range"
            min={100}
            max={250}
            step={5}
            disabled={!variant.url}
            value={zoomPercent}
            onChange={(e) => handleZoomChange(Number(e.target.value) / 100)}
            aria-label="Zoom da imagem"
            className="flex-1 min-w-0 accent-[var(--gm-primary,#FE540B)] cursor-pointer disabled:opacity-40"
          />

          <button
            type="button"
            disabled={!variant.url || variant.zoom >= 2.5}
            onClick={() => handleZoomChange(variant.zoom + 0.1)}
            aria-label="Aumentar zoom"
            className="gm-banner-zoom-step w-7 h-7 rounded-[8px] flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40"
          >
            <Plus size={13} />
          </button>

          <span className="gm-banner-card-title text-[12px] font-bold tabular-nums min-w-[38px] text-right shrink-0">
            {zoomPercent}%
          </span>

          <button
            type="button"
            disabled={!variant.url || variant.zoom === 1}
            onClick={() => handleZoomChange(1)}
            className="gm-banner-zoom-step h-7 px-2 rounded-[8px] text-[11px] font-bold shrink-0 cursor-pointer disabled:opacity-40"
          >
            1x
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] sm:text-[11.5px] gm-banner-card-meta">
          <span>Arraste para posicionar · Scroll ou pinça para zoom</span>
          <span className="tabular-nums font-semibold shrink-0">
            X {variant.posX.toFixed(1)}% · Y {variant.posY.toFixed(1)}%
          </span>
        </div>
      </div>

      {/* Ícone Personalizado do Banner (Todos os Banners do Topo + Motor de Download) */}
      {supportsCustomIcon && (
        <div className="gm-banner-icon-section pt-3.5 mt-1 border-t border-white/[0.08] space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-12 h-12 ${
                  meta.id === "hero_dashboard" ? "rounded-full" : "rounded-[14px]"
                } bg-white text-[var(--gm-primary,#FE540B)] border border-black/10 flex items-center justify-center shrink-0 overflow-hidden shadow-sm`}
              >
                {iconConfig.url ? (
                  <img
                    src={iconConfig.url}
                    alt={`Ícone ${meta.title}`}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full rounded-[inherit] ${
                      iconConfig.fit === "cover" ? "object-cover" : "object-contain p-1.5"
                    }`}
                  />
                ) : (
                  <DefaultSlotIcon size={21} strokeWidth={2.1} />
                )}
              </div>

              <div className="min-w-0">
                <span className="gm-banner-card-title text-[13px] font-bold block leading-tight truncate">
                  Ícone do Banner
                </span>
                <span className="gm-banner-card-meta text-[11.5px] block mt-0.5 truncate">
                  {iconConfig.url
                    ? "Ícone personalizado ativo · 512 × 512 px"
                    : "512 × 512 px · PNG, SVG ou WEBP transparente"}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <input
                ref={iconInputRef}
                type="file"
                accept="image/png,image/webp,image/svg+xml,image/jpeg,image/gif"
                onChange={handleIconFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => iconInputRef.current?.click()}
                disabled={uploadingIcon}
                className="gm-banner-upload-btn h-8.5 px-3 rounded-[10px] text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all disabled:opacity-60"
              >
                {uploadingIcon ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Upload size={13} />
                )}
                <span>{uploadingIcon ? "Enviando..." : "Enviar ícone"}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowIconPicker((v) => !v)}
                className={`gm-banner-preset-btn h-8.5 px-3 rounded-[10px] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  showIconPicker ? "is-active" : ""
                }`}
              >
                <Sparkles size={12.5} />
                <span>Galeria ({iconGallery.length})</span>
              </button>

              {iconConfig.url && (
                <button
                  type="button"
                  onClick={() => patchIcon({ ...DEFAULT_ICON_CONFIG })}
                  className="gm-banner-secondary-btn h-8.5 px-2.5 rounded-[10px] text-[11.5px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-all"
                  title="Voltar para o ícone padrão"
                >
                  <RotateCcw size={12} />
                  <span>Padrão</span>
                </button>
              )}
            </div>
          </div>

          {/* Ajuste de Enquadramento do Ícone (Ajustar transparente vs Preencher quadrado) */}
          {iconConfig.url && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="gm-banner-card-meta text-[11.5px] font-medium">
                Ajuste do ícone na caixa
              </span>
              <div className="inline-flex items-center gap-1">
                {(
                  [
                    { id: "contain", label: "Ajustar (PNG/SVG)" },
                    { id: "cover", label: "Preencher tudo" },
                  ] as Array<{ id: BannerIconFit; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => patchIcon({ fit: opt.id })}
                    className={`gm-banner-preset-btn h-7 px-2.5 rounded-[8px] text-[11px] font-semibold cursor-pointer transition-all ${
                      iconConfig.fit === opt.id ? "is-active" : ""
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Seletor Inline da Galeria de Ícones */}
          {showIconPicker && (
            <div className="gm-banner-zoom-bar rounded-[14px] border p-3 space-y-2.5 animate-fadeIn">
              <div className="flex items-center justify-between gap-2">
                <span className="gm-banner-card-meta text-[11.5px] font-semibold">
                  Toque em um ícone da galeria para aplicar neste banner
                </span>
                <button
                  type="button"
                  onClick={() => setShowIconPicker(false)}
                  className="gm-banner-card-meta hover:opacity-100 opacity-75 cursor-pointer"
                  aria-label="Fechar galeria"
                >
                  <X size={14} />
                </button>
              </div>

              {iconGallery.length === 0 ? (
                <div className="py-4 text-center space-y-2">
                  <p className="gm-banner-card-meta text-[12px]">
                    Sua galeria de ícones ainda está vazia. Envie um ou vários ícones acima ou clique em &ldquo;Enviar ícone&rdquo;.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-5 sm:grid-cols-7 md:grid-cols-8 gap-2">
                  {iconGallery.map((item) => {
                    const isSelected = iconConfig.url === item.url;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => patchIcon({ url: item.url })}
                        title={item.name || "Selecionar ícone"}
                        className={`relative aspect-square rounded-[12px] bg-white border-2 p-1.5 flex items-center justify-center overflow-hidden transition-all cursor-pointer active:scale-95 ${
                          isSelected
                            ? "border-[var(--gm-primary,#FE540B)] ring-2 ring-[var(--gm-primary,#FE540B)]/35 scale-[1.03]"
                            : "border-black/10 hover:border-[var(--gm-primary,#FE540B)]/60"
                        }`}
                      >
                        <img
                          src={item.url}
                          alt={item.name || "Ícone"}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                        {isSelected && (
                          <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[var(--gm-primary,#FE540B)] text-white flex items-center justify-center shadow">
                            <Check size={10} strokeWidth={3} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
};

interface AdminBannersPageProps {
  embedded?: boolean;
}

export default function AdminBannersPage({
  embedded = false,
}: AdminBannersPageProps = {}) {
  const { isAdmin } = useAuth();
  const { banners, saveSlots } = useGlobalBanners();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTabParam = embedded ? null : searchParams.get("tab");
  const initialTab: BannerGroup =
    rawTabParam === "carousel"
      ? "carousel"
      : rawTabParam === "plans"
        ? "plans"
        : rawTabParam === "login"
          ? "login"
          : rawTabParam === "downloader"
            ? "downloader"
            : rawTabParam === "checkout"
              ? "checkout"
              : "top";
  const focusSlotParam = embedded
    ? null
    : ((searchParams.get("slot") || null) as BannerSlotId | null);

  const [activeTab, setActiveTab] = useState<BannerGroup>(initialTab);
  const [draftSlots, setDraftSlots] = useState<
    Partial<Record<BannerSlotId, BannerSlotConfig>>
  >(() => JSON.parse(JSON.stringify(banners.slots || {})));
  const [draftIconGallery, setDraftIconGallery] = useState<BannerGalleryIcon[]>(
    () => JSON.parse(JSON.stringify(banners.iconGallery || []))
  );
  const [uploadingGalleryIcons, setUploadingGalleryIcons] = useState(false);
  const galleryFileInputRef = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [feedback, setFeedback] = useState<{
    text: string;
    isError?: boolean;
  } | null>(null);

  useEffect(() => {
    if (embedded) return;
    const tabParam = searchParams.get("tab");
    if (
      tabParam === "carousel" ||
      tabParam === "top" ||
      tabParam === "plans" ||
      tabParam === "login" ||
      tabParam === "downloader" ||
      tabParam === "checkout"
    ) {
      setActiveTab(tabParam);
    }
  }, [searchParams, embedded]);

  // Atualiza rascunho inicial quando banners carregam do banco (se usuário não alterou nada ainda)
  useEffect(() => {
    if (!hasChanges) {
      setDraftSlots(JSON.parse(JSON.stringify(banners.slots || {})));
      setDraftIconGallery(JSON.parse(JSON.stringify(banners.iconGallery || [])));
    }
  }, [banners.slots, banners.iconGallery, hasChanges]);

  const visibleSlots = useMemo(() => {
    if (activeTab === "carousel") return CAROUSEL_BANNER_SLOTS;
    if (activeTab === "plans") return PLAN_BANNER_SLOTS;
    if (activeTab === "login") return LOGIN_BANNER_SLOTS;
    if (activeTab === "downloader") return DOWNLOADER_BANNER_SLOTS;
    if (activeTab === "checkout") return CHECKOUT_BANNER_SLOTS;
    return TOP_BANNER_SLOTS;
  }, [activeTab]);

  // Mantém o topo 100% visível para os 2 primeiros cards e só rola quando o card clicado está mais abaixo
  useEffect(() => {
    if (embedded) return;
    const scrollContainer =
      document.querySelector<HTMLElement>("main.gm-main") ||
      document.querySelector<HTMLElement>("main");

    if (!focusSlotParam) {
      if (scrollContainer) scrollContainer.scrollTo({ top: 0, behavior: "auto" });
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    const idx = visibleSlots.findIndex((s) => s.id === focusSlotParam);
    if (idx <= 1) {
      if (scrollContainer) scrollContainer.scrollTo({ top: 0, behavior: "auto" });
      window.scrollTo({ top: 0, behavior: "auto" });
      return;
    }

    const targetId = `gm-banner-editor-card-${focusSlotParam}`;
    const timer = window.setTimeout(() => {
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusSlotParam, activeTab, visibleSlots, embedded]);

  const showNotice = (text: string, isError = false) => {
    setFeedback({ text, isError });
    window.setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  };

  const handleSlotChange = (
    slotId: BannerSlotId,
    nextConfig: BannerSlotConfig
  ) => {
    setDraftSlots((prev) => ({
      ...prev,
      [slotId]: normalizeSlotConfig(nextConfig),
    }));
    setHasChanges(true);
  };

  const handleAddGalleryIcons = (newIcons: BannerGalleryIcon[]) => {
    if (!newIcons.length) return;
    setDraftIconGallery((prev) => {
      const existingUrls = new Set(prev.map((i) => i.url));
      const uniqueNew = newIcons.filter((i) => i.url && !existingUrls.has(i.url));
      return [...uniqueNew, ...prev];
    });
    setHasChanges(true);
  };

  const handleRemoveGalleryIcon = (iconId: string) => {
    setDraftIconGallery((prev) => prev.filter((item) => item.id !== iconId));
    setHasChanges(true);
  };

  const handleBatchGalleryUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;

    setUploadingGalleryIcons(true);
    try {
      const uploaded: BannerGalleryIcon[] = [];
      let failedCount = 0;

      for (const file of files) {
        try {
          const url = await uploadGlobalBannerIcon(file, "gallery");
          uploaded.push({
            id: `icon_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            url,
            name: file.name.replace(/\.[^/.]+$/, "").slice(0, 40) || "Ícone",
            createdAt: new Date().toISOString(),
          });
        } catch {
          failedCount += 1;
        }
      }

      if (uploaded.length > 0) {
        handleAddGalleryIcons(uploaded);
        showNotice(
          `${uploaded.length} ${
            uploaded.length === 1 ? "ícone enviado" : "ícones enviados"
          } para a galeria${
            failedCount > 0 ? ` (${failedCount} ignorado${failedCount > 1 ? "s" : ""})` : ""
          }. Clique em "Salvar no banco de dados" para publicar.`
        );
      } else {
        showNotice(
          "Não foi possível enviar os ícones. Use PNG, SVG, WEBP, JPG ou GIF (até 4 MB).",
          true
        );
      }
    } finally {
      setUploadingGalleryIcons(false);
    }
  };

  const handleTabSwitch = (nextTab: BannerGroup) => {
    setActiveTab(nextTab);
    if (!embedded) {
      setSearchParams({ tab: nextTab }, { replace: true });
    }
  };

  const handleGoBack = () => {
    const fromPath = (location.state as { from?: string } | null)?.from;
    if (fromPath && fromPath !== "/admin/banners") {
      navigate(fromPath);
    } else if (window.history.length > 2) {
      navigate(-1);
    } else {
      navigate("/");
    }
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      await saveSlots(draftSlots, draftIconGallery);
      setHasChanges(false);
      showNotice(
        "Banners e galeria de ícones salvos no banco de dados e publicados automaticamente para todos os usuários!"
      );
    } catch (err: any) {
      showNotice(
        err?.message || "Não foi possível salvar os banners no banco de dados.",
        true
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return embedded ? null : <Navigate to="/" replace />;
  }

  return (
    <div
      className={`w-full space-y-6 ${
        embedded ? "pb-4" : "pt-2 sm:pt-3 pb-28 sm:pb-32"
      }`}
    >
      {/* Cabeçalho superior alinhado com Voltar à esquerda e Conta ADM + Salvar à direita */}
      <div className="gm-banner-specs-bar rounded-[18px] sm:rounded-[20px] border px-3.5 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {embedded ? (
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-[11px] bg-[var(--gm-primary,#FE540B)]/14 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
              <ImageIcon size={17} />
            </span>
            <div className="min-w-0">
              <span className="gm-banner-card-title text-[14.5px] font-bold block leading-tight truncate">
                Banner&apos;s App
              </span>
              <span className="gm-banner-card-meta text-[11.5px] block truncate">
                Editor global de todos os banners do aplicativo
              </span>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleGoBack}
            disabled={saving}
            className="gm-banner-secondary-btn h-10 px-4 rounded-full text-[13px] font-semibold inline-flex items-center justify-center sm:justify-start gap-2 w-full sm:w-auto cursor-pointer transition-all"
          >
            <ArrowLeft size={15} />
            <span>Voltar</span>
          </button>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 w-full sm:w-auto">
          <span className="gm-banner-card-meta text-[12.5px] font-medium hidden sm:inline">
            Conta ADM · Visível para todos os usuários
          </span>

          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving}
            className="gm-banner-upload-btn h-10 px-5 rounded-full text-[13px] font-bold inline-flex items-center justify-center gap-2 w-full sm:w-auto cursor-pointer transition-all disabled:opacity-60"
          >
            {saving ? (
              <Loader2 size={15} className="animate-spin" />
            ) : hasChanges ? (
              <Save size={15} />
            ) : (
              <Check size={15} />
            )}
            <span>
              {saving
                ? "Salvando..."
                : hasChanges
                  ? "Salvar no banco de dados"
                  : "Salvar alterações"}
            </span>
          </button>
        </div>
      </div>

      {/* Título & Subtítulo */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="gm-banner-card-title text-[clamp(1.65rem,2.6vw,2.2rem)] font-extrabold tracking-[-0.03em] leading-tight">
            {activeTab === "carousel"
              ? "Imagens dos Cards Iniciais"
              : activeTab === "plans"
                ? "Imagens de Fundo dos Planos"
                : activeTab === "login"
                  ? "Vitrine da Tela de Login"
                  : activeTab === "downloader"
                    ? "Banner do Motor de Download"
                    : activeTab === "checkout"
                      ? "Banner do Checkout Mercado Pago"
                      : "Banners de Fundo do Topo"}
          </h1>
          {activeTab === "login" && (
            <button
              type="button"
              onClick={() => navigate("/login?preview=1")}
              className="gm-banner-secondary-btn h-9 px-4 rounded-full text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0"
            >
              <ExternalLink size={13.5} />
              <span>Visualizar Tela de Login</span>
            </button>
          )}
        </div>
        <p className="gm-banner-card-meta text-[14px] leading-relaxed max-w-3xl">
          {activeTab === "carousel"
            ? "Personalize a imagem visual (Desktop e Smartphone) de cada um dos 4 containers animados da página inicial. Ao salvar, a atualização vai direto para o banco de dados e aparece automaticamente para todas as contas."
            : activeTab === "plans"
              ? "Personalize separadamente as imagens das Miniaturas dos Planos (carrossel animado na página inicial) e dos Cards de Planos em Tamanho Real (página Planos). Ao salvar, a atualização vai direto para o banco de dados para todas as contas."
              : activeTab === "login"
                ? "Substitua a área do logo animado na tela de login por uma imagem banner, GIF animado ou vídeo em loop, com enquadramento independente para Desktop e Smartphone. Ao salvar, a vitrine é publicada globalmente para todos os acessos."
                : activeTab === "downloader"
                  ? "Personalize o banner de fundo (Desktop e Smartphone) da barra premium do Motor de Download na página inicial. Quando não houver imagem personalizada, o visual gradiente padrão é exibido automaticamente."
                  : activeTab === "checkout"
                    ? "Substitua o banner superior exibido na página de checkout e pagamento do Mercado Pago para Desktop e Smartphone. Ao salvar, a arte fica visível automaticamente para todos os usuários do aplicativo."
                    : "Personalize a imagem de plano de fundo (Desktop e Smartphone) dos banners do topo de cada página do aplicativo. Ao salvar, a atualização vai direto para o banco de dados e aparece automaticamente para todas as contas."}
        </p>
      </div>

      {/* Aviso de feedback */}
      {feedback && (
        <div
          className={`rounded-[16px] border px-4 py-3 text-[13px] font-semibold flex items-center justify-between gap-3 ${
            feedback.isError
              ? "bg-rose-500/12 border-rose-500/35 text-rose-400"
              : "bg-[var(--gm-primary,#FE540B)]/12 border-[var(--gm-primary,#FE540B)]/35 text-[var(--gm-primary,#FE540B)]"
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Alternador entre Banners do Topo, Cards Animados, Planos, Checkout, Motor de Download e Tela de Login */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="gm-banner-device-switch grid grid-cols-1 sm:inline-flex sm:flex-wrap items-center p-1 rounded-[16px] sm:rounded-full border gap-1 w-full sm:w-auto"
          role="tablist"
          aria-label="Categoria de banners"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "top"}
            onClick={() => handleTabSwitch("top")}
            className={`gm-banner-device-btn h-9.5 sm:h-9 px-4 rounded-[12px] sm:rounded-full text-[13px] font-bold inline-flex items-center justify-center w-full sm:w-auto transition-all cursor-pointer ${
              activeTab === "top" ? "is-active" : ""
            }`}
          >
            Banners do Topo ({TOP_BANNER_SLOTS.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "carousel"}
            onClick={() => handleTabSwitch("carousel")}
            className={`gm-banner-device-btn h-9.5 sm:h-9 px-4 rounded-[12px] sm:rounded-full text-[13px] font-bold inline-flex items-center justify-center w-full sm:w-auto transition-all cursor-pointer ${
              activeTab === "carousel" ? "is-active" : ""
            }`}
          >
            Cards Animados do Início ({CAROUSEL_BANNER_SLOTS.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "plans"}
            onClick={() => handleTabSwitch("plans")}
            className={`gm-banner-device-btn h-9.5 sm:h-9 px-4 rounded-[12px] sm:rounded-full text-[13px] font-bold inline-flex items-center justify-center w-full sm:w-auto transition-all cursor-pointer ${
              activeTab === "plans" ? "is-active" : ""
            }`}
          >
            Cards de Planos ({PLAN_BANNER_SLOTS.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "checkout"}
            onClick={() => handleTabSwitch("checkout")}
            className={`gm-banner-device-btn h-9.5 sm:h-9 px-4 rounded-[12px] sm:rounded-full text-[13px] font-bold inline-flex items-center justify-center w-full sm:w-auto transition-all cursor-pointer ${
              activeTab === "checkout" ? "is-active" : ""
            }`}
          >
            Checkout Mercado Pago ({CHECKOUT_BANNER_SLOTS.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "downloader"}
            onClick={() => handleTabSwitch("downloader")}
            className={`gm-banner-device-btn h-9.5 sm:h-9 px-4 rounded-[12px] sm:rounded-full text-[13px] font-bold inline-flex items-center justify-center w-full sm:w-auto transition-all cursor-pointer ${
              activeTab === "downloader" ? "is-active" : ""
            }`}
          >
            Motor de Download ({DOWNLOADER_BANNER_SLOTS.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "login"}
            onClick={() => handleTabSwitch("login")}
            className={`gm-banner-device-btn h-9.5 sm:h-9 px-4 rounded-[12px] sm:rounded-full text-[13px] font-bold inline-flex items-center justify-center w-full sm:w-auto transition-all cursor-pointer ${
              activeTab === "login" ? "is-active" : ""
            }`}
          >
            Tela de Login ({LOGIN_BANNER_SLOTS.length})
          </button>
        </div>
      </div>

      {/* Faixa de Especificações (3 colunas) */}
      <div className="gm-banner-specs-bar rounded-[18px] border px-4 sm:px-5 py-3.5 sm:py-4 grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div>
          <span className="gm-banner-card-meta text-[11px] font-bold tracking-[0.04em] uppercase block">
            Tamanho recomendado
          </span>
          <span className="gm-banner-card-title text-[13.5px] sm:text-[14px] font-bold mt-0.5 block">
            {activeTab === "carousel"
              ? "800 × 600 px (4:3) · Mobile 800 × 480 px"
              : activeTab === "plans"
                ? "Miniaturas 900 × 600 px · Tamanho Real 760 × 1200 px"
                : activeTab === "login"
                  ? "Desktop 1440 × 1080 px (4:3) · Mobile 1080 × 540 px (2:1)"
                  : activeTab === "downloader"
                    ? "Desktop 1600 × 240 px · Mobile 900 × 260 px"
                    : activeTab === "checkout"
                      ? "Desktop 1600 × 480 px · Mobile 960 × 420 px"
                      : "Desktop 1600 × 440 px · Mobile 900 × 520 px"}
          </span>
        </div>
        <div>
          <span className="gm-banner-card-meta text-[11px] font-bold tracking-[0.04em] uppercase block">
            Peso máximo por arquivo
          </span>
          <span className="gm-banner-card-title text-[13.5px] sm:text-[14px] font-bold mt-0.5 block">
            {activeTab === "login"
              ? "Imagem/GIF até 8 MB · Vídeo Loop até 25 MB"
              : "Até 8 MB (otimização automática)"}
          </span>
        </div>
        <div>
          <span className="gm-banner-card-meta text-[11px] font-bold tracking-[0.04em] uppercase block">
            Formatos aceitos
          </span>
          <span className="gm-banner-card-title text-[13.5px] sm:text-[14px] font-bold mt-0.5 block">
            {activeTab === "login"
              ? "JPG, PNG, WEBP, GIF animado, MP4, WEBM ou MOV"
              : "JPG, PNG, WEBP ou GIF"}
          </span>
        </div>
      </div>

      {/* Galeria Compartilhada de Ícones (disponível para todos os Banners do Topo e Motor de Download) */}
      {(activeTab === "top" || activeTab === "downloader") && (
        <section className="gm-banner-editor-card rounded-[20px] sm:rounded-[22px] border p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-[13px] bg-[var(--gm-primary,#FE540B)]/14 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
                <Sparkles size={18} />
              </span>
              <div className="min-w-0">
                <h2 className="gm-banner-card-title text-[15px] sm:text-[16px] font-extrabold tracking-[-0.02em] leading-tight truncate">
                  Galeria de Ícones dos Banners ({draftIconGallery.length})
                </h2>
                <p className="gm-banner-card-meta text-[12px] mt-0.5 leading-snug">
                  Envie um ou vários ícones (512 × 512 px · PNG, SVG, WEBP ou GIF) para aplicar em qualquer banner do topo ou no Motor de Download.
                </p>
              </div>
            </div>

            <div className="shrink-0">
              <input
                ref={galleryFileInputRef}
                type="file"
                multiple
                accept="image/png,image/webp,image/svg+xml,image/jpeg,image/gif"
                onChange={handleBatchGalleryUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => galleryFileInputRef.current?.click()}
                disabled={uploadingGalleryIcons}
                className="gm-banner-upload-btn h-10 px-4 rounded-full text-[12.5px] font-bold inline-flex items-center justify-center gap-2 w-full sm:w-auto cursor-pointer transition-all disabled:opacity-60"
              >
                {uploadingGalleryIcons ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Upload size={14} />
                )}
                <span>
                  {uploadingGalleryIcons ? "Enviando ícones..." : "Subir ícones na galeria"}
                </span>
              </button>
            </div>
          </div>

          {draftIconGallery.length === 0 ? (
            <div className="gm-banner-zoom-bar rounded-[14px] border px-4 py-4 text-center">
              <p className="gm-banner-card-meta text-[12.5px]">
                Nenhum ícone na galeria ainda. Clique em <strong className="gm-banner-card-title">Subir ícones na galeria</strong> para carregar vários ícones de uma vez e aplicá-los nos cards abaixo.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10 gap-2.5">
              {draftIconGallery.map((item) => (
                <div
                  key={item.id}
                  className="group relative aspect-square rounded-[14px] bg-white border border-black/10 p-2 flex items-center justify-center overflow-hidden shadow-sm"
                  title={item.name || "Ícone da galeria"}
                >
                  <img
                    src={item.url}
                    alt={item.name || "Ícone"}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveGalleryIcon(item.id)}
                    aria-label="Remover ícone da galeria"
                    title="Remover da galeria"
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/75 hover:bg-rose-600 text-white flex items-center justify-center opacity-85 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Grade de Cards (em Planos separa Miniaturas do Início e Cards em Tamanho Real) */}
      {activeTab === "plans" ? (
        <div className="space-y-8">
          {/* Bloco 1: Miniaturas Animadas da Página Inicial */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" />
                <div>
                  <h2 className="gm-banner-card-title text-[16px] font-extrabold tracking-[-0.02em] leading-tight">
                    Miniaturas dos Planos (Página Inicial)
                  </h2>
                  <p className="gm-banner-card-meta text-[12px]">
                    Formato horizontal 3:2 exibido no carrossel animado de upgrade do Início
                  </p>
                </div>
              </div>
              <span className="gm-banner-card-meta text-[11.5px] font-semibold">
                3 miniaturas · 900 × 600 px
              </span>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {PLAN_MINI_BANNER_SLOTS.map((meta) => (
                <BannerSlotEditorCard
                  key={meta.id}
                  meta={meta}
                  config={draftSlots[meta.id] || createEmptySlotConfig()}
                  highlighted={focusSlotParam === meta.id}
                  iconGallery={draftIconGallery}
                  onAddGalleryIcons={handleAddGalleryIcons}
                  onChange={handleSlotChange}
                  onNotify={showNotice}
                />
              ))}
            </div>
          </div>

          {/* Bloco 2: Cards de Planos em Tamanho Real (Página Planos) */}
          <div className="space-y-4 pt-2 border-t border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-[3.5px] h-5 rounded-full bg-emerald-400 shrink-0" />
                <div>
                  <h2 className="gm-banner-card-title text-[16px] font-extrabold tracking-[-0.02em] leading-tight">
                    Cards dos Planos em Tamanho Real (Página Planos)
                  </h2>
                  <p className="gm-banner-card-meta text-[12px]">
                    Formato vertical completo exibido nos 3 cards principais da aba Planos
                  </p>
                </div>
              </div>
              <span className="gm-banner-card-meta text-[11.5px] font-semibold">
                3 cards verticais · 760 × 1200 px
              </span>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
              {PLAN_FULL_BANNER_SLOTS.map((meta) => (
                <BannerSlotEditorCard
                  key={meta.id}
                  meta={meta}
                  config={draftSlots[meta.id] || createEmptySlotConfig()}
                  highlighted={focusSlotParam === meta.id}
                  iconGallery={draftIconGallery}
                  onAddGalleryIcons={handleAddGalleryIcons}
                  onChange={handleSlotChange}
                  onNotify={showNotice}
                />
              ))}
            </div>
          </div>
        </div>
      ) : activeTab === "login" || activeTab === "downloader" || activeTab === "checkout" ? (
        <div className={activeTab === "downloader" || activeTab === "checkout" ? "max-w-4xl" : "max-w-3xl"}>
          {visibleSlots.map((meta) => (
            <BannerSlotEditorCard
              key={meta.id}
              meta={meta}
              config={draftSlots[meta.id] || createEmptySlotConfig()}
              highlighted={focusSlotParam === meta.id}
              iconGallery={draftIconGallery}
              onAddGalleryIcons={handleAddGalleryIcons}
              onChange={handleSlotChange}
              onNotify={showNotice}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {visibleSlots.map((meta) => (
            <BannerSlotEditorCard
              key={meta.id}
              meta={meta}
              config={draftSlots[meta.id] || createEmptySlotConfig()}
              highlighted={focusSlotParam === meta.id}
              iconGallery={draftIconGallery}
              onAddGalleryIcons={handleAddGalleryIcons}
              onChange={handleSlotChange}
              onNotify={showNotice}
            />
          ))}
        </div>
      )}

      {/* Ação de salvar no rodapé da página */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <span className="gm-banner-card-meta text-[12px] sm:text-[12.5px] leading-relaxed">
          Dica: clique no lápis sutil no canto inferior direito de qualquer banner do
          topo ou card animado para abrir esta página de edição.
        </span>
        <button
          type="button"
          onClick={handleSaveAll}
          disabled={saving}
          className="gm-banner-upload-btn h-11 px-6 rounded-full text-[13.5px] font-bold inline-flex items-center justify-center gap-2 w-full sm:w-auto shrink-0 cursor-pointer transition-all disabled:opacity-60"
        >
          {saving ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Save size={15} />
          )}
          <span>{saving ? "Salvando no banco..." : "Salvar no banco de dados"}</span>
        </button>
      </div>
    </div>
  );
}
