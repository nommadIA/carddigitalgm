import { lazy } from "react";

type LoaderFn = () => Promise<{ default: React.ComponentType<any> }>;

const routeLoaders: Record<string, LoaderFn> = {
  "/budgets": () => import("../pages/Budgets"),
  "/clients": () => import("../pages/Clients"),
  "/expenses": () => import("../pages/Expenses"),
  "/market": () => import("../pages/Market"),
  "/notes": () => import("../pages/Notes"),
  "/financial": () => import("../pages/Financial"),
  "/minha-bio": () => import("../pages/Bio"),
  "/planos": () => import("../pages/Plans"),
  "/configuracoes": () => import("../pages/Configuracoes"),
  "/admin/usuarios": () => import("../pages/AdminUsersManager"),
  "/admin/banners": () => import("../pages/AdminBannersPage"),
  "/register": () => import("../pages/Register"),
  "/admin/login": () => import("../pages/AdminLogin"),
  "/pix": () => import("../pages/PixCopy"),
  "/auth/callback": () => import("../pages/AuthCallback"),
  "/update-password": () => import("../pages/UpdatePassword"),
  "/public-bio": () => import("../pages/PublicBio"),
};

const preloadedSet = new Set<string>();

/**
 * Triggers chunk download on hover, focus, or touchStart so navigation feels instant (0ms).
 */
export function preloadRoute(path: string): void {
  const normalized = path === "/" ? "/" : `/${path.replace(/^\/+/, "")}`;
  const loader = routeLoaders[normalized];
  if (!loader || preloadedSet.has(normalized)) return;
  preloadedSet.add(normalized);
  void loader().catch(() => {
    preloadedSet.delete(normalized);
  });
}

let idlePreloadStarted = false;

/**
 * Gently warms core workspace route chunks during browser idle time after initial paint.
 */
export function preloadCoreRoutesIdle(): void {
  if (idlePreloadStarted || typeof window === "undefined") return;
  idlePreloadStarted = true;

  const coreRoutes = [
    "/budgets",
    "/clients",
    "/financial",
    "/configuracoes",
    "/expenses",
    "/market",
    "/notes",
    "/planos",
    "/minha-bio",
    "/admin/usuarios",
    "/admin/banners",
  ];

  let idx = 0;
  const scheduleNext = () => {
    if (idx >= coreRoutes.length) return;
    const nextPath = coreRoutes[idx++];
    const run = () => {
      preloadRoute(nextPath);
      window.setTimeout(scheduleNext, 60);
    };

    const idleCb = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof idleCb === "function") {
      idleCb(run, { timeout: 650 });
    } else {
      globalThis.setTimeout(run, 80);
    }
  };

  window.setTimeout(scheduleNext, 180);
}

export const LazyBudgets = lazy(routeLoaders["/budgets"]);
export const LazyClients = lazy(routeLoaders["/clients"]);
export const LazyExpenses = lazy(routeLoaders["/expenses"]);
export const LazyMarket = lazy(routeLoaders["/market"]);
export const LazyNotes = lazy(routeLoaders["/notes"]);
export const LazyFinancial = lazy(routeLoaders["/financial"]);
export const LazyBio = lazy(routeLoaders["/minha-bio"]);
export const LazyPlans = lazy(routeLoaders["/planos"]);
export const LazyConfiguracoes = lazy(routeLoaders["/configuracoes"]);
export const LazyAdminUsersManager = lazy(routeLoaders["/admin/usuarios"]);
export const LazyAdminBannersPage = lazy(routeLoaders["/admin/banners"]);
export const LazyRegister = lazy(routeLoaders["/register"]);
export const LazyAdminLogin = lazy(routeLoaders["/admin/login"]);
export const LazyPixCopy = lazy(routeLoaders["/pix"]);
export const LazyAuthCallback = lazy(routeLoaders["/auth/callback"]);
export const LazyUpdatePassword = lazy(routeLoaders["/update-password"]);
export const LazyPublicBio = lazy(routeLoaders["/public-bio"]);
