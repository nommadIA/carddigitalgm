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
  "/": () => import("../pages/Dashboard"),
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
  "/entrega": () => import("../pages/PublicDelivery"),
};

const preloadedPromises = new Map<string, Promise<unknown>>();
const loadedSet = new Set<string>();

function normalizeRoutePath(path: string): string {
  if (!path || path === "/") return "/";
  const clean = path.split(/[?#]/)[0];
  return `/${clean.replace(/^\/+/, "")}`;
}

export function isRoutePreloaded(path: string): boolean {
  return loadedSet.has(normalizeRoutePath(path));
}

/**
 * Triggers chunk download on hover, focus, or pointerDown/touchStart so navigation feels instant (0ms).
 */
export function preloadRoute(path: string): Promise<unknown> | void {
  const normalized = normalizeRoutePath(path);
  const loader = routeLoaders[normalized];
  if (!loader) return;
  const existing = preloadedPromises.get(normalized);
  if (existing) return existing;

  const promise = loader()
    .then((mod) => {
      loadedSet.add(normalized);
      return mod;
    })
    .catch(() => {
      preloadedPromises.delete(normalized);
    });

  preloadedPromises.set(normalized, promise);
  return promise;
}

let idlePreloadStarted = false;

/**
 * Gently warms all primary workspace route chunks during browser idle time after initial paint,
 * avoiding CPU/bandwidth contention on mobile and respecting Save-Data / slow links.
 */
export function preloadCoreRoutesIdle(): void {
  if (idlePreloadStarted || typeof window === "undefined") return;
  idlePreloadStarted = true;

  const navConn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (navConn?.saveData || navConn?.effectiveType === "2g" || navConn?.effectiveType === "slow-2g") {
    return;
  }

  // Em DEV aquecemos com intervalo maior para evitar rajada no proxy; em PROD aquecemos rapidamente em idle
  const coreRoutes = import.meta.env.DEV
    ? ["/budgets", "/clients", "/financial", "/expenses", "/notes", "/market", "/configuracoes", "/planos"]
    : [
        "/budgets",
        "/clients",
        "/financial",
        "/expenses",
        "/notes",
        "/market",
        "/minha-bio",
        "/planos",
        "/configuracoes",
        "/admin/usuarios",
      ];

  const stepDelayMs = import.meta.env.DEV ? 700 : 180;
  const initialDelayMs = import.meta.env.DEV ? 1200 : 750;

  let idx = 0;
  const scheduleNext = () => {
    if (idx >= coreRoutes.length) return;
    if (document.hidden) {
      window.setTimeout(scheduleNext, 1200);
      return;
    }
    const nextPath = coreRoutes[idx++];
    const run = () => {
      void preloadRoute(nextPath);
      window.setTimeout(scheduleNext, stepDelayMs);
    };

    const idleCb = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }
    ).requestIdleCallback;
    if (typeof idleCb === "function") {
      idleCb(run, { timeout: 1600 });
    } else {
      globalThis.setTimeout(run, 160);
    }
  };

  window.setTimeout(scheduleNext, initialDelayMs);
}

export const LazyDashboard = lazyWithRetry(routeLoaders["/"]);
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
export const LazyPublicDelivery = lazyWithRetry(routeLoaders["/entrega"]);
