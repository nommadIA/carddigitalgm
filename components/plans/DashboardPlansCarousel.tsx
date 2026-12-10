import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRight, Check, Crown } from "lucide-react";
import {
  PlanId,
  fetchPlansConfigFromCloud,
  getStoredPlansConfig,
} from "../../lib/subscriptionPlans";
import {
  BannerImageVariant,
  PlanBannerSlotId,
  resolveBannerVariantForViewport,
} from "../../lib/globalBanners";
import { useGlobalBanners } from "../../store/GlobalBannersContext";
import { usePlanAccess } from "../../hooks/usePlanAccess";
import { useAuth } from "../../store/AuthContext";
import { BannerEditPencilButton } from "../banners/GlobalBannerOverlay";
import { preloadRoute } from "../../lib/routePreloader";

interface PlanMiniItem {
  id: PlanId;
  slotId: PlanBannerSlotId;
  name: string;
  badge: string;
  price: number;
  tagline: string;
  ctaLabel: string;
  accentColor: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  btnBg: string;
  btnText: string;
  defaultCardBg: string;
  ringColor: string;
}

const AUTOPLAY_MS = 3500;

const PlanMiniBackground: React.FC<{ variant: BannerImageVariant | null }> = ({
  variant,
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [variant?.url]);

  if (!variant?.url || imgFailed) return null;

  return (
    <img
      src={variant.url}
      alt=""
      draggable={false}
      referrerPolicy="no-referrer"
      onError={() => setImgFailed(true)}
      className="absolute inset-0 w-full h-full object-cover pointer-events-none select-none will-change-transform"
      style={{
        objectPosition: `${variant.posX}% ${variant.posY}%`,
        transform: `scale(${variant.zoom})`,
        transformOrigin: `${variant.posX}% ${variant.posY}%`,
      }}
    />
  );
};

export const DashboardPlansCarousel: React.FC = () => {
  const navigate = useNavigate();
  const { tenantId } = useAuth();
  const { subscription, isExpired } = usePlanAccess();
  const { banners, isMobileViewport } = useGlobalBanners();

  const [plansConfig, setPlansConfig] = useState(() => getStoredPlansConfig());
  // Inicia no plano Criador (índice 1) como destaque central, igual ao layout de referência
  const [activeIndex, setActiveIndex] = useState(1);
  const [paused, setPaused] = useState(false);

  const swipeStartXRef = useRef<number | null>(null);
  const swipeStartYRef = useRef<number | null>(null);
  const didSwipeRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    const syncLocal = () => setPlansConfig(getStoredPlansConfig());
    syncLocal();

    fetchPlansConfigFromCloud(tenantId)
      .then((cloud) => {
        if (mounted && cloud) setPlansConfig(cloud);
      })
      .catch(() => {});

    window.addEventListener("gm_plans_config_updated", syncLocal);
    window.addEventListener("gm_settings_updated", syncLocal);
    return () => {
      mounted = false;
      window.removeEventListener("gm_plans_config_updated", syncLocal);
      window.removeEventListener("gm_settings_updated", syncLocal);
    };
  }, [tenantId]);

  const items: PlanMiniItem[] = useMemo(
    () => [
      {
        id: "basico",
        slotId: "plan_basico",
        name: "Essencial",
        badge: "ESSENCIAL",
        price: plansConfig.priceBasico,
        tagline: "Até 15 orçamentos/mês, clientes, despesas e financeiro.",
        ctaLabel: "Quero ser Essencial",
        accentColor: "#38BDF8",
        badgeBg: "rgba(56, 189, 248, 0.22)",
        badgeBorder: "rgba(56, 189, 248, 0.45)",
        badgeText: "#E0F2FE",
        btnBg: "#E2E8F0",
        btnText: "#0F172A",
        defaultCardBg: "#101926",
        ringColor: "rgba(56, 189, 248, 0.35)",
      },
      {
        id: "intermediario",
        slotId: "plan_intermediario",
        name: "Criador",
        badge: "★ MAIS ESCOLHIDO",
        price: plansConfig.priceIntermediario,
        tagline: "Até 100 orçamentos/mês, Minha Bio, notas e relatórios DRE.",
        ctaLabel: "Quero ser Criador",
        accentColor: "var(--gm-primary, #FE540B)",
        badgeBg: "rgba(var(--gm-primary-rgb, 254, 84, 11), 0.24)",
        badgeBorder: "rgba(var(--gm-primary-rgb, 254, 84, 11), 0.55)",
        badgeText: "#FFFFFF",
        btnBg: "var(--gm-primary, #FE540B)",
        btnText: "var(--gm-primary-foreground, #FFFFFF)",
        defaultCardBg: "#1E120B",
        ringColor: "rgba(var(--gm-primary-rgb, 254, 84, 11), 0.45)",
      },
      {
        id: "avancado",
        slotId: "plan_avancado",
        name: "Profissional",
        badge: "★ VIP · DESTAQUE",
        price: plansConfig.priceAvancado,
        tagline: "Tudo ilimitado + alarmes multi-dispositivos e suporte VIP.",
        ctaLabel: "Quero ser Profissional",
        accentColor: "#34D399",
        badgeBg: "rgba(16, 185, 129, 0.24)",
        badgeBorder: "rgba(52, 211, 153, 0.48)",
        badgeText: "#D1FAE5",
        btnBg: "#10B981",
        btnText: "#052E16",
        defaultCardBg: "#0A1E18",
        ringColor: "rgba(16, 185, 129, 0.42)",
      },
    ],
    [
      plansConfig.priceBasico,
      plansConfig.priceIntermediario,
      plansConfig.priceAvancado,
    ]
  );

  // Auto-play suave idêntico ao carrossel de indicadores do início
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(timer);
  }, [paused, items.length]);

  const goToIndex = (targetIdx: number) => {
    const normalized = ((targetIdx % items.length) + items.length) % items.length;
    if (normalized === activeIndex) return;
    setActiveIndex(normalized);
  };

  const handleOpenPlanCheckout = (planId: PlanId) => {
    preloadRoute("/planos");
    navigate(`/planos?checkout=${planId}`);
  };

  const handlePointerStart = (clientX: number, clientY: number) => {
    swipeStartXRef.current = clientX;
    swipeStartYRef.current = clientY;
    didSwipeRef.current = false;
  };

  const handlePointerEnd = (clientX: number, clientY: number) => {
    if (swipeStartXRef.current === null || swipeStartYRef.current === null) return;
    const dx = clientX - swipeStartXRef.current;
    const dy = clientY - swipeStartYRef.current;
    swipeStartXRef.current = null;
    swipeStartYRef.current = null;

    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      didSwipeRef.current = true;
      if (dx < 0) {
        setActiveIndex((prev) => (prev + 1) % items.length);
      } else {
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      }
      window.setTimeout(() => {
        didSwipeRef.current = false;
      }, 220);
    }
  };

  const getRelativeSlot = (idx: number): -1 | 0 | 1 => {
    const diff = (idx - activeIndex + items.length) % items.length;
    if (diff === 0) return 0;
    if (diff === 1) return 1;
    return -1;
  };

  const renderPlanCardContent = (
    item: PlanMiniItem,
    isCenter: boolean,
    isCurrentPlan: boolean
  ) => {
    const bgVariant = resolveBannerVariantForViewport(
      banners.slots[item.slotId],
      isMobileViewport
    );
    const hasCustomPhoto = Boolean(bgVariant?.url);
    const formattedPrice = item.price.toFixed(2).replace(".", ",");

    return (
      <div
        role="button"
        tabIndex={isCenter ? 0 : -1}
        onPointerEnter={() => preloadRoute("/planos")}
        onClick={() => {
          if (didSwipeRef.current) return;
          if (!isCenter) {
            goToIndex(items.findIndex((p) => p.id === item.id));
            return;
          }
          handleOpenPlanCheckout(item.id);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (!isCenter) {
              goToIndex(items.findIndex((p) => p.id === item.id));
            } else {
              handleOpenPlanCheckout(item.id);
            }
          }
        }}
        aria-label={`${item.name} — R$ ${formattedPrice} por mês`}
        className={`gm-plan-mini-card ${hasCustomPhoto ? "has-custom-bg" : ""} relative w-full h-full min-h-[228px] sm:min-h-[264px] rounded-[20px] sm:rounded-[22px] overflow-hidden p-4 sm:p-6 flex flex-col justify-between text-left cursor-pointer select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gm-primary,#FE540B)]`}
        style={{
          backgroundColor: item.defaultCardBg,
          border: `1px solid ${isCenter ? item.ringColor : "rgba(255,255,255,0.10)"}`,
          boxShadow: isCenter
            ? "0 20px 42px -18px rgba(0,0,0,0.65)"
            : "0 10px 24px -14px rgba(0,0,0,0.45)",
        }}
      >
        <PlanMiniBackground variant={bgVariant} />

        {/* Scrim calibrado para contraste perfeito em qualquer foto ou tema */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            background: hasCustomPhoto
              ? "linear-gradient(180deg, rgba(8,10,16,0.40) 0%, rgba(8,10,16,0.68) 54%, rgba(8,10,16,0.92) 100%)"
              : "linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(8,10,16,0.42) 100%)",
          }}
        />

        {/* Topo do card: Nome + Badge */}
        <div className="relative z-10 flex items-start justify-between gap-2.5 sm:gap-3">
          <h3 className="gm-plan-mini-title text-[20px] sm:text-[25px] font-black tracking-[-0.03em] leading-none truncate">
            {item.name}
          </h3>
          <span
            className="px-2.5 sm:px-3 py-1 rounded-full text-[9.5px] sm:text-[10.5px] font-extrabold tracking-[0.05em] sm:tracking-[0.06em] uppercase border shrink-0 whitespace-nowrap"
            style={{
              backgroundColor: item.badgeBg,
              borderColor: item.badgeBorder,
              color: item.badgeText,
            }}
          >
            {isCurrentPlan ? "✓ PLANO ATUAL" : item.badge}
          </span>
        </div>

        {/* Base do card: Preço + Descrição + CTA */}
        <div className="relative z-10 flex flex-col gap-2.5 sm:gap-3 pt-8 sm:pt-12">
          <div className="flex flex-col gap-1">
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span
                className="text-[25px] sm:text-[32px] font-black tracking-[-0.035em] leading-none"
                style={{ color: item.accentColor }}
              >
                R$ {formattedPrice}
              </span>
              <span className="gm-plan-mini-period text-[11.5px] sm:text-[13px] font-semibold">
                /mês
              </span>
            </div>
            <p className="gm-plan-mini-tagline text-[12px] sm:text-[13px] font-medium leading-snug line-clamp-2 pr-6">
              {item.tagline}
            </p>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (didSwipeRef.current) return;
              handleOpenPlanCheckout(item.id);
            }}
            className="gm-plan-mini-cta w-full h-11 px-5 rounded-[12px] text-[13.5px] font-extrabold tracking-[-0.01em] inline-flex items-center justify-center gap-2 transition-all duration-150 hover:brightness-110 active:scale-[0.985] cursor-pointer"
            style={{
              backgroundColor: item.btnBg,
              color: item.btnText,
            }}
          >
            {isCurrentPlan ? (
              <>
                <Check size={16} strokeWidth={2.8} style={{ color: item.btnText }} />
                <span style={{ color: item.btnText }}>Gerenciar meu plano</span>
              </>
            ) : (
              <>
                <span style={{ color: item.btnText }}>{item.ctaLabel}</span>
                <ArrowRight size={15} strokeWidth={2.5} style={{ color: item.btnText }} />
              </>
            )}
          </button>
        </div>

        {/* Lápis sutil exclusivo ADM acima do botão CTA */}
        {isCenter && (
          <BannerEditPencilButton
            slotId={item.slotId}
            group="plans"
            className="bottom-[72px] right-4"
          />
        )}
      </div>
    );
  };

  return (
    <section
      aria-label="Evolua seu plano"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      className="gm-plans-mini-shell rounded-[22px] sm:rounded-[24px] bg-[#111216] border border-[var(--color-border-default)] p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 overflow-hidden"
    >
      {/* Cabeçalho refinado */}
      <div className="flex flex-col gap-1">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.04em] uppercase text-[var(--gm-primary,#FE540B)]">
          <Crown size={13} strokeWidth={2.2} className="shrink-0" />
          <span>Planos & Assinatura</span>
        </span>
        <h2 className="gm-plans-mini-heading text-[18px] sm:text-[21px] font-extrabold text-white tracking-[-0.025em] leading-tight [text-wrap:balance]">
          Escolha o plano ideal para o seu negócio
        </h2>
        <p className="gm-plans-mini-sub text-[12.5px] sm:text-[13.5px] text-[var(--color-text-secondary,#a1a1aa)] leading-snug">
          Compare os recursos e atualize sua assinatura quando quiser.
        </p>
      </div>

      {/* Palco do Carrossel — Mobile, Tablet e Desktop com prévia lateral dos outros planos (igual ANEXO 2/3) */}
      <div
        className="relative overflow-hidden -mx-4 sm:-mx-1 px-1"
        onTouchStart={(e) => {
          setPaused(true);
          if (e.touches[0]) {
            handlePointerStart(e.touches[0].clientX, e.touches[0].clientY);
          }
        }}
        onTouchEnd={(e) => {
          if (e.changedTouches[0]) {
            handlePointerEnd(
              e.changedTouches[0].clientX,
              e.changedTouches[0].clientY
            );
          }
          setPaused(false);
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          handlePointerStart(e.clientX, e.clientY);
        }}
        onMouseUp={(e) => handlePointerEnd(e.clientX, e.clientY)}
      >
        <div className="relative h-[248px] sm:h-[276px] w-full">
          {items.map((item, idx) => {
            const rel = getRelativeSlot(idx);
            const isCenter = rel === 0;
            const isCurrentPlan = subscription.planId === item.id && !isExpired;
            // Posicionamento fluido: card central em 0%, esquerdo e direito aparecendo nas bordas tanto no mobile quanto no desktop
            const xPercent = rel === 0 ? "0%" : rel === -1 ? "-104%" : "104%";

            return (
              <motion.div
                key={item.id}
                initial={false}
                animate={{
                  x: xPercent,
                  scale: isCenter ? 1 : 0.94,
                  opacity: isCenter ? 1 : 0.82,
                }}
                transition={{
                  duration: 0.42,
                  ease: [0.22, 1, 0.36, 1],
                }}
                style={{
                  zIndex: isCenter ? 20 : 10,
                }}
                className="absolute top-0 bottom-0 left-1/2 -ml-[38%] w-[76%] sm:-ml-[31%] sm:w-[62%] md:-ml-[29%] md:w-[58%] lg:-ml-[27%] lg:w-[54%] flex items-stretch"
              >
                {renderPlanCardContent(item, isCenter, isCurrentPlan)}
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Indicadores animados centralizados (mesmo padrão de progresso do carrossel principal) */}
      <div
        className="flex items-center justify-center gap-1.5 sm:gap-2 pt-0.5"
        role="tablist"
        aria-label="Alternar plano"
      >
        {items.map((item, idx) => {
          const active = idx === activeIndex;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={`Plano ${item.name}`}
              onClick={() => goToIndex(idx)}
              className={`gm-carousel-dot relative overflow-hidden h-[7px] rounded-full transition-all cursor-pointer ${
                active
                  ? "w-7 sm:w-9 bg-white/20"
                  : "w-[7px] bg-white/20 hover:bg-[var(--gm-primary,#FE540B)]/60"
              }`}
            >
              {active && (
                <span
                  key={`${activeIndex}-${paused ? "paused" : "run"}`}
                  className={`absolute inset-0 rounded-full bg-[var(--gm-primary,#FE540B)] ${
                    paused ? "" : "gm-plans-carousel-progress-fill"
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default DashboardPlansCarousel;
