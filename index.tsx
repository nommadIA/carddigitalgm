// ✅ Fallback seguro (SOMENTE ANON) p/ ambientes que não carregam .env (Google Labs)
(window as any).__SUPABASE__ = {
  url: "https://hbvqfpqnuzvzcvhnickt.supabase.co",
  anonKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhidnFmcHFudXp2emN2aG5pY2t0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk5OTMxMTYsImV4cCI6MjA4NTU2OTExNn0.xftLYM7LyvJcLfN56G394hqdWJXF7-wCvc10yWVO8D8",
};
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import "./index.css"; // Ensure CSS is imported
import { applySettingsToDOM, readSettingsLocal, DEFAULT_SETTINGS } from "./lib/settings";

declare global {
  interface Window {
    __GM_APP_READY__?: () => void;
    __GM_SPLASH_STATUS__?: (text: string) => void;
    __GM_SPLASH_SET_USER__?: (name?: string, avatarUrl?: string) => void;
    loginWithGoogleGM?: () => Promise<void>;
  }
}

function bootReal() {
  // Aplica cache local ou DEFAULT_SETTINGS oficial imediatamente sem bloquear ou duplicar chamadas de rede
  try {
    const cached = readSettingsLocal();
    if (cached) {
      applySettingsToDOM(cached);
    } else {
      applySettingsToDOM(DEFAULT_SETTINGS, false);
    }
  } catch (err) {
    console.warn("Boot local cache read skipped:", err);
  }
}

// Inicia o boot instantâneo antes da montagem do React
bootReal();

// Registro canônico único do Service Worker (/sw.js) — ativo em produção (Netlify/PWA) e localhost;
// ignorado no proxy temporário ais-dev-* do AI Studio para evitar conflitos de cache em dev
const isAiStudioDevPreview =
  typeof window !== "undefined" && window.location.hostname.startsWith("ais-dev-");

if ("serviceWorker" in navigator && !isAiStudioDevPreview) {
  window.addEventListener("load", () => {
    try {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .then((reg) => {
          if (!import.meta.env.DEV) {
            reg.update().catch(() => {});
            if (reg.active) {
              reg.active.postMessage({ type: "START_BACKGROUND_SYNC" });
            }
          }
        })
        .catch((err) => {
          console.warn("ServiceWorker registration skipped:", err?.message || err);
        });
    } catch (err) {
      console.warn("ServiceWorker init error:", err);
    }

    // Navegação limpa via History API quando o usuário toca em uma notificação
    navigator.serviceWorker.addEventListener("message", (event) => {
      const data = event.data;
      if (data && data.type === "NAVIGATE" && typeof data.url === "string" && data.url.trim()) {
        const clean = data.url.replace(/^\/#/, "");
        const target = clean.startsWith("/") ? clean : `/${clean}`;
        if (window.location.pathname !== target) {
          window.history.pushState({}, "", target);
          window.dispatchEvent(new PopStateEvent("popstate"));
        }
      }
    });
  });
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Erro inesperado ao carregar o app." };
  }

  componentDidCatch(error: Error) {
    console.error("[CardDigital GM] Root error:", error);
    try {
      window.__GM_APP_READY__?.();
      const msg = String(error?.message || "");
      if (
        (msg.includes("dynamically imported module") || msg.includes("Importing a module script failed")) &&
        !sessionStorage.getItem("gm_chunk_retry_once")
      ) {
        sessionStorage.setItem("gm_chunk_retry_once", "1");
        setTimeout(() => window.location.reload(), 1200);
      }
    } catch {}
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex flex-col items-center justify-center bg-[#09090B] text-white px-6 text-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FE540B] flex items-center justify-center font-black text-white text-xl">
            GM
          </div>
          <h1 className="text-lg font-bold">Não foi possível exibir esta tela</h1>
          <p className="text-sm text-zinc-400 max-w-md">{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-full bg-[#FE540B] text-white text-sm font-semibold cursor-pointer hover:opacity-90 transition"
          >
            Recarregar aplicativo
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>
);
