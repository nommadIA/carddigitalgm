import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Pencil } from "lucide-react";
import {
  BannerGroup,
  BannerSlotId,
  getBannerSlotMeta,
  preloadBannerUrl,
  resolveBannerVariantForViewport,
} from "../../lib/globalBanners";
import { useGlobalBanners } from "../../store/GlobalBannersContext";

interface BannerEditPencilButtonProps {
  slotId: BannerSlotId;
  group: BannerGroup;
  className?: string;
}

export const BannerEditPencilButton: React.FC<BannerEditPencilButtonProps> = ({
  slotId,
  group,
  className = "",
}) => {
  const { canEditBanners } = useGlobalBanners();
  const navigate = useNavigate();
  const location = useLocation();

  if (!canEditBanners) return null;

  const meta = getBannerSlotMeta(slotId);

  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        navigate(`/admin/banners?tab=${group}&slot=${slotId}`, {
          state: { from: location.pathname },
        });
      }}
      title={`Editar imagem: ${meta.title}`}
      aria-label={`Editar imagem: ${meta.title}`}
      className={`gm-banner-edit-fab absolute bottom-2.5 right-3 z-20 p-1.5 inline-flex items-center justify-center transition-all duration-150 opacity-45 hover:opacity-100 hover:scale-110 active:scale-95 cursor-pointer ${className}`}
    >
      <Pencil size={14} strokeWidth={1.9} />
    </button>
  );
};

interface TopBannerBackgroundProps {
  slotId: BannerSlotId;
  group?: BannerGroup;
  showEditButton?: boolean;
  scrimBackground?: string;
}

function appendRetryParam(url: string, attempt: number): string {
  if (attempt <= 0) return url;
  const sep = url.includes("?") ? "&" : "?";
  return `${url}${sep}_r=${attempt}`;
}

export const TopBannerBackground: React.FC<TopBannerBackgroundProps> = ({
  slotId,
  group = "top",
  showEditButton = true,
  scrimBackground = "linear-gradient(95deg, rgba(10,12,18,0.72) 0%, rgba(10,12,18,0.46) 52%, rgba(10,12,18,0.32) 100%)",
}) => {
  const { banners, isMobileViewport } = useGlobalBanners();
  const [retryState, setRetryState] = useState<{
    urlKey: string;
    attempt: number;
    useAlternate: boolean;
    exhausted: boolean;
  }>({ urlKey: "", attempt: 0, useAlternate: false, exhausted: false });

  const slotConfig = banners.slots[slotId];
  const primaryVariant = resolveBannerVariantForViewport(
    slotConfig,
    isMobileViewport
  );
  const alternateVariant = isMobileViewport
    ? slotConfig?.desktop?.url
      ? slotConfig.desktop
      : null
    : slotConfig?.mobile?.url
      ? slotConfig.mobile
      : null;

  const activeVariant =
    retryState.useAlternate && alternateVariant?.url
      ? alternateVariant
      : primaryVariant;

  const baseUrl = activeVariant?.url || null;
  const stateKey = `${slotId}:${primaryVariant?.url || ""}:${isMobileViewport ? "m" : "d"}`;

  useEffect(() => {
    if (primaryVariant?.url) preloadBannerUrl(primaryVariant.url);
    if (alternateVariant?.url) preloadBannerUrl(alternateVariant.url);
    setRetryState((prev) =>
      prev.urlKey === stateKey
        ? prev
        : { urlKey: stateKey, attempt: 0, useAlternate: false, exhausted: false }
    );
  }, [stateKey, primaryVariant?.url, alternateVariant?.url]);

  const effectiveAttempt = retryState.urlKey === stateKey ? retryState.attempt : 0;
  const isExhausted = retryState.urlKey === stateKey && retryState.exhausted;
  const resolvedSrc = baseUrl ? appendRetryParam(baseUrl, effectiveAttempt) : null;
  const hasImage = Boolean(resolvedSrc && activeVariant && !isExhausted);

  const handleImgError = () => {
    setRetryState((prev) => {
      const current =
        prev.urlKey === stateKey
          ? prev
          : { urlKey: stateKey, attempt: 0, useAlternate: false, exhausted: false };

      if (current.attempt < 2) {
        return { ...current, attempt: current.attempt + 1 };
      }
      if (
        !current.useAlternate &&
        alternateVariant?.url &&
        alternateVariant.url !== primaryVariant?.url
      ) {
        return {
          ...current,
          useAlternate: true,
          attempt: 0,
          exhausted: false,
        };
      }
      return { ...current, exhausted: true };
    });
  };

  return (
    <>
      {hasImage && resolvedSrc && activeVariant && (
        <div
          aria-hidden="true"
          className="gm-hero-custom-bg absolute inset-0 z-0 overflow-hidden rounded-[inherit] pointer-events-none select-none"
          style={{ backgroundColor: "#0D0F14" }}
        >
          {/* Camada instantânea em CSS para pintura em 0ms ao alternar entre seções (sem flash de cor sólida) */}
          <div
            className="absolute inset-0 bg-cover bg-no-repeat"
            style={{
              backgroundImage: `url("${resolvedSrc}")`,
              backgroundPosition: `${activeVariant.posX}% ${activeVariant.posY}%`,
              transform: `scale(${activeVariant.zoom})`,
              transformOrigin: `${activeVariant.posX}% ${activeVariant.posY}%`,
            }}
          />
          <img
            key={resolvedSrc}
            src={resolvedSrc}
            alt=""
            loading="eager"
            decoding="sync"
            fetchPriority="high"
            referrerPolicy="no-referrer"
            onError={handleImgError}
            className="relative w-full h-full object-cover"
            style={{
              objectPosition: `${activeVariant.posX}% ${activeVariant.posY}%`,
              transform: `scale(${activeVariant.zoom})`,
              transformOrigin: `${activeVariant.posX}% ${activeVariant.posY}%`,
            }}
          />
          {/* Scrim calibrado para garantir contraste AA/AAA nos títulos e botões */}
          <div
            className="absolute inset-0"
            style={{
              background: scrimBackground,
            }}
          />
        </div>
      )}

      {showEditButton && <BannerEditPencilButton slotId={slotId} group={group} />}
    </>
  );
};

interface BannerSlotIconProps {
  slotId: BannerSlotId;
  fallback: React.ReactNode;
  alt?: string;
  className?: string;
}

export const BannerSlotIcon: React.FC<BannerSlotIconProps> = ({
  slotId,
  fallback,
  alt = "",
  className = "",
}) => {
  const { banners } = useGlobalBanners();
  const iconCfg = banners.slots[slotId]?.icon;
  const iconUrl = iconCfg?.url || null;
  const iconFit = iconCfg?.fit === "cover" ? "cover" : "contain";
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  useEffect(() => {
    if (iconUrl) preloadBannerUrl(iconUrl);
  }, [iconUrl]);

  if (!iconUrl || failedUrl === iconUrl) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={iconUrl}
      alt={alt}
      loading="eager"
      decoding="sync"
      referrerPolicy="no-referrer"
      onError={() => setFailedUrl(iconUrl)}
      className={`gm-banner-custom-icon w-full h-full select-none pointer-events-none rounded-[inherit] ${
        iconFit === "cover" ? "object-cover" : "object-contain p-1.5"
      } ${className}`}
    />
  );
};
