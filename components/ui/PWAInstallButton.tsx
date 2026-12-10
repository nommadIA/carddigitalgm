import React, { useState } from "react";
import { createPortal } from "react-dom";
import { Download, Share, PlusSquare, X, Smartphone } from "lucide-react";
import { usePWAInstall } from "../../hooks/usePWAInstall";

interface PWAInstallButtonProps {
  /** 'header-icon' para barra superior mobile; 'dock-icon' para barra lateral desktop; 'pill' para botão completo */
  variant?: "header-icon" | "dock-icon" | "pill";
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = "pill",
  className = "",
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Já está rodando instalado como PWA standalone ou APK
  if (isInstalled) {
    return null;
  }

  // Exibe quando o navegador suporta instalação nativa OU no iOS Safari
  if (!isInstallable && !isIOS) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const iosModal =
    showIOSGuide && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[1000005] flex items-center justify-center p-4 bg-black/75"
            style={{
              paddingTop: "max(16px, env(safe-area-inset-top, 0px))",
              paddingBottom: "max(16px, env(safe-area-inset-bottom, 0px))",
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Instalar aplicativo no iPhone ou iPad"
              className="gm-modal w-full max-w-sm p-5 text-[#F5F5F7] flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-[12px] bg-white/[0.08] border border-white/[0.12] flex items-center justify-center text-[var(--gm-primary,#FE540B)]">
                    <Smartphone size={18} strokeWidth={2} />
                  </div>
                  <div>
                    <h3 className="text-[16px] font-bold tracking-[-0.02em] text-white leading-tight">
                      Instalar no iOS
                    </h3>
                    <p className="text-[12px] text-[#A1A1A6]">
                      Acesso em tela cheia sem barra do Safari
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar"
                  className="w-8 h-8 rounded-full bg-white/[0.08] hover:bg-white/[0.14] flex items-center justify-center text-[#A1A1A6] hover:text-white cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <ol className="space-y-2.5 text-[13.5px] text-[#D4D4D8] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-white/[0.08] text-white text-[12px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    1
                  </span>
                  <span>
                    Toque no botão{" "}
                    <strong className="text-white inline-flex items-center gap-1">
                      Compartilhar <Share size={13} className="inline text-[var(--gm-primary,#FE540B)]" />
                    </strong>{" "}
                    na barra inferior do Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-white/[0.08] text-white text-[12px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    2
                  </span>
                  <span>
                    Role e toque em{" "}
                    <strong className="text-white inline-flex items-center gap-1">
                      Adicionar à Tela de Início <PlusSquare size={13} className="inline text-[var(--gm-primary,#FE540B)]" />
                    </strong>
                    .
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-6 h-6 rounded-full bg-white/[0.08] text-white text-[12px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                    3
                  </span>
                  <span>
                    Toque em <strong className="text-white">Adicionar</strong> para instalar o app.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="forge-btn forge-btn--primary w-full py-2.5 text-sm font-semibold text-white cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>,
          document.body
        )
      : null;

  if (variant === "header-icon") {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          title={isIOS ? "Instalar no iPhone / iPad" : "Instalar Aplicativo"}
          aria-label={isIOS ? "Instalar no iPhone / iPad" : "Instalar Aplicativo"}
          className={`gm-mobile-header-btn w-9 h-9 min-w-[36px] min-h-[36px] rounded-[6px] flex items-center justify-center bg-transparent hover:bg-transparent border-0 !text-white hover:opacity-80 active:scale-90 transition-[opacity,transform] duration-100 cursor-pointer shrink-0 ${className}`}
        >
          <Download size={18} strokeWidth={2} className="text-current shrink-0" />
        </button>
        {iosModal}
      </>
    );
  }

  if (variant === "dock-icon") {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          title={isIOS ? "Instalar no iOS" : "Instalar App (PWA)"}
          aria-label={isIOS ? "Instalar no iOS" : "Instalar App (PWA)"}
          className={`sb-dock-btn ${className}`}
        >
          <Download size={16} />
        </button>
        {iosModal}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className={`forge-btn forge-btn--primary inline-flex items-center justify-center gap-2 px-4 py-2 text-xs sm:text-sm font-semibold text-white rounded-full cursor-pointer active:scale-95 ${className}`}
      >
        <Download size={15} strokeWidth={2.2} />
        <span>{isIOS ? "Instalar no iOS" : "Instalar App"}</span>
      </button>
      {iosModal}
    </>
  );
};

export default PWAInstallButton;
