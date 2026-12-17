import React from "react";
import { useLocation } from "react-router-dom";
import {
  Users,
  Receipt,
  ShoppingCart,
  StickyNote,
  Smartphone,
  Crown,
  Settings,
  Wallet,
  FileText,
  LayoutGrid,
} from "lucide-react";
import {
  TopBannerSlotId,
  resolveTopBannerSlotFromPath,
} from "../../lib/globalBanners";
import { BannerSlotIcon, TopBannerBackground } from "../banners/GlobalBannerOverlay";

interface PageProps {
  title?: React.ReactNode;
  subtitle?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  bannerSlot?: TopBannerSlotId;
  kicker?: string;
  badge?: string;
}

function getMobileHeroMeta(pathname: string) {
  if (pathname.startsWith("/clients")) {
    return { Icon: Users, kicker: "Base Comercial", badge: "CRM Ativo" };
  }
  if (pathname.startsWith("/expenses")) {
    return { Icon: Receipt, kicker: "Controle Mensal", badge: "Despesas" };
  }
  if (pathname.startsWith("/market")) {
    return { Icon: ShoppingCart, kicker: "Compras & Saldo", badge: "Mercado" };
  }
  if (pathname.startsWith("/notes")) {
    return { Icon: StickyNote, kicker: "Produtividade", badge: "Anotações" };
  }
  if (pathname.startsWith("/minha-bio")) {
    return { Icon: Smartphone, kicker: "Presença Digital", badge: "Cartão Online" };
  }
  if (pathname.startsWith("/planos")) {
    return { Icon: Crown, kicker: "Assinatura", badge: "Planos Oficiais" };
  }
  if (pathname.startsWith("/configuracoes")) {
    return { Icon: Settings, kicker: "Personalização", badge: "Sistema" };
  }
  if (pathname.startsWith("/financial")) {
    return { Icon: Wallet, kicker: "Gestão Financeira", badge: "Relatórios" };
  }
  if (pathname.startsWith("/budgets")) {
    return { Icon: FileText, kicker: "Gestão Comercial", badge: "Propostas" };
  }
  return { Icon: LayoutGrid, kicker: "Painel", badge: "Ativo" };
}

export function Page({
  title,
  subtitle,
  actions,
  children,
  className,
  bannerSlot,
  kicker,
  badge,
}: PageProps) {
  const location = useLocation();
  const showHeader = Boolean(title || subtitle || actions);
  const resolvedSlot = bannerSlot || resolveTopBannerSlotFromPath(location.pathname);
  const mobileMeta = getMobileHeroMeta(location.pathname);
  const HeroIcon = mobileMeta.Icon;

  return (
    <div className={`min-h-full flex flex-col w-full min-w-0 ${className || ""}`}>
      {showHeader && (
        <>
          <header className="gm-page-hero gm-enf-hero relative overflow-hidden mb-3 md:mb-6">
            <TopBannerBackground slotId={resolvedSlot} />
            <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-5 w-full">
              <div className="gm-hero-brand-row w-full lg:w-auto min-w-0 flex-1 flex flex-row items-center gap-3 sm:gap-5 text-left pr-7 sm:pr-0">
                {/* Ícone padronizado ao lado do título em todas as janelas */}
                <div className="gm-hero-icon-box w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] rounded-[15px] sm:rounded-[18px] flex items-center justify-center shrink-0 overflow-hidden">
                  <BannerSlotIcon
                    slotId={resolvedSlot}
                    fallback={
                      <HeroIcon size={22} strokeWidth={2.1} className="sm:w-[27px] sm:h-[27px]" />
                    }
                  />
                </div>

                <div className="min-w-0 flex-1 flex flex-col items-start justify-center text-left">
                  {typeof title === "string" ? (
                    title ? (
                      <h1 className="w-full lg:w-auto flex items-center justify-start gap-2.5 text-left truncate md:whitespace-normal [text-wrap:balance]">
                        {title}
                      </h1>
                    ) : null
                  ) : (
                    title
                  )}
                  <span className="gm-hero-kicker leading-tight mt-0.5">
                    {kicker || mobileMeta.kicker}
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2">
                    <span className="gm-hero-badge-dark inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-extrabold leading-snug">
                      {badge || mobileMeta.badge}
                    </span>
                  </div>
                </div>
              </div>

              {/* Ações no desktop permanecem no topo do Hero (ocultas no mobile para nunca ficarem sobre o banner) */}
              {actions && (
                <div className="gm-hero-desktop-actions hidden md:flex w-full lg:w-auto shrink-0 flex-wrap items-center justify-start lg:justify-end gap-2 sm:gap-2.5">
                  {actions}
                </div>
              )}
            </div>
          </header>

          {/* No mobile, as ações ficam organizadas logo ABAIXO do banner superior */}
          {actions && (
            <div className="md:hidden gm-mobile-hero-actions w-full mb-4 flex flex-wrap items-center gap-2">
              {actions}
            </div>
          )}
        </>
      )}
      <div className="flex-1 min-h-0 min-w-0 flex flex-col gap-3.5 sm:gap-6 pb-4 sm:pb-6">{children}</div>
    </div>
  );
}
