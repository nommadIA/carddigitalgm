import React, { useState, useEffect, useRef, useCallback } from "react";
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

/**
 * Barra inferior mobile flutuante — Vidro iOS Apple (3% desfoque + Refração SVG)
 * + Motor de Simbiose Líquida Horizontal (Gota + Fio Viscoso + Rebote Elástico)
 */
const MOBILE_CORE_NAV: Array<{
  to: string;
  label: string;
  icon: React.ComponentType<any>;
  color: string;
  feature?: FeatureKey;
}> = [
  { to: "/", label: "Início", icon: Home, color: "#4ade80" },
  { to: "/budgets", label: "Orçam.", icon: FileText, color: "#fb923c", feature: "budgets" },
  { to: "/clients", label: "Clientes", icon: Users, color: "#38bdf8", feature: "clients" },
  { to: "/financial", label: "Financ.", icon: Wallet, color: "#fbbf24", feature: "financial" },
  { to: "/configuracoes", label: "Ajustes", icon: Settings, color: "#f472b6" },
];

interface SymbRect {
  left: number;
  top: number;
  width: number;
  height: number;
  idx: number;
  ts?: number;
}

export interface BottomNavProps {
  /** Quando true (rolando para baixo), a barra solta encolhe em 2 botões redondos (Menu à esquerda + Lupa à direita) */
  compact?: boolean;
  /** Chamado ao tocar no botão redondo do menu (esquerda) para expandir a barra flutuante */
  onExpandRequest?: () => void;
  /** Chamado ao tocar no botão redondo da lupa (direita) para abrir a pesquisa inteligente */
  onOpenSearch?: () => void;
}

function BottomNav({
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

  const barRef = useRef<HTMLElement | null>(null);
  const symbRef = useRef<HTMLSpanElement | null>(null);
  const trailRef = useRef<HTMLSpanElement | null>(null);
  const lastRectRef = useRef<SymbRect | null>(null);
  const fromRectRef = useRef<SymbRect | null>(null);
  const timer1Ref = useRef<number | null>(null);
  const timer2Ref = useRef<number | null>(null);
  const hasPositionedRef = useRef(false);

  const clearSymbTimers = useCallback(() => {
    if (timer1Ref.current !== null) {
      window.clearTimeout(timer1Ref.current);
      timer1Ref.current = null;
    }
    if (timer2Ref.current !== null) {
      window.clearTimeout(timer2Ref.current);
      timer2Ref.current = null;
    }
  }, []);

  const syncBarSymb = useCallback(
    (animate = true) => {
      const barEl = barRef.current;
      const symb = symbRef.current;
      const trail = trailRef.current;
      if (!barEl || !symb || !trail) return;

      const btnOn = barEl.querySelector<HTMLElement>(".gm-bottom-nav-item.on");
      clearSymbTimers();
      barEl.classList.remove("symb-reach", "symb-host");

      if (!btnOn) {
        symb.style.opacity = "0";
        trail.style.opacity = "0";
        lastRectRef.current = null;
        fromRectRef.current = null;
        return;
      }

      const to: SymbRect = {
        left: btnOn.offsetLeft,
        top: btnOn.offsetTop,
        width: btnOn.offsetWidth,
        height: btnOn.offsetHeight,
        idx: Number(btnOn.dataset.bidx ?? 0),
      };

      if (!to.width || !to.height) {
        window.requestAnimationFrame(() => syncBarSymb(animate));
        return;
      }

      const setBox = (el: HTMLElement, r: { left: number; top: number; width: number; height: number }) => {
        el.style.left = `${r.left}px`;
        el.style.top = `${r.top}px`;
        el.style.width = `${r.width}px`;
        el.style.height = `${r.height}px`;
      };

      const recentFrom =
        fromRectRef.current && Date.now() - (fromRectRef.current.ts || 0) < 900
          ? fromRectRef.current
          : null;
      const prev = recentFrom || lastRectRef.current;
      fromRectRef.current = null;

      if (animate && prev && prev.width > 0 && prev.idx !== to.idx) {
        const movingRight = to.left > prev.left;
        barEl.style.setProperty("--symb-ox", movingRight ? "10%" : "90%");
        barEl.style.setProperty(
          "--symb-reach-rad",
          movingRight
            ? "36px 22px 22px 36px / 18px 28px 28px 18px"
            : "22px 36px 36px 22px / 28px 18px 18px 28px"
        );

        const startRect = {
          left: prev.left,
          top: to.top,
          width: prev.width,
          height: to.height,
        };
        symb.style.transition = "none";
        trail.style.transition = "none";
        setBox(symb, startRect);
        setBox(trail, startRect);
        symb.style.opacity = "1";
        trail.style.opacity = "0.86";
        void symb.offsetWidth;

        // Fase 1 (Esticar & Desgrudar): ponte horizontal com leve overshoot
        const maxW = barEl.clientWidth || 0;
        const dist = Math.abs(to.left - prev.left);
        const lag = Math.min(4, dist * 0.04);
        const over = Math.min(6, Math.max(3, dist * 0.05));
        const reachL = movingRight ? prev.left + lag : Math.max(3, to.left - over);
        const reachR = movingRight
          ? Math.min(maxW > 0 ? maxW - 3 : to.left + to.width + over, to.left + to.width + over)
          : prev.left + prev.width - lag;
        const bridgeRect = {
          left: reachL,
          top: to.top,
          width: Math.max(to.width, reachR - reachL),
          height: to.height,
        };

        // Fio líquido viscoso ligando o botão antigo ao novo
        const neckL = movingRight ? prev.left + prev.width * 0.26 : to.left + to.width * 0.30;
        const neckR = movingRight ? to.left + to.width * 0.70 : prev.left + prev.width * 0.74;
        const neckRect = {
          left: Math.min(neckL, neckR),
          top: to.top,
          width: Math.max(18, Math.abs(neckR - neckL)),
          height: to.height,
        };

        window.requestAnimationFrame(() => {
          symb.style.transition = "";
          trail.style.transition = "";
          barEl.classList.add("symb-reach");
          setBox(symb, bridgeRect);
          setBox(trail, neckRect);
          trail.style.opacity = "0.82";

          // Fase 2 (Estalar & Rebote Elástico): solta a cauda e pousa com onda interna
          timer1Ref.current = window.setTimeout(() => {
            barEl.classList.remove("symb-reach");
            barEl.classList.add("symb-host");
            setBox(symb, to);
            setBox(trail, to);
            trail.style.opacity = "0";

            timer2Ref.current = window.setTimeout(() => {
              barEl.classList.remove("symb-host");
              timer2Ref.current = null;
            }, 540);
            timer1Ref.current = null;
          }, 195);
        });
      } else {
        barEl.style.setProperty("--symb-ox", "50%");
        symb.style.transition = "none";
        trail.style.transition = "none";
        setBox(symb, to);
        setBox(trail, to);
        symb.style.opacity = "1";
        trail.style.opacity = "0";
      }

      lastRectRef.current = to;
    },
    [clearSymbTimers]
  );

  // Captura o retângulo do item atualmente ativo antes da troca de rota
  const captureCurrentBeforeNav = useCallback(() => {
    const barEl = barRef.current;
    if (!barEl) return;
    const curOn = barEl.querySelector<HTMLElement>(".gm-bottom-nav-item.on");
    if (curOn && curOn.offsetWidth > 0) {
      fromRectRef.current = {
        left: curOn.offsetLeft,
        top: curOn.offsetTop,
        width: curOn.offsetWidth,
        height: curOn.offsetHeight,
        idx: Number(curOn.dataset.bidx ?? 0),
        ts: Date.now(),
      };
    }
  }, []);

  useEffect(() => {
    setMounted(true);
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener("resize", handleResize, { passive: true });
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Posiciona a gota na inicialização e ao redimensionar a tela
  useEffect(() => {
    if (!mounted || !isMobile || compact) {
      hasPositionedRef.current = false;
      clearSymbTimers();
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      syncBarSymb(false);
      hasPositionedRef.current = true;
    });

    const onResize = () => syncBarSymb(false);
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      clearSymbTimers();
    };
  }, [mounted, isMobile, compact, syncBarSymb, clearSymbTimers]);

  // Dispara a Simbiose Líquida Horizontal ao trocar de aba
  useEffect(() => {
    if (!mounted || !isMobile || compact) return;
    const rafId = window.requestAnimationFrame(() => {
      syncBarSymb(hasPositionedRef.current);
      hasPositionedRef.current = true;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [location.pathname, mounted, isMobile, compact, syncBarSymb]);

  if (!mounted || !isMobile) return null;

  const navContent = (
    <div className="md:hidden">
      <AnimatePresence initial={false}>
        {!compact ? (
          /* BARRA DE MENU MOBILE — VIDRO iOS APPLE (3% DESFOQUE + REFRAÇÃO) + SIMBIOSE LÍQUIDA HORIZONTAL */
          <motion.nav
            ref={barRef}
            key="floating-liquid-menu"
            aria-label="Menu principal mobile"
            initial={{ y: 26, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 22, opacity: 0, scale: 0.93 }}
            transition={{ type: "spring", stiffness: 520, damping: 36, mass: 0.6 }}
            className="gm-bottom-nav gm-bottom-nav--floating gm-bar-ios liquid-glass select-none will-change-transform"
            style={{
              bottom: "calc(max(env(safe-area-inset-bottom, 0px), 14px) + 10px)",
              zIndex: 800,
            }}
          >
            {/* Rastro / fio viscoso da simbiose */}
            <span ref={trailRef} className="bar-symb-trail" aria-hidden="true" />

            {/* Gota de vidro ativa da simbiose */}
            <span ref={symbRef} className="bar-symb" aria-hidden="true">
              <i className="bar-symb-core" />
              <i className="bar-symb-spread" />
            </span>

            {MOBILE_CORE_NAV.map((it, idx) => {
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
                  data-bidx={idx}
                  onTouchStart={() => {
                    preloadRoute(it.to);
                    captureCurrentBeforeNav();
                  }}
                  onPointerDown={() => {
                    preloadRoute(it.to);
                    captureCurrentBeforeNav();
                  }}
                  onClick={() => captureCurrentBeforeNav()}
                  style={{ "--ic": it.color } as React.CSSProperties}
                  className={({ isActive: navActive }) => {
                    const active = isActive || navActive;
                    return `gm-bottom-nav-item ${active ? "is-active on" : ""}`;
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
                          size={21}
                          strokeWidth={active ? 2.35 : 2.05}
                          style={{
                            color: it.color,
                            stroke: it.color,
                          }}
                          className={isLocked ? "opacity-45" : "opacity-100"}
                        />
                        <span
                          className={`gm-bottom-nav-label ${
                            isLocked ? "opacity-55" : "opacity-100"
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
          </motion.nav>
        ) : (
          /* ESTADO MINIMIZADO AO ROLAR PARA BAIXO: BOTÃO REDONDO MENU (ESQUERDA) + BOTÃO REDONDO LUPA (DIREITA) */
          <motion.div
            key="minimized-liquid-orbs"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="gm-bottom-orbs-wrap fixed left-0 right-0 mx-auto z-[800] pointer-events-none flex items-center justify-between p-0"
            style={{
              bottom: "calc(max(env(safe-area-inset-bottom, 0px), 14px) + 10px)",
              width: "min(calc(100% - 24px), 440px)",
              height: "62px",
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
              className="gm-liquid-orb gm-liquid-orb--menu liquid-glass pointer-events-auto w-[62px] h-[62px] rounded-full flex items-center justify-center active:scale-90 transition-transform duration-150 cursor-pointer"
            >
              <LayoutGrid
                size={23}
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
              className="gm-liquid-orb gm-liquid-orb--search liquid-glass pointer-events-auto w-[62px] h-[62px] rounded-full flex items-center justify-center active:scale-90 transition-transform duration-150 cursor-pointer"
            >
              <Search
                size={23}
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

export default React.memo(BottomNav);
