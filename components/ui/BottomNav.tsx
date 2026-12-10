import React, { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation } from "react-router-dom";
import {
  Home,
  LayoutGrid,
  FileText,
  Users,
  Wallet,
  Settings,
  Lock,
  Search,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { usePlanAccess } from "../../hooks/usePlanAccess";
import { FeatureKey } from "../../lib/subscriptionPlans";
import { preloadRoute } from "../../lib/routePreloader";
import {
  createSymbiosisController,
  SymbiosisController,
} from "../../lib/liquidGlassEngine";

/**
 * Barra inferior mobile flutuante — Apple Liquid Glass + Efeito Simbiose
 * 5 itens fixos, sem rolagem horizontal, ponte líquida entre o item anterior e o ativo.
 */
const MOBILE_CORE_NAV: Array<{
  to: string;
  label: string;
  icon: any;
  color: string;
  feature?: FeatureKey;
}> = [
  { to: "/", label: "Início", icon: Home, color: "#4ade80" },
  { to: "/budgets", label: "Orçamentos", icon: FileText, color: "#fb923c", feature: "budgets" },
  { to: "/clients", label: "Clientes", icon: Users, color: "#38bdf8", feature: "clients" },
  { to: "/financial", label: "Financeiro", icon: Wallet, color: "#fbbf24", feature: "financial" },
  { to: "/configuracoes", label: "Ajustes", icon: Settings, color: "#f472b6" },
];

export interface BottomNavProps {
  /** Quando true (rolando para baixo), a barra solta encolhe em 2 botões redondos (Menu à esquerda + Lupa à direita) */
  compact?: boolean;
  /** Chamado ao tocar no botão redondo do menu (esquerda) para expandir a barra flutuante */
  onExpandRequest?: () => void;
  /** Chamado ao tocar no botão redondo da lupa (direita) para abrir a pesquisa inteligente */
  onOpenSearch?: () => void;
}

export default function BottomNav({
  compact = false,
  onExpandRequest,
  onOpenSearch,
}: BottomNavProps) {
  const { canAccess } = usePlanAccess();
  const [mounted, setMounted] = useState(false);
  const [isMobile, setIsMobile] = useState(
    typeof window !== "undefined" ? window.innerWidth < 768 : false
  );
  const location = useLocation();
  const barTrackRef = useRef<HTMLDivElement | null>(null);
  const symbRef = useRef<SymbiosisController | null>(null);
  const hasPositionedRef = useRef(false);

  useEffect(() => {
    setMounted(true);
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener("resize", handleResize, { passive: true });
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Inicializa o controlador Simbiose na barra flutuante quando visível
  useEffect(() => {
    if (!mounted || !isMobile || compact) {
      hasPositionedRef.current = false;
      return;
    }
    const trackEl = barTrackRef.current;
    if (!trackEl) return;

    const ctrl = createSymbiosisController(trackEl, "x");
    symbRef.current = ctrl;

    const syncNow = () => {
      const activeBtn = trackEl.querySelector<HTMLElement>(".gm-bottom-nav-item.is-active");
      ctrl.moveTo(activeBtn, false);
    };

    const rafId = window.requestAnimationFrame(() => {
      syncNow();
      hasPositionedRef.current = true;
    });

    window.addEventListener("resize", syncNow, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncNow);
      ctrl.destroy();
      symbRef.current = null;
    };
  }, [mounted, isMobile, compact]);

  // Move a ponte líquida de Simbiose ao mudar de aba no mobile
  useEffect(() => {
    if (!mounted || !isMobile || compact) return;
    const trackEl = barTrackRef.current;
    const ctrl = symbRef.current;
    if (!trackEl || !ctrl) return;

    const rafId = window.requestAnimationFrame(() => {
      const activeBtn = trackEl.querySelector<HTMLElement>(".gm-bottom-nav-item.is-active");
      ctrl.moveTo(activeBtn, hasPositionedRef.current);
      hasPositionedRef.current = true;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [location.pathname, mounted, isMobile, compact]);

  if (!mounted || !isMobile) return null;

  const navContent = (
    <div className="md:hidden">
      <AnimatePresence initial={false}>
        {!compact ? (
          /* BARRA DE MENU FLUTUANTE ENXUTA — 5 ÍCONES FIXOS (APPLE LIQUID GLASS + SIMBIOSE) */
          <motion.nav
            key="floating-liquid-menu"
            aria-label="Menu principal mobile"
            initial={{ y: 30, opacity: 0, scale: 0.94 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 24, opacity: 0, scale: 0.92 }}
            transition={{ type: "spring", stiffness: 520, damping: 36, mass: 0.6 }}
            className="fixed left-4 right-4 z-[800] gm-bottom-nav gm-bottom-nav--floating liquid-glass rounded-[999px] select-none will-change-transform"
            style={{
              bottom: "calc(22px + env(safe-area-inset-bottom, 0px))",
              zIndex: 800,
            }}
          >
            <div className="w-full max-w-lg mx-auto px-2 py-1.5">
              <div
                ref={barTrackRef}
                className="symb-wrap symb-wrap--mobile grid grid-cols-5 items-center w-full gap-1 relative"
              >
                <span className="symb-trail" aria-hidden="true" />
                <span className="symb-pill" aria-hidden="true">
                  <span className="symb-spread" />
                </span>

                {MOBILE_CORE_NAV.map((it) => {
                  const Icon = it.icon;
                  const isLocked = it.feature ? !canAccess(it.feature).allowed : false;
                  const isActive =
                    location.pathname === it.to ||
                    (it.to !== "/" && location.pathname.startsWith(it.to));

                  return (
                    <NavLink
                      key={it.to}
                      to={it.to}
                      end={it.to === "/"}
                      onTouchStart={() => preloadRoute(it.to)}
                      onPointerDown={() => preloadRoute(it.to)}
                      style={{ "--ic": it.color } as React.CSSProperties}
                      className={({ isActive: navActive }) => {
                        const active = isActive || navActive;
                        return `gm-bottom-nav-item w-full flex flex-col items-center justify-center min-h-[48px] px-1 py-1.5 rounded-full transition-all duration-150 relative z-[2] group cursor-pointer active:scale-95 ${
                          active ? "is-active on font-extrabold" : "font-bold"
                        }`;
                      }}
                    >
                      {({ isActive: navActive }) => {
                        const active = isActive || navActive;
                        return (
                          <>
                            {isLocked && (
                              <Lock
                                size={9.5}
                                strokeWidth={2.5}
                                className="gm-bottom-nav-lock absolute top-1.5 right-1.5 opacity-85 pointer-events-none"
                              />
                            )}
                            <Icon
                              size={18.5}
                              strokeWidth={active ? 2.3 : 2}
                              style={{
                                color: active
                                  ? "var(--gm-primary, #FE540B)"
                                  : it.color,
                              }}
                              className={
                                isLocked ? "opacity-45" : active ? "opacity-100" : "opacity-92"
                              }
                            />
                            <span
                              className={`gm-bottom-nav-label text-[9.5px] leading-none tracking-[-0.025em] mt-[4px] text-center whitespace-nowrap max-w-full ${
                                active
                                  ? "font-extrabold opacity-100"
                                  : isLocked
                                    ? "font-semibold opacity-55"
                                    : "font-semibold opacity-88"
                              }`}
                            >
                              {it.label}
                            </span>
                          </>
                        );
                      }}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          </motion.nav>
        ) : (
          /* ESTADO MINIMIZADO AO ROLAR PARA BAIXO: BOTÃO REDONDO MENU (ESQUERDA) + BOTÃO REDONDO LUPA (DIREITA) */
          <motion.div
            key="minimized-liquid-orbs"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-x-0 z-[800] pointer-events-none flex items-center justify-between px-4"
            style={{
              bottom: "calc(22px + env(safe-area-inset-bottom, 0px))",
              zIndex: 800,
            }}
          >
            {/* Botão redondo inferior esquerdo: Reabrir Barra de Menu */}
            <motion.button
              type="button"
              initial={{ scale: 0.5, x: -16, opacity: 0 }}
              animate={{ scale: 1, x: 0, opacity: 1 }}
              exit={{ scale: 0.5, x: -12, opacity: 0 }}
              transition={{ type: "spring", stiffness: 560, damping: 34, mass: 0.55 }}
              onClick={() => onExpandRequest?.()}
              aria-label="Expandir menu principal"
              title="Expandir menu"
              className="gm-liquid-orb gm-liquid-orb--menu liquid-glass pointer-events-auto w-[48px] h-[48px] rounded-full flex items-center justify-center active:scale-90 transition-transform duration-150 cursor-pointer"
            >
              <LayoutGrid
                size={20}
                strokeWidth={2.15}
                style={{ color: "var(--gm-primary, #FE540B)", stroke: "var(--gm-primary, #FE540B)" }}
              />
            </motion.button>

            {/* Botão redondo inferior direito: Pesquisa Inteligente no App */}
            <motion.button
              type="button"
              initial={{ scale: 0.5, x: 16, opacity: 0 }}
              animate={{ scale: 1, x: 0, opacity: 1 }}
              exit={{ scale: 0.5, x: 12, opacity: 0 }}
              transition={{ type: "spring", stiffness: 560, damping: 34, mass: 0.55 }}
              onClick={() => onOpenSearch?.()}
              aria-label="Pesquisar no app"
              title="Pesquisar no app"
              className="gm-liquid-orb gm-liquid-orb--search liquid-glass pointer-events-auto w-[48px] h-[48px] rounded-full flex items-center justify-center active:scale-90 transition-transform duration-150 cursor-pointer"
            >
              <Search
                size={20}
                strokeWidth={2.25}
                style={{ color: "#38BDF8", stroke: "#38BDF8" }}
              />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  return createPortal(navContent, document.body);
}
