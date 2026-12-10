import React from "react";
import { ShieldCheck, Lock } from "lucide-react";
import { useOfficialBranding } from "../../store/OfficialBrandingContext";
import { DEFAULT_OFFICIAL_APP_LOGO, isRenderableLogoUrl } from "../../lib/officialBranding";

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
  const customFooterLogo = resolvedLogos.footerLogo;
  const fallbackIcon = isRenderableLogoUrl(branding.favicon_url)
    ? branding.favicon_url!
    : DEFAULT_OFFICIAL_APP_LOGO;

  const contentInner = (
    <div
      className={
        variant === "inline"
          ? "gm-liquid-glass-surface liquid-glass w-full min-h-[48px] px-4 sm:px-5 py-2.5 rounded-[18px] flex items-center justify-center sm:justify-between gap-3"
          : "gm-liquid-glass-surface liquid-glass w-full h-9 md:h-10 px-4 sm:px-5 rounded-full flex items-center justify-between gap-3"
      }
    >
      {/* Esquerda: Selos de segurança verificados */}
      <div
        className={`${
          variant === "inline" ? "hidden sm:flex" : "flex"
        } items-center gap-2 sm:gap-2.5 min-w-0 text-[11.36px] sm:text-[12px] font-medium text-[var(--color-text-primary,#f1f7f5)] tracking-[-0.008em]`}
      >
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
          <ShieldCheck size={14} strokeWidth={2} className="text-[var(--color-text-inverse,#c4f5ec)] shrink-0" />
          <span>App Seguro Verificado</span>
        </span>

        <span
          aria-hidden="true"
          className="hidden sm:inline-block text-white/25 select-none"
        >
          ·
        </span>

        <span className="hidden sm:inline-flex items-center gap-1.5 text-[var(--color-text-secondary,#a2bfb7)] whitespace-nowrap truncate">
          <Lock size={12.5} strokeWidth={2} className="text-[var(--color-text-inverse,#c4f5ec)]/85 shrink-0" />
          <span className="truncate">Dados Criptografados · Nuvem Protegida</span>
        </span>
      </div>

      {/* Direita (ou centralizado no inline mobile): Desenvolvido por + Logo Oficial */}
      <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
        <span
          className={`text-[11.5px] sm:text-[12px] font-medium text-[var(--color-text-secondary,#a2bfb7)] whitespace-nowrap leading-none tracking-[-0.005em] ${
            variant === "inline" ? "inline" : "hidden sm:inline"
          }`}
        >
          Desenvolvido por
        </span>
        {variant !== "inline" && (
          <span className="text-[11px] font-medium text-[var(--color-text-secondary,#a2bfb7)] whitespace-nowrap sm:hidden leading-none">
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
            <span className="w-[18px] h-[18px] rounded-[5px] bg-white/[0.08] border border-[var(--color-border-default)] overflow-hidden flex items-center justify-center shrink-0">
              <img
                src={fallbackIcon}
                alt="CardDigital GM"
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain block"
              />
            </span>
            <span className="text-[12.5px] font-bold tracking-[-0.02em] leading-none whitespace-nowrap flex items-center gap-0.5">
              <span className="text-[var(--color-text-tertiary,#f2faf6)]">Card</span>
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
