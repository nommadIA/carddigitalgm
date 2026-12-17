import React, { lazy } from "react";

type LoaderFn<T extends React.ComponentType<any> = React.ComponentType<any>> = () => Promise<{
  default: T;
}>;

/**
 * Wraps React.lazy with automatic exponential-backoff retry so transient network drops
 * or AI Studio preview proxy 429 rate-limit bursts never crash with
 * "Failed to fetch dynamically imported module".
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: LoaderFn<T>,
  retries = 4
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const delays = [500, 1200, 2400, 3800];
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await loader();
      } catch (err) {
        lastError = err;
        if (attempt < retries) {
          const waitMs = delays[Math.min(attempt, delays.length - 1)];
          await new Promise((resolve) => setTimeout(resolve, waitMs));
        }
      }
    }
    throw lastError;
  });
}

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
 * Gently warms the top workspace route chunks during true browser idle time after initial paint,
 * avoiding CPU/bandwidth contention on mobile and respecting Save-Data / slow links.
 */
export function preloadCoreRoutesIdle(): void {
  if (idlePreloadStarted || typeof window === "undefined") return;
  // Em modo dev (Vite sem bundle), evita rajada de centenas de requisições de módulos no proxy de preview
  if (import.meta.env.DEV) return;
  idlePreloadStarted = true;

  const navConn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (navConn?.saveData || navConn?.effectiveType === "2g" || navConn?.effectiveType === "slow-2g") {
    return;
  }

  // Prioriza apenas as 4 abas principais em idle; as demais carregam em 0ms no hover/touchStart
  const coreRoutes = ["/budgets", "/clients", "/financial", "/configuracoes"];

  let idx = 0;
  const scheduleNext = () => {
    if (idx >= coreRoutes.length) return;
    if (document.hidden) {
      window.setTimeout(scheduleNext, 1200);
      return;
    }
    const nextPath = coreRoutes[idx++];
    const run = () => {
      preloadRoute(nextPath);
      window.setTimeout(scheduleNext, 260);
    };

    const idleCb = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (typeof idleCb === "function") {
      idleCb(run, { timeout: 1800 });
    } else {
      globalThis.setTimeout(run, 220);
    }
  };

  window.setTimeout(scheduleNext, 1600);
}

export const LazyBudgets = lazyWithRetry(routeLoaders["/budgets"]);
export const LazyClients = lazyWithRetry(routeLoaders["/clients"]);
export const LazyExpenses = lazyWithRetry(routeLoaders["/expenses"]);
export const LazyMarket = lazyWithRetry(routeLoaders["/market"]);
export const LazyNotes = lazyWithRetry(routeLoaders["/notes"]);
export const LazyFinancial = lazyWithRetry(routeLoaders["/financial"]);
export const LazyBio = lazyWithRetry(routeLoaders["/minha-bio"]);
export const LazyPlans = lazyWithRetry(routeLoaders["/planos"]);
export const LazyConfiguracoes = lazyWithRetry(routeLoaders["/configuracoes"]);
export const LazyAdminUsersManager = lazyWithRetry(routeLoaders["/admin/usuarios"]);
export const LazyAdminBannersPage = lazyWithRetry(routeLoaders["/admin/banners"]);
export const LazyRegister = lazyWithRetry(routeLoaders["/register"]);
export const LazyAdminLogin = lazyWithRetry(routeLoaders["/admin/login"]);
export const LazyPixCopy = lazyWithRetry(routeLoaders["/pix"]);
export const LazyAuthCallback = lazyWithRetry(routeLoaders["/auth/callback"]);
export const LazyUpdatePassword = lazyWithRetry(routeLoaders["/update-password"]);
export const LazyPublicBio = lazyWithRetry(routeLoaders["/public-bio"]);
