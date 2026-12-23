import React, { useEffect, useRef, useState } from "react";
import {
  Upload,
  Trash2,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  PanelLeft,
  PanelBottom,
  Globe,
  Layers,
  LogIn,
  FileCode2,
  ShieldCheck,
  ExternalLink,
  Sun,
  Moon,
  Film,
  Smartphone,
  Monitor,
  CloudUpload,
} from "lucide-react";
import { useAuth } from "../../store/AuthContext";
import { useOfficialBranding } from "../../store/OfficialBrandingContext";
import {
  DEFAULT_OFFICIAL_DESKTOP_INTRO_VIDEO,
  DEFAULT_OFFICIAL_MOBILE_INTRO_VIDEO,
  OFFICIAL_BRANDING_SLOT_SPECS,
  OfficialAppBranding,
  OfficialBrandingSlot,
  isCurrentIntroVideoCloudUrl,
  isEpsFileUrl,
  isIntroVideoSlot,
  isRenderableLogoUrl,
  saveOfficialBranding,
  syncDefaultIntroVideosToSupabase,
  uploadOfficialBrandingAssetWithMeta,
} from "../../lib/officialBranding";

interface AdaptiveSlotGroup {
  id: string;
  title: string;
  description: string;
  recommendation: string;
  previewHeightClass: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  darkKey: OfficialBrandingSlot;
  lightKey?: OfficialBrandingSlot;
}

const BRANDING_SLOT_GROUPS: AdaptiveSlotGroup[] = [
  {
    id: "menu",
    title: "Logo da Barra Superior",
    description: "Exibido no cabeçalho desktop e mobile com alternância automática entre temas.",
    recommendation: "480 × 120 px · Horizontal em SVG, WEBP ou PNG transparente",
    previewHeightClass: "h-10 max-w-[200px]",
    icon: PanelLeft,
    darkKey: "menu_logo_url",
    lightKey: "menu_logo_light_url",
  },
  {
    id: "footer",
    title: "Logo da Barra Inferior",
    description: "Exibido ao lado de \"Desenvolvido por\" na barra inferior do app.",
    recommendation: "360 × 72 px · Horizontal compacto em SVG, WEBP ou PNG",
    previewHeightClass: "h-7 max-w-[165px]",
    icon: PanelBottom,
    darkKey: "footer_logo_url",
    lightKey: "footer_logo_light_url",
  },
  {
    id: "intro",
    title: "Logo da Tela de Abertura",
    description: "Exibido na tela inicial de carregamento em Modo Claro e Escuro.",
    recommendation: "720 × 240 px · Assinatura horizontal ou ícone central",
    previewHeightClass: "h-12 max-w-[200px]",
    icon: Layers,
    darkKey: "intro_logo_url",
    lightKey: "intro_logo_light_url",
  },
  {
    id: "login",
    title: "Logo da Tela de Login",
    description: "Exibido no cabeçalho da tela de acesso em ambos os temas.",
    recommendation: "660 × 132 px · Horizontal em SVG, WEBP ou PNG transparente",
    previewHeightClass: "h-10 max-w-[200px]",
    icon: LogIn,
    darkKey: "login_top_logo_url",
    lightKey: "login_top_logo_light_url",
  },
  {
    id: "favicon",
    title: "Logo Five Icon",
    description:
      "Ícone oficial universal exibido na aba do navegador, atalhos do app e alertas do sistema.",
    recommendation: "512 × 512 px · Quadrado 1:1 em PNG, SVG ou EPS",
    previewHeightClass: "h-12 w-12",
    icon: Globe,
    darkKey: "favicon_url",
  },
];

type DraftBranding = Pick<OfficialAppBranding, OfficialBrandingSlot>;

function pickDraft(source: OfficialAppBranding): DraftBranding {
  return {
    menu_logo_url: source.menu_logo_url,
    menu_logo_light_url: source.menu_logo_light_url,
    footer_logo_url: source.footer_logo_url,
    footer_logo_light_url: source.footer_logo_light_url,
    favicon_url: source.favicon_url,
    intro_logo_url: source.intro_logo_url,
    intro_logo_light_url: source.intro_logo_light_url,
    login_top_logo_url: source.login_top_logo_url,
    login_top_logo_light_url: source.login_top_logo_light_url,
    intro_video_mobile_url: source.intro_video_mobile_url,
    intro_video_desktop_url: source.intro_video_desktop_url,
  };
}

export const OfficialAppLogoSettings: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const { branding, setBrandingState, refreshBranding } = useOfficialBranding();

  const [draft, setDraft] = useState<DraftBranding>(() => pickDraft(branding));
  const [uploadingSlot, setUploadingSlot] = useState<OfficialBrandingSlot | null>(null);
  const [syncingIntroVideos, setSyncingIntroVideos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const fileInputRefs = useRef<Partial<Record<OfficialBrandingSlot, HTMLInputElement | null>>>({});

  useEffect(() => {
    setDraft(pickDraft(branding));
  }, [
    branding.menu_logo_url,
    branding.menu_logo_light_url,
    branding.footer_logo_url,
    branding.footer_logo_light_url,
    branding.favicon_url,
    branding.intro_logo_url,
    branding.intro_logo_light_url,
    branding.login_top_logo_url,
    branding.login_top_logo_light_url,
    branding.intro_video_mobile_url,
    branding.intro_video_desktop_url,
  ]);

  if (!isAdmin) return null;

  const hasPendingChanges = (Object.keys(draft) as OfficialBrandingSlot[]).some(
    (k) => draft[k] !== branding[k]
  );

  const handleFileChange = async (
    slot: OfficialBrandingSlot,
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setFeedback(null);
    setUploadingSlot(slot);

    try {
      const uploadResult = await uploadOfficialBrandingAssetWithMeta(slot, file);
      const nextDraft = { ...draft, [slot]: uploadResult.url };
      setDraft(nextDraft);

      try {
        const saved = await saveOfficialBranding(
          nextDraft,
          user?.email || "gmedificacao@gmail.com"
        );
        setBrandingState(saved);
        const resizeMessage = isIntroVideoSlot(slot)
          ? "Vídeo de abertura enviado e salvo no Supabase para todos os usuários."
          : uploadResult.resized &&
              uploadResult.originalWidth &&
              uploadResult.originalHeight &&
              uploadResult.finalWidth &&
              uploadResult.finalHeight
            ? `Logo reajustado automaticamente de ${uploadResult.originalWidth} × ${uploadResult.originalHeight} px para ${uploadResult.finalWidth} × ${uploadResult.finalHeight} px (tamanho ideal da área) e aplicado com sucesso.`
            : file.name.toLowerCase().endsWith(".eps")
              ? "Arquivo EPS enviado e salvo no banco. Para visualização direta no navegador, recomenda-se também o formato SVG."
              : "Logo enviado e aplicado automaticamente para o modo de cor correspondente.";

        setFeedback({
          type: "success",
          message: resizeMessage,
        });
      } catch (dbErr: any) {
        const rawMsg = String(dbErr?.message || dbErr || "");
        setFeedback({
          type: "error",
          message: `Arquivo enviado, mas houve erro ao salvar no banco: ${rawMsg}`,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: err?.message || "Não foi possível enviar o arquivo.",
      });
    } finally {
      setUploadingSlot(null);
    }
  };

  const handleRemoveSlot = (slot: OfficialBrandingSlot) => {
    setFeedback(null);
    setDraft((prev) => ({ ...prev, [slot]: null }));
  };

  const handleSaveAll = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveOfficialBranding(
        draft,
        user?.email || "gmedificacao@gmail.com"
      );
      setBrandingState(saved);
      await refreshBranding();
      setFeedback({
        type: "success",
        message: "Logos oficiais (Modo Claro e Modo Escuro) salvos e sincronizados para todos os usuários.",
      });
    } catch (err: any) {
      const rawMsg = String(err?.message || err || "");
      const friendly =
        rawMsg.includes("42501") || rawMsg.toLowerCase().includes("row-level security")
          ? "Permissão negada no Supabase. Confirme que você está autenticado com a conta ADM Master (gmedificacao@gmail.com)."
          : rawMsg || "Erro ao salvar logos oficiais no banco de dados.";
      setFeedback({ type: "error", message: friendly });
    } finally {
      setSaving(false);
    }
  };

  const renderVariantPanel = (
    slotKey: OfficialBrandingSlot,
    variant: "light" | "dark" | "universal",
    previewHeightClass: string,
    title: string,
    recommendation: string
  ) => {
    const currentUrl = draft[slotKey];
    const isUploading = uploadingSlot === slotKey;
    const isEps = isEpsFileUrl(currentUrl);
    const isRenderable = isRenderableLogoUrl(currentUrl);
    const formatExt = currentUrl
      ? (currentUrl.split("?")[0].split(".").pop() || "").toUpperCase()
      : null;

    const previewCanvasClass =
      variant === "light"
        ? "gm-logo-preview-light"
        : "gm-logo-preview-dark";

    const badgeLabel =
      variant === "light"
        ? "Modo Claro"
        : variant === "dark"
          ? "Modo Escuro"
          : "Universal";

    return (
      <div className="flex flex-col gap-2.5 min-w-0">
        {/* Cabeçalho do modo (Modo Claro / Modo Escuro) */}
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold tracking-[-0.01em] text-[#CBD5E1]">
            {variant === "light" ? (
              <Sun size={13} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
            ) : variant === "dark" ? (
              <Moon size={13} className="text-sky-400 shrink-0" />
            ) : (
              <Globe size={13} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
            )}
            <span>Logo {badgeLabel}</span>
          </span>
          {formatExt && (
            <span className="shrink-0 px-2 py-0.5 rounded-[6px] bg-[#181920] border border-[#26262A] text-[10px] font-bold tracking-wider uppercase text-[#CBD5E1]">
              {formatExt}
            </span>
          )}
        </div>

        {/* Canvas de pré-visualização com fundo fiel ao tema (Claro ou Escuro) */}
        <div
          className={`w-full h-[106px] rounded-[12px] border flex flex-col items-center justify-center p-3.5 relative overflow-hidden ${previewCanvasClass}`}
        >
          {isUploading ? (
            <div className="flex flex-col items-center gap-2 text-xs">
              <Loader2 size={18} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
              <span className={variant === "light" ? "text-[#334155]" : "text-[#CBD5E1]"}>
                Otimizando e enviando...
              </span>
            </div>
          ) : currentUrl && isRenderable ? (
            <img
              key={currentUrl}
              src={currentUrl}
              alt={`${title} - ${badgeLabel}`}
              referrerPolicy="no-referrer"
              className={`${previewHeightClass} max-h-full max-w-full w-auto object-contain object-center block select-none`}
            />
          ) : currentUrl && isEps ? (
            <div className="flex flex-col items-center text-center gap-1 px-2">
              <FileCode2 size={20} className="text-[var(--gm-primary,#FE540B)]" />
              <span className={`text-[11px] font-semibold ${variant === "light" ? "text-[#0F172A]" : "text-[#F8FAFC]"}`}>
                EPS salvo na nuvem
              </span>
              <a
                href={currentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] text-[var(--gm-primary,#FE540B)] hover:underline"
              >
                <span>Abrir EPS</span>
                <ExternalLink size={11} />
              </a>
            </div>
          ) : (
            <div className={`flex flex-col items-center text-center gap-1 ${variant === "light" ? "text-[#64748B]" : "text-[#94A3B8]"}`}>
              <Upload size={16} />
              <span className="text-[11.5px] font-semibold">
                {variant === "light"
                  ? "Sem logo claro (usa o escuro)"
                  : "Usando padrão do app"}
              </span>
              <span className="text-[10.5px] opacity-80 line-clamp-1">{recommendation}</span>
            </div>
          )}
        </div>

        {/* Botões de Upload & Remover */}
        <div className="flex items-center justify-between gap-2">
          <input
            ref={(el) => {
              fileInputRefs.current[slotKey] = el;
            }}
            type="file"
            accept=".svg,.webp,.png,.jpg,.jpeg,.eps,image/svg+xml,image/webp,image/png,image/jpeg,application/postscript,application/eps,image/x-eps"
            onChange={(e) => handleFileChange(slotKey, e)}
            className="hidden"
          />

          <button
            type="button"
            disabled={isUploading || saving}
            onClick={() => fileInputRefs.current[slotKey]?.click()}
            className="flex-1 h-9 px-3 rounded-[10px] bg-[#181920] hover:bg-[#222430] border border-[#26262A] hover:border-[var(--gm-primary,#FE540B)]/60 text-[#F2F2F3] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Upload size={13.5} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
            <span>{currentUrl ? "Substituir" : "Subir logo"}</span>
          </button>

          {currentUrl && (
            <button
              type="button"
              disabled={isUploading || saving}
              onClick={() => handleRemoveSlot(slotKey)}
              className="h-9 px-2.5 rounded-[10px] bg-transparent hover:bg-rose-500/10 border border-[#26262A] hover:border-rose-500/35 text-[#8B8B92] hover:text-rose-400 text-[12px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              title={`Remover logo ${badgeLabel}`}
              aria-label={`Remover logo ${badgeLabel}`}
            >
              <Trash2 size={13} className="shrink-0" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="bg-[#121318] border border-[var(--color-border-default)] rounded-[22px] p-5 sm:p-6 space-y-6 w-full">
      {/* Cabeçalho da seção */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--color-border-default)]">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#8B8B92]">
            <ShieldCheck size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
            <span>Exclusivo ADM Master</span>
            <span aria-hidden="true">·</span>
            <span>Adaptação automática Claro & Escuro</span>
          </div>
          <h3 className="text-lg sm:text-xl font-bold text-[#F2F2F3] tracking-tight">
            Logo Oficial do App
          </h3>
          <p className="text-xs sm:text-sm text-[#8B8B92] max-w-2xl leading-relaxed">
            Envie a versão para Modo Escuro e a versão para Modo Claro. Cada área indica o tamanho ideal em pixels — arquivos maiores são reajustados automaticamente sem distorção.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveAll}
          disabled={saving || uploadingSlot !== null}
          className="gm-primary-solid-btn h-11 px-5 rounded-[12px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white text-[13px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap shrink-0"
        >
          {saving ? (
            <Loader2 size={15} className="animate-spin shrink-0" />
          ) : (
            <Save size={15} className="shrink-0" />
          )}
          <span>{saving ? "Salvando..." : hasPendingChanges ? "Salvar alterações" : "Salvar logos oficiais"}</span>
        </button>
      </div>

      {/* Feedback de status */}
      {feedback && (
        <div
          role="status"
          className={`flex items-start gap-2.5 p-3.5 rounded-[12px] border text-xs sm:text-sm leading-relaxed ${
            feedback.type === "success"
              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-500"
              : "bg-red-500/10 border-red-500/30 text-red-500"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-500" />
          ) : (
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-500" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Grade dos slots com suporte a Modo Claro e Modo Escuro */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {BRANDING_SLOT_GROUPS.map((group) => {
          const Icon = group.icon;
          const isDual = Boolean(group.lightKey);
          const slotSpec = OFFICIAL_BRANDING_SLOT_SPECS[group.darkKey];

          return (
            <div
              key={group.id}
              className="bg-[#0D0E12] border border-[var(--color-border-default)] rounded-[16px] p-4 sm:p-5 flex flex-col justify-between gap-4"
            >
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon size={16} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                    <h4 className="text-[14.5px] font-bold text-[#F2F2F3] truncate">
                      {group.title}
                    </h4>
                  </div>

                  <span
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[var(--gm-primary,#FE540B)]/10 border border-[var(--gm-primary,#FE540B)]/25 text-[11px] font-bold tabular-nums text-[var(--gm-primary,#FE540B)] shrink-0"
                    title="Dimensão ideal recomendada em pixels (arquivos maiores são reajustados automaticamente)"
                  >
                    <span>Ideal: {slotSpec.idealLabel}</span>
                  </span>
                </div>

                <p className="text-xs text-[#8B8B92] leading-relaxed">
                  {group.description}
                </p>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#94A3B8]">
                  <span className="font-medium">{slotSpec.displayLabel}</span>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span>Reajuste automático para arquivos maiores</span>
                </div>
              </div>

              {isDual && group.lightKey ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {renderVariantPanel(
                    group.lightKey,
                    "light",
                    group.previewHeightClass,
                    group.title,
                    group.recommendation
                  )}
                  {renderVariantPanel(
                    group.darkKey,
                    "dark",
                    group.previewHeightClass,
                    group.title,
                    group.recommendation
                  )}
                </div>
              ) : (
                renderVariantPanel(
                  group.darkKey,
                  "universal",
                  group.previewHeightClass,
                  group.title,
                  group.recommendation
                )
              )}
            </div>
          );
        })}
      </div>

      {/* Vídeo de Abertura (Intro do App) — Smartphone & Desktop */}
      <div className="bg-[#0D0E12] border border-[var(--color-border-default)] rounded-[16px] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Film size={16} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
              <h4 className="text-[14.5px] font-bold text-[#F2F2F3]">
                Vídeo de Abertura (Intro Global)
              </h4>
            </div>
            <p className="text-xs text-[#8B8B92] leading-relaxed">
              Substitui o logo estático ao abrir o app para todos os usuários, com fade suave de 0,5s no final revelando a tela.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[var(--gm-primary,#FE540B)]/10 border border-[var(--gm-primary,#FE540B)]/25 text-[11px] font-bold text-[var(--gm-primary,#FE540B)] shrink-0">
            MP4 H.264 · Todos os usuários
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {(
            [
              {
                slot: "intro_video_mobile_url" as OfficialBrandingSlot,
                label: "Smartphone (9:16)",
                spec: "1080 × 1920 px",
                icon: Smartphone,
                previewUrl: isCurrentIntroVideoCloudUrl(draft.intro_video_mobile_url)
                  ? draft.intro_video_mobile_url!
                  : DEFAULT_OFFICIAL_MOBILE_INTRO_VIDEO,
                isCloudSynced: isCurrentIntroVideoCloudUrl(draft.intro_video_mobile_url),
                hasDefault: true,
              },
              {
                slot: "intro_video_desktop_url" as OfficialBrandingSlot,
                label: "Desktop (16:9)",
                spec: "1920 × 1080 px",
                icon: Monitor,
                previewUrl: isCurrentIntroVideoCloudUrl(draft.intro_video_desktop_url)
                  ? draft.intro_video_desktop_url!
                  : DEFAULT_OFFICIAL_DESKTOP_INTRO_VIDEO,
                isCloudSynced: isCurrentIntroVideoCloudUrl(draft.intro_video_desktop_url),
                hasDefault: true,
              },
            ] as const
          ).map((item) => {
            const DeviceIcon = item.icon;
            const isUploading = uploadingSlot === item.slot;
            return (
              <div
                key={item.slot}
                className="flex flex-col gap-2.5 p-3.5 rounded-[14px] bg-[#121318] border border-[#26262A]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#F2F2F3]">
                    <DeviceIcon size={14} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-[6px] bg-[#181920] border border-[#26262A] text-[#CBD5E1]">
                    {item.isCloudSynced
                      ? "Supabase"
                      : item.hasDefault
                        ? "Ativo · 1080p"
                        : item.spec}
                  </span>
                </div>

                <div className="w-full h-[148px] rounded-[12px] border border-[#26262A] bg-black flex items-center justify-center overflow-hidden relative">
                  {isUploading || (!item.isCloudSynced && syncingIntroVideos) ? (
                    <div className="flex flex-col items-center gap-2 text-xs text-[#CBD5E1]">
                      <Loader2 size={18} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
                      <span>Enviando vídeo para o Supabase...</span>
                    </div>
                  ) : item.previewUrl ? (
                    <video
                      key={item.previewUrl}
                      src={item.previewUrl}
                      muted
                      loop
                      autoPlay
                      playsInline
                      className="w-full h-full object-contain bg-black"
                    />
                  ) : (
                    <div className="flex flex-col items-center text-center gap-1.5 px-4 text-[#94A3B8]">
                      <Film size={18} />
                      <span className="text-[11.5px] font-semibold">
                        Aguardando vídeo
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={(el) => {
                      fileInputRefs.current[item.slot] = el;
                    }}
                    type="file"
                    accept="video/mp4,video/webm,.mp4,.webm"
                    onChange={(e) => handleFileChange(item.slot, e)}
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={isUploading || saving || syncingIntroVideos}
                    onClick={() => fileInputRefs.current[item.slot]?.click()}
                    className="flex-1 h-9 px-3 rounded-[10px] bg-[#181920] hover:bg-[#222430] border border-[#26262A] hover:border-[var(--gm-primary,#FE540B)]/60 text-[#F2F2F3] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <Upload size={13.5} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                    <span>{item.previewUrl ? "Substituir vídeo" : "Subir vídeo"}</span>
                  </button>

                  {!item.isCloudSynced && (
                    <button
                      type="button"
                      disabled={isUploading || saving || syncingIntroVideos}
                      onClick={async () => {
                        setSyncingIntroVideos(true);
                        setFeedback(null);
                        try {
                          const synced = await syncDefaultIntroVideosToSupabase(
                            { ...branding, ...draft },
                            user?.email || "gmedificacao@gmail.com",
                            true
                          );
                          if (synced) {
                            setBrandingState(synced);
                            setDraft(pickDraft(synced));
                            setFeedback({
                              type: "success",
                              message: "Vídeos de intro (Mobile e Desktop) salvos no Supabase e sincronizados para todos os usuários.",
                            });
                          }
                        } catch (err: any) {
                          setFeedback({
                            type: "error",
                            message: err?.message || "Não foi possível sincronizar os vídeos no Supabase.",
                          });
                        } finally {
                          setSyncingIntroVideos(false);
                        }
                      }}
                      className="h-9 px-3 rounded-[10px] bg-[var(--gm-primary,#FE540B)]/15 hover:bg-[var(--gm-primary,#FE540B)]/25 border border-[var(--gm-primary,#FE540B)]/40 text-[var(--gm-primary,#FE540B)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      title="Salvar vídeos otimizados no banco Supabase"
                    >
                      <CloudUpload size={13.5} className="shrink-0" />
                      <span>Salvar nuvem</span>
                    </button>
                  )}

                  {draft[item.slot] && (
                    <button
                      type="button"
                      disabled={isUploading || saving || syncingIntroVideos}
                      onClick={() => handleRemoveSlot(item.slot)}
                      className="h-9 px-2.5 rounded-[10px] bg-transparent hover:bg-rose-500/10 border border-[#26262A] hover:border-rose-500/35 text-[#8B8B92] hover:text-rose-400 text-[12px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      title={`Remover vídeo ${item.label}`}
                      aria-label={`Remover vídeo ${item.label}`}
                    >
                      <Trash2 size={13} className="shrink-0" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Nota informativa */}
      <div className="text-xs text-[#8B8B92] pt-2 border-t border-[var(--color-border-default)] flex flex-wrap items-center justify-between gap-2">
        <span>Formatos aceitos: SVG, WEBP, PNG, JPG, EPS (até 10 MB) e vídeos de abertura MP4/WEBM (até 15 MB).</span>
        {branding.updated_at && (
          <span className="text-[11px] tabular-nums text-[#64748B]">
            Atualizado em {new Date(branding.updated_at).toLocaleString("pt-BR")}
          </span>
        )}
      </div>
    </div>
  );
};

export default OfficialAppLogoSettings;
