import React, { useEffect, useState, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Download, RefreshCw, Share, PlusSquare, X, Sparkles, Loader2 } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

declare global {
  interface Window {
    __GM_DEFERRED_INSTALL_PROMPT__?: BeforeInstallPromptEvent | null;
  }
}

const RESERVED_APP_SEGMENTS = new Set([
  "",
  "login",
  "register",
  "auth",
  "update-password",
  "budgets",
  "clients",
  "expenses",
  "market",
  "notes",
  "financial",
  "minha-bio",
  "configuracoes",
  "dashboard",
  "planos",
  "admin",
]);

const INSTALL_DISMISS_KEY = "gm_pwa_install_dismissed_session_v1";
const UPDATE_CHECK_INTERVAL_MS = 3 * 60 * 1000;

function getCurrentBundleSrc(): string | null {
  if (typeof document === "undefined") return null;
  const scripts = Array.from(document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'));
  const entry = scripts.find((s) => /\/assets\/index-[^"']+\.js/i.test(s.getAttribute("src") || ""));
  return entry ? entry.getAttribute("src") : null;
}

export default function PwaLifecyclePrompt() {
  const location = useLocation();
  const [mounted, setMounted] = useState(false);

  // Estado de atualização (Service Worker waiting ou novo bundle de produção)
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [isApplyingUpdate, setIsApplyingUpdate] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);

  // Estado de instalação PWA (Android/Desktop beforeinstallprompt + iOS Safari)
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(true);
  const [isIOS, setIsIOS] = useState(false);
  const [installDismissed, setInstallDismissed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);

  const initialBundleRef = useRef<string | null>(null);
  const reloadingRef = useRef(false);
  const applyingUpdateRef = useRef(false);

  // Oculta em páginas públicas de cartão bio / pix para visitantes externos
  const firstSegment = (location.pathname || "/").split("/").filter(Boolean)[0]?.toLowerCase() || "";
  const isPublicVisitorPage =
    firstSegment === "bio" ||
    firstSegment === "pix" ||
    (firstSegment !== "" && !RESERVED_APP_SEGMENTS.has(firstSegment));

  const checkForUpdateNow = useCallback(async () => {
    try {
      // 1. Verifica Service Worker registrado
      if ("serviceWorker" in navigator) {
        const reg =
          (await navigator.serviceWorker.getRegistration("/")) ||
          (await navigator.serviceWorker.getRegistration());
        if (reg) {
          if (reg.waiting) {
            waitingWorkerRef.current = reg.waiting;
            setUpdateAvailable(true);
            setUpdateDismissed(false);
            return;
          }
          await reg.update().catch(() => {});
          if (reg.waiting) {
            waitingWorkerRef.current = reg.waiting;
            setUpdateAvailable(true);
            setUpdateDismissed(false);
            return;
          }
        }
      }

      // 2. Verifica novo bundle em produção (compara hash /assets/index-*.js do servidor com o ativo)
      const currentSrc = initialBundleRef.current || getCurrentBundleSrc();
      if (!currentSrc) return;
      initialBundleRef.current = currentSrc;

      const res = await fetch(`/index.html?vcheck=${Date.now()}`, {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) return;
      const html = await res.text();
      const match = html.match(/src=["'](\/assets\/index-[^"']+\.js)["']/i);
      if (match && match[1] && match[1] !== currentSrc) {
        setUpdateAvailable(true);
        setUpdateDismissed(false);
      }
    } catch {
      // Falha silenciosa offline
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    initialBundleRef.current = getCurrentBundleSrc();

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice = /iphone|ipad|ipod/.test(ua) && !/crios|fxios/.test(ua);
    setIsIOS(iosDevice);

    try {
      if (sessionStorage.getItem(INSTALL_DISMISS_KEY) === "1") {
        setInstallDismissed(true);
      }
    } catch {
      // ignore storage errors
    }

    // Recupera prompt capturado antes do mount do React (index.html)
    if (window.__GM_DEFERRED_INSTALL_PROMPT__) {
      setDeferredPrompt(window.__GM_DEFERRED_INSTALL_PROMPT__);
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      const promptEvt = e as BeforeInstallPromptEvent;
      window.__GM_DEFERRED_INSTALL_PROMPT__ = promptEvt;
      setDeferredPrompt(promptEvt);
    };

    const onEarlyCapture = () => {
      if (window.__GM_DEFERRED_INSTALL_PROMPT__) {
        setDeferredPrompt(window.__GM_DEFERRED_INSTALL_PROMPT__);
      }
    };

    const onAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      window.__GM_DEFERRED_INSTALL_PROMPT__ = null;
      setShowIOSGuide(false);
    };

    const onManualCheck = () => {
      void checkForUpdateNow();
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("gm:pwa-install-available", onEarlyCapture);
    window.addEventListener("appinstalled", onAppInstalled);
    window.addEventListener("gm:check-pwa-update", onManualCheck);

    // Registro e escuta de atualizações do Service Worker (desabilitado no proxy temporário ais-dev-*)
    let swCleanup: (() => void) | undefined;
    const isAiStudioDevPreview =
      typeof window !== "undefined" && window.location.hostname.startsWith("ais-dev-");
    if ("serviceWorker" in navigator && !isAiStudioDevPreview) {
      const handleControllerChange = () => {
        if (reloadingRef.current) return;
        if (waitingWorkerRef.current || applyingUpdateRef.current) {
          reloadingRef.current = true;
          window.location.reload();
        }
      };
      navigator.serviceWorker.addEventListener("controllerchange", handleControllerChange);

      const attachRegistration = (reg: ServiceWorkerRegistration) => {
        if (reg.waiting) {
          waitingWorkerRef.current = reg.waiting;
          setUpdateAvailable(true);
        }
        const onUpdateFound = () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              waitingWorkerRef.current = reg.waiting || installing;
              setUpdateAvailable(true);
              setUpdateDismissed(false);
            }
          });
        };
        reg.addEventListener("updatefound", onUpdateFound);
        swCleanup = () => {
          reg.removeEventListener("updatefound", onUpdateFound);
          navigator.serviceWorker.removeEventListener("controllerchange", handleControllerChange);
        };
      };

      navigator.serviceWorker
        .getRegistration("/")
        .then(
          (existing) =>
            existing || navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
        )
        .then((reg) => {
          if (reg) attachRegistration(reg);
        })
        .catch(() => {});
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void checkForUpdateNow();
      }
    };
    const onOnline = () => {
      void checkForUpdateNow();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);

    const initialTimer = window.setTimeout(() => {
      void checkForUpdateNow();
    }, 6000);
    const intervalId = window.setInterval(() => {
      void checkForUpdateNow();
    }, UPDATE_CHECK_INTERVAL_MS);

    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("gm:pwa-install-available", onEarlyCapture);
      window.removeEventListener("appinstalled", onAppInstalled);
      window.removeEventListener("gm:check-pwa-update", onManualCheck);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      swCleanup?.();
    };
  }, [checkForUpdateNow]);

  const handleApplyUpdate = async () => {
    if (applyingUpdateRef.current) return;
    applyingUpdateRef.current = true;
    setIsApplyingUpdate(true);

    try {
      // Limpa apenas caches estáticos antigos, preservando reminders-cache intacto
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k !== "reminders-cache")
            .map((k) => caches.delete(k).catch(() => false))
        );
      }

      if (waitingWorkerRef.current) {
        waitingWorkerRef.current.postMessage({ type: "SKIP_WAITING" });
        // Fallback seguro caso controllerchange demore
        window.setTimeout(() => {
          if (!reloadingRef.current) {
            reloadingRef.current = true;
            window.location.reload();
          }
        }, 1200);
        return;
      }

      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration("/");
        if (reg?.waiting) {
          waitingWorkerRef.current = reg.waiting;
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
          window.setTimeout(() => {
            if (!reloadingRef.current) {
              reloadingRef.current = true;
              window.location.reload();
            }
          }, 1200);
          return;
        }
      }
    } catch {
      // Segue para reload direto
    }

    reloadingRef.current = true;
    window.location.reload();
  };

  const handleInstall = async () => {
    if (isInstalling) return;
    if (deferredPrompt) {
      setIsInstalling(true);
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === "accepted") {
          setIsInstalled(true);
          setDeferredPrompt(null);
          window.__GM_DEFERRED_INSTALL_PROMPT__ = null;
        }
      } catch {
        // Usuário cancelou ou navegador bloqueou
      } finally {
        setIsInstalling(false);
      }
      return;
    }

    if (isIOS) {
      setShowIOSGuide((prev) => !prev);
    }
  };

  const handleDismiss = () => {
    if (updateAvailable && !updateDismissed) {
      setUpdateDismissed(true);
      return;
    }
    setInstallDismissed(true);
    setShowIOSGuide(false);
    try {
      sessionStorage.setItem(INSTALL_DISMISS_KEY, "1");
    } catch {
      // ignore
    }
  };

  if (!mounted || isPublicVisitorPage) return null;

  const shouldShowUpdate = updateAvailable && !updateDismissed;
  const canInstallNow = !isInstalled && !installDismissed && (Boolean(deferredPrompt) || isIOS);
  const mode: "update" | "install" | null = shouldShowUpdate
    ? "update"
    : canInstallNow
      ? "install"
      : null;

  if (!mode) return null;

  const content = (
    <AnimatePresence>
      <motion.div
        key={`pwa-glass-${mode}`}
        role="status"
        aria-live="polite"
        aria-label={mode === "update" ? "Nova atualização disponível" : "Instalar aplicativo"}
        initial={{ opacity: 0, y: -22, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -18, scale: 0.96 }}
        transition={{ type: "spring", stiffness: 460, damping: 32, mass: 0.65 }}
        className="gm-pwa-floating-host"
      >
        <div className="gm-pwa-glass-card liquid-glass p-4 flex flex-col gap-3">
          {/* Topo: ícone + título + fechar */}
          <div className="relative z-10 flex items-start gap-3">
            <div className="gm-pwa-icon-orb w-11 h-11 rounded-[15px] shrink-0 overflow-hidden flex items-center justify-center">
              {mode === "update" ? (
                <Sparkles
                  size={20}
                  strokeWidth={2.2}
                  style={{ color: "var(--gm-primary, #FE540B)" }}
                />
              ) : (
                <img
                  src="/icon-192.png"
                  alt="CardDigital GM"
                  className="w-full h-full object-cover"
                />
              )}
            </div>

            <div className="min-w-0 flex-1 pr-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="gm-pwa-title text-[14.5px] font-extrabold tracking-[-0.02em] leading-tight text-white">
                  {mode === "update"
                    ? "Nova atualização disponível"
                    : "Instalar CardDigital GM"}
                </h3>
                {mode === "update" && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-[var(--gm-primary,#FE540B)]/20 border border-[var(--gm-primary,#FE540B)]/45 text-[var(--gm-primary,#FE540B)]">
                    Nova versão
                  </span>
                )}
              </div>
              <p className="gm-pwa-desc text-[12px] leading-snug text-white/85 mt-1">
                {mode === "update"
                  ? "Uma nova versão com melhorias e correções está pronta para baixar agora."
                  : isIOS && !deferredPrompt
                    ? "Adicione o app à tela inicial do iPhone para abrir em tela cheia com fluidez nativa."
                    : "Baixe o aplicativo para acesso rápido em tela cheia, modo offline e notificações."}
              </p>
            </div>

            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Fechar aviso"
              className="gm-pwa-close w-7 h-7 rounded-full bg-white/12 hover:bg-white/22 text-white/85 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <X size={14} strokeWidth={2.4} />
            </button>
          </div>

          {/* Guia rápido visual para iOS Safari quando expandido */}
          {mode === "install" && isIOS && !deferredPrompt && showIOSGuide && (
            <div className="relative z-10 rounded-[14px] bg-white/10 border border-white/18 px-3 py-2.5 text-[12px] leading-relaxed space-y-1.5">
              <div className="flex items-center gap-2 font-semibold">
                <Share size={14} style={{ color: "var(--gm-primary, #FE540B)" }} className="shrink-0" />
                <span>1. Toque no botão <strong>Compartilhar</strong> na barra do Safari.</span>
              </div>
              <div className="flex items-center gap-2 font-semibold">
                <PlusSquare size={14} style={{ color: "var(--gm-primary, #FE540B)" }} className="shrink-0" />
                <span>2. Escolha <strong>Adicionar à Tela de Início</strong> e confirme.</span>
              </div>
            </div>
          )}

          {/* Ações */}
          <div className="relative z-10 flex items-center gap-2 pt-0.5">
            {mode === "update" ? (
              <button
                type="button"
                onClick={handleApplyUpdate}
                disabled={isApplyingUpdate}
                className="flex-1 h-10 px-4 rounded-full font-extrabold text-[12.5px] tracking-[-0.01em] text-white flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97] transition-transform disabled:opacity-75"
                style={{
                  background: "var(--gm-primary, #FE540B)",
                  boxShadow: "0 8px 20px -6px rgba(var(--gm-primary-rgb, 254, 84, 11), 0.65)",
                }}
              >
                {isApplyingUpdate ? (
                  <>
                    <Loader2 size={15} className="animate-spin shrink-0" />
                    <span>Baixando atualização...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw size={15} strokeWidth={2.4} className="shrink-0" />
                    <span>Baixar atualização</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleInstall}
                disabled={isInstalling}
                className="flex-1 h-10 px-4 rounded-full font-extrabold text-[12.5px] tracking-[-0.01em] text-white flex items-center justify-center gap-2 cursor-pointer active:scale-[0.97] transition-transform disabled:opacity-75"
                style={{
                  background: "var(--gm-primary, #FE540B)",
                  boxShadow: "0 8px 20px -6px rgba(var(--gm-primary-rgb, 254, 84, 11), 0.65)",
                }}
              >
                {isInstalling ? (
                  <>
                    <Loader2 size={15} className="animate-spin shrink-0" />
                    <span>Preparando...</span>
                  </>
                ) : (
                  <>
                    <Download size={15} strokeWidth={2.4} className="shrink-0" />
                    <span>
                      {isIOS && !deferredPrompt
                        ? showIOSGuide
                          ? "Ocultar passo a passo"
                          : "Baixar no iPhone"
                        : "Baixar e atualizar"}
                    </span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleDismiss}
              className="gm-pwa-secondary-btn h-10 px-3.5 rounded-full text-[12px] font-bold text-white/90 bg-white/12 hover:bg-white/20 border border-white/22 transition-colors cursor-pointer shrink-0"
            >
              Depois
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );

  return createPortal(content, document.body);
}
