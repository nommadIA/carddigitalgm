import React, { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Pencil } from "lucide-react";
import {
  BannerGroup,
  BannerSlotId,
  getBannerSlotMeta,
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
}

export const TopBannerBackground: React.FC<TopBannerBackgroundProps> = ({
  slotId,
}) => {
  const { banners, isMobileViewport } = useGlobalBanners();
  const [imgFailed, setImgFailed] = useState(false);

  const variant = resolveBannerVariantForViewport(
    banners.slots[slotId],
    isMobileViewport
  );

  useEffect(() => {
    setImgFailed(false);
  }, [variant?.url]);

  const hasImage = Boolean(variant?.url && !imgFailed);

  return (
    <>
      {hasImage && variant?.url && (
        <div
          aria-hidden="true"
          className="gm-hero-custom-bg absolute inset-0 z-0 overflow-hidden rounded-[inherit] pointer-events-none select-none"
        >
          <img
            src={variant.url}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover will-change-transform"
            style={{
              objectPosition: `${variant.posX}% ${variant.posY}%`,
              transform: `scale(${variant.zoom})`,
              transformOrigin: `${variant.posX}% ${variant.posY}%`,
            }}
          />
          {/* Scrim calibrado para garantir contraste AA/AAA nos títulos e botões */}
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(95deg, rgba(10,12,18,0.74) 0%, rgba(10,12,18,0.48) 52%, rgba(10,12,18,0.34) 100%)",
            }}
          />
        </div>
      )}

      <BannerEditPencilButton slotId={slotId} group="top" />
    </>
  );
};
