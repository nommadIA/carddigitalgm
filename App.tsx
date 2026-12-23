import React, { useEffect, useState, useDeferredValue, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './store/AuthContext';
import { OfficialBrandingProvider, useOfficialBranding } from './store/OfficialBrandingContext';
import { GlobalBannersProvider } from './store/GlobalBannersContext';
import { isRenderableLogoUrl } from './lib/officialBranding';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import { MotionConfig as MotionReactConfig } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { fetchSettingsSupabase, applySettingsToDOM, AppSettings } from "./lib/settings";
import { initGlobalUiSoundListener } from "./lib/audio";
import { ensureCrystalGlassEngine } from "./lib/crystalGlassEngine";
import { invalidatePageCache } from "./lib/pageDataCache";
import ThemeSync from './components/ui/ThemeSync';
import OfflineIndicator from './components/ui/OfflineIndicator';
import PwaLifecyclePrompt from './components/ui/PwaLifecyclePrompt';
import CriticalAlarmModal from './components/notifications/CriticalAlarmModal';
import RouteBoundary from './RouteBoundary';

// Heavy secondary routes are code-split + preloaded on hover/touch/idle (with automatic retry)
import {
  lazyWithRetry,
  LazyDashboard,
  LazyBudgets,
  LazyClients,
  LazyExpenses,
  LazyMarket,
  LazyNotes,
  LazyFinancial,
  LazyBio,
  LazyPlans,
  LazyConfiguracoes,
  LazyAdminUsersManager,
  LazyAdminBannersPage,
  LazyRegister,
  LazyAdminLogin,
  LazyPixCopy,
  LazyAuthCallback,
  LazyUpdatePassword,
  LazyPublicBio,
  preloadCoreRoutesIdle,
} from './lib/routePreloader';

// Lazy-loaded shells keep initial boot ultra-light with automatic backoff retry
const loadLayout = () => import('./components/ui/Layout');
const loadDevicePinGate = () => import('./components/auth/DevicePinGate');
const Layout = lazyWithRetry(loadLayout);
const Login = lazyWithRetry(() => import('./pages/Login'));
const DevicePinGate = lazyWithRetry(loadDevicePinGate);

const PageLoader = () => (
  <div className="w-full min-h-[240px] flex items-center justify-center">
    <Loader2 size={20} className="animate-spin text-[var(--gm-primary,#FE540B)] opacity-75" />
  </div>
);

const BrandedLoader = () => {
  const { branding } = useOfficialBranding();
  const isLight =
    typeof document !== "undefined" &&
    (document.documentElement.classList.contains("light") ||
      document.documentElement.getAttribute("data-theme") === "light");
  const isMobileViewport =
    typeof window !== "undefined" && window.innerWidth < 768;
  const introLogo = isLight
    ? (isRenderableLogoUrl(branding.intro_logo_light_url)
        ? branding.intro_logo_light_url
        : isRenderableLogoUrl(branding.intro_logo_url)
          ? branding.intro_logo_url
          : null)
    : (isRenderableLogoUrl(branding.intro_logo_url) ? branding.intro_logo_url : null);

  return (
    <div
      className={`h-screen w-full flex flex-col items-center justify-center gap-4 select-none ${
        isLight ? "bg-[#F1F4F9] text-[#0F172A]" : "bg-[#0B0B0C] text-white"
      }`}
    >
      {!isMobileViewport && (
        introLogo ? (
          <img
            src={introLogo}
            alt="Logo Oficial do App"
            referrerPolicy="no-referrer"
            className="h-14 max-w-[240px] w-auto object-contain block"
          />
        ) : (
          <div className="w-12 h-12 rounded-2xl bg-[var(--gm-primary,#FE540B)] flex items-center justify-center font-black text-white text-xl">
            GM
          </div>
        )
      )}
      <div className={`flex items-center gap-2.5 text-xs font-semibold ${isLight ? "text-[#475569]" : "text-[#CBD5E1]"}`}>
        <Loader2 size={16} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
        <span>Carregando...</span>
      </div>
    </div>
  );
};

const ProtectedRoute = ({ children }: { children?: React.ReactNode }) => {
  const { user, checked } = useAuth();

  if (!checked) {
    return <BrandedLoader />;
  }

  if (!user) return <Navigate to="/login" replace />;
  return (
    <Suspense fallback={<BrandedLoader />}>
      <DevicePinGate>{children}</DevicePinGate>
    </Suspense>
  );
};

const PrivateRoutes = () => {
  const location = useLocation();
  // Concurrent deferred location: mantém a tela atual 100% viva enquanto um módulo frio carrega,
  // eliminando definitivamente telas brancas e spinners de carregamento ao trocar de aba.
  const deferredLocation = useDeferredValue(location);
  const isRoutePending =
    location.pathname !== deferredLocation.pathname ||
    location.search !== deferredLocation.search;
  const [showTopProgress, setShowTopProgress] = useState(false);

  useEffect(() => {
    if (!isRoutePending) {
      setShowTopProgress(false);
      return;
    }
    const timer = window.setTimeout(() => setShowTopProgress(true), 140);
    return () => window.clearTimeout(timer);
  }, [isRoutePending]);

  return (
    <ProtectedRoute>
      <Suspense fallback={<BrandedLoader />}>
        <Layout>
          {showTopProgress && (
            <div aria-hidden="true" className="gm-route-progress" />
          )}
          <div
            key={deferredLocation.pathname}
            className="gm-ios-screen-enter grid grid-cols-1 w-full max-w-full gap-4 sm:gap-6 box-border"
          >
            <Suspense fallback={<PageLoader />}>
              <Routes location={deferredLocation}>
                <Route path="/" element={<RouteBoundary title="Dashboard"><LazyDashboard /></RouteBoundary>} />
                <Route path="/budgets" element={<RouteBoundary title="Orçamentos"><LazyBudgets /></RouteBoundary>} />
                <Route path="/clients" element={<RouteBoundary title="Clientes"><LazyClients /></RouteBoundary>} />
                <Route path="/expenses" element={<RouteBoundary title="Despesas"><LazyExpenses /></RouteBoundary>} />
                <Route path="/market" element={<RouteBoundary title="Mercado"><LazyMarket /></RouteBoundary>} />
                <Route path="/notes" element={<RouteBoundary title="Anotações"><LazyNotes /></RouteBoundary>} />
                <Route path="/financial" element={<RouteBoundary title="Financeiro"><LazyFinancial /></RouteBoundary>} />
                <Route path="/minha-bio" element={<RouteBoundary title="Minha Bio"><LazyBio /></RouteBoundary>} />
                <Route path="/planos" element={<RouteBoundary title="Planos"><LazyPlans /></RouteBoundary>} />
                <Route path="/admin/usuarios" element={<RouteBoundary title="Gestão de Usuários"><LazyAdminUsersManager /></RouteBoundary>} />
                <Route path="/admin/banners" element={<RouteBoundary title="Editor de Banners"><LazyAdminBannersPage /></RouteBoundary>} />
                <Route path="/admin/users" element={<Navigate to="/admin/usuarios" replace />} />
                <Route path="/configuracoes" element={<RouteBoundary title="Configurações"><LazyConfiguracoes /></RouteBoundary>} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </div>
        </Layout>
      </Suspense>
    </ProtectedRoute>
  );
};

const AppRoutes = () => {
  const location = useLocation();
  const { user, checked } = useAuth();

  // Custom subdomain detection logic
  const getSubdomainTenantId = () => {
    const hostname = window.location.hostname;

    if (
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname.includes(".run.app") ||
      hostname === "carddigitalgmapp.netlify.app" ||
      hostname === "carddigitalgm.netlify.app" ||
      /(?:^|--)carddigitalgmapp\.netlify\.app$/.test(hostname) ||
      /(?:^|--)appcarddigitalgm\.netlify\.app$/.test(hostname)
    ) {
      return null;
    }

    if (hostname.endsWith(".netlify.app")) {
      return hostname.split(".")[0];
    }

    let cleanHost = hostname;
    if (cleanHost.startsWith("www.")) {
      cleanHost = cleanHost.slice(4);
    }

    const parts = cleanHost.split(".");
    return parts.length > 0 ? parts[0] : null;
  };

  const subdomainTenant = getSubdomainTenantId();

  if (!checked) {
    return <BrandedLoader />;
  }

  if (!user && !subdomainTenant && (location.pathname === '/' || location.pathname === '')) {
    return <Navigate to="/login" replace />;
  }

  const pathSegments = location.pathname.split('/').filter(Boolean);
  const firstSegment = pathSegments[0]?.toLowerCase();
  const reserved = [
    'api', 'pix', 'login', 'register', 'bio', 'auth', 'update-password',
    'budgets', 'clients', 'expenses', 'market', 'notes', 'financial',
    'minha-bio', 'configuracoes', 'dashboard', 'planos', 'admin'
  ];

  if (firstSegment && !reserved.includes(firstSegment)) {
    return (
      <AnimatePresence>
        <motion.div
          key="public-bio-direct"
          initial={{ opacity: 0.95 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.1, ease: [0.22, 1, 0.36, 1] }}
          className="w-full h-full"
        >
          <Suspense fallback={<PageLoader />}>
            <LazyPublicBio />
          </Suspense>
        </motion.div>
      </AnimatePresence>
    );
  }

  return (
    <div className="w-full min-h-full flex-1 flex flex-col">
      <Suspense fallback={<PageLoader />}>
        <Routes location={location}>
          {subdomainTenant && (
            <Route path="/" element={<LazyPublicBio />} />
          )}
          <Route path="/pix" element={<LazyPixCopy />} />
          <Route path="/login" element={<Login />} />
          <Route path="/admin" element={<Navigate to="/admin/login" replace />} />
          <Route path="/admin/login" element={<LazyAdminLogin />} />
          <Route path="/register" element={<LazyRegister />} />
          <Route path="/bio/:tenantId" element={<LazyPublicBio />} />
          <Route path="/auth/callback" element={<LazyAuthCallback />} />
          <Route path="/update-password" element={<LazyUpdatePassword />} />

          {/* Catch-all to PrivateRoutes */}
          <Route path="/*" element={<PrivateRoutes />} />
        </Routes>
      </Suspense>
    </div>
  );
};

function BootReady() {
  const { checked, user, tenantId } = useAuth();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const userId = user?.id || null;

  useEffect(() => {
    if (!checked) return;

    const rafId = requestAnimationFrame(() => window.__GM_APP_READY__?.());

    let notifTimer: ReturnType<typeof setTimeout> | null = null;

    if (!userId) {
      invalidatePageCache();
    }

    if (userId && tenantId) {
      // Pré-aquece shell em paralelo para zero cascata de carregamento
      void loadLayout().catch(() => {});
      void loadDevicePinGate().catch(() => {});

      fetchSettingsSupabase(tenantId)
        .then((s) => {
          if (s) {
            applySettingsToDOM(s);
            setSettings(s);
          }
        })
        .catch(() => {});

      // Pre-warm primary routes in browser idle time for instant navigation
      preloadCoreRoutesIdle();

      // Inicia motor unificado de notificações em 4 camadas (com pequeno atraso em DEV para não disputar banda com Layout/Dashboard)
      const startEngine = () => {
        import('./lib/notificationEngine')
          .then(({ startNotificationEngine }) =>
            startNotificationEngine({ userId, tenantId, userEmail: user?.email || null })
          )
          .catch((err) => {
            console.warn("[NotificationEngine] Setup skipped:", err?.message || err);
          });
      };

      if (import.meta.env.DEV) {
        notifTimer = setTimeout(startEngine, 1400);
      } else {
        startEngine();
      }
    }

    return () => {
      cancelAnimationFrame(rafId);
      if (notifTimer) clearTimeout(notifTimer);
    };
  }, [checked, userId, tenantId, user?.email]);

  return (
    <>
      <ThemeSync prefs={settings || undefined} />
      <CriticalAlarmModal />
    </>
  );
}

export default function App() {
  useEffect(() => {
    ensureCrystalGlassEngine();
    const cleanup = initGlobalUiSoundListener();
    const rafId = requestAnimationFrame(() => window.__GM_APP_READY__?.());
    return () => {
      cancelAnimationFrame(rafId);
      cleanup();
    };
  }, []);

  return (
    <MotionConfig reducedMotion="never">
      <MotionReactConfig reducedMotion="never">
        <OfficialBrandingProvider>
          <AuthProvider>
            <GlobalBannersProvider>
              <BootReady />
              <OfflineIndicator />
              <div className="min-h-screen w-full max-w-full overflow-x-clip">
                <Router>
                  <AppRoutes />
                  <PwaLifecyclePrompt />
                </Router>
              </div>
            </GlobalBannersProvider>
          </AuthProvider>
        </OfficialBrandingProvider>
      </MotionReactConfig>
    </MotionConfig>
  );
}