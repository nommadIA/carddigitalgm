import React, { useEffect, useRef } from "react";
import { ShieldCheck, Lock } from "lucide-react";
import { useOfficialBranding } from "../../store/OfficialBrandingContext";
import { DEFAULT_OFFICIAL_APP_LOGO, isRenderableLogoUrl } from "../../lib/officialBranding";
import { ensureCrystalGlassEngine } from "../../lib/crystalGlassEngine";

interface OfficialFooterBarProps {
  /** Offset left on desktop to align beside the collapsible sidebar */
  sidebarWidth?: number;
  /** 'workspace' renders fixed at desktop bottom; 'auth' sits at auth viewport bottom; 'inline' sits fixed at the end of page content (e.g., Dashboard mobile) */
  variant?: "workspace" | "auth" | "inline";
  /** Extra classes for inline placement */
  className?: string;
}

export const OfficialFooterBar: React.FC<OfficialFooterBarProps> = ({
  sidebarWidth = 0,
  variant = "workspace",
  className = "",
}) => {
  const { branding, resolvedLogos } = useOfficialBranding();
  const barRef = useRef<HTMLDivElement | null>(null);
  const customFooterLogo = resolvedLogos.footerLogo;
  const fallbackIcon = isRenderableLogoUrl(branding.favicon_url)
    ? branding.favicon_url!
    : DEFAULT_OFFICIAL_APP_LOGO;

  useEffect(() => {
    ensureCrystalGlassEngine();
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = barRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    el.style.setProperty("--cg-sheen-x", `${pct.toFixed(1)}%`);
  };

  const handlePointerLeave = () => {
    const el = barRef.current;
    if (!el) return;
    el.style.setProperty("--cg-sheen-x", "50%");
  };

  const contentInner = (
    <div
      ref={barRef}
      data-glass="bar"
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={
        variant === "inline"
          ? "gm-crystal-footer-bar gm-crystal-footer-bar--inline w-full min-h-[48px] px-4 sm:px-5 py-2.5 rounded-[18px] flex items-center justify-center sm:justify-between gap-3"
          : "gm-crystal-footer-bar w-full h-10 md:h-[42px] px-4 sm:px-5 rounded-full flex items-center justify-between gap-3"
      }
    >
      {/* Brilho especular dinâmico CRYSTAL Liquid Glass */}
      <span aria-hidden="true" className="gm-crystal-footer-sheen" />

      {/* Esquerda: Selos de segurança verificados */}
      <div
        className={`${
          variant === "inline" ? "hidden sm:flex" : "flex"
        } relative z-[2] items-center gap-2 sm:gap-2.5 min-w-0 text-[11.5px] sm:text-[12px] font-medium gm-crystal-footer-primary tracking-[-0.008em]`}
      >
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 font-semibold">
          <ShieldCheck
            size={14}
            strokeWidth={2.2}
            className="text-[var(--gm-primary,#FE540B)] shrink-0"
          />
          <span>App Seguro Verificado</span>
        </span>

        <span
          aria-hidden="true"
          className="hidden sm:inline-block gm-crystal-footer-dot select-none"
        >
          ·
        </span>

        <span className="hidden sm:inline-flex items-center gap-1.5 gm-crystal-footer-secondary whitespace-nowrap truncate">
          <Lock
            size={12.5}
            strokeWidth={2.1}
            className="text-[var(--gm-primary,#FE540B)]/90 shrink-0"
          />
          <span className="truncate">Dados Criptografados · Nuvem Protegida</span>
        </span>
      </div>

      {/* Direita (ou centralizado no inline mobile): Desenvolvido por + Logo Oficial */}
      <div className="relative z-[2] flex items-center gap-2 sm:gap-2.5 shrink-0">
        <span
          className={`text-[11.5px] sm:text-[12px] font-medium gm-crystal-footer-secondary whitespace-nowrap leading-none tracking-[-0.005em] ${
            variant === "inline" ? "inline" : "hidden sm:inline"
          }`}
        >
          Desenvolvido por
        </span>
        {variant !== "inline" && (
          <span className="text-[11px] font-medium gm-crystal-footer-secondary whitespace-nowrap sm:hidden leading-none">
            Por
          </span>
        )}

        {customFooterLogo ? (
          <div className="flex items-center justify-end shrink-0">
            <img
              src={customFooterLogo}
              alt="CardDigital GM"
              referrerPolicy="no-referrer"
              className="gm-footer-logo-img object-contain object-right block shrink-0"
            />
          </div>
        ) : (
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-[18px] h-[18px] rounded-[5px] bg-white/[0.10] border border-white/[0.18] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src={fallbackIcon}
                alt="CardDigital GM"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain block"
              />
            </span>
            <span className="text-[12.5px] font-bold tracking-[-0.02em] leading-none whitespace-nowrap flex items-center gap-0.5">
              <span className="gm-crystal-footer-primary">Card</span>
              <span className="text-[var(--gm-primary,#FE540B)] font-extrabold">Digital</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );

  if (variant === "inline") {
    return (
      <footer
        aria-label="Segurança e créditos do aplicativo"
        className={`w-full select-none ${className}`}
      >
        {contentInner}
      </footer>
    );
  }

  const isWorkspace = variant === "workspace";

  return (
    <footer
      aria-label="Segurança e créditos do aplicativo"
      style={
        isWorkspace && sidebarWidth > 0
          ? ({ "--gm-footer-left": `${sidebarWidth}px` } as React.CSSProperties)
          : undefined
      }
      className={
        isWorkspace
          ? `hidden md:block fixed z-[75] left-0 right-0 md:left-[var(--gm-footer-left,0px)] md:bottom-3 px-3 sm:px-5 lg:px-10 xl:px-12 pointer-events-none select-none transition-[left] duration-200 ${className}`
          : `fixed z-[75] left-0 right-0 bottom-2.5 sm:bottom-3 px-3 sm:px-6 pointer-events-none select-none ${className}`
      }
    >
      <div className="w-full max-w-[1440px] min-[1441px]:max-w-[1536px] mx-auto pointer-events-auto">
        {contentInner}
      </div>
    </footer>
  );
};

export default OfficialFooterBar;
