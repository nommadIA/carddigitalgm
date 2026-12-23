import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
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
import { ensureCrystalGlassEngine } from "../../lib/crystalGlassEngine";

/**
 * Magnetic Dock Nav — CRYSTAL Liquid Glass (CardDigital GM Smartphone)
 *
 * Adaptação fiel do conceito Magnetic Dock Nav com superfícies [glass] aninhadas:
 *  - Trilho externo (.gm-mag-dock): height 66px, radius 33px, padding 6px
 *    (--glass-frost: 0, sheen: 0.82, --glass-dome: 0.22, --glass-depth: 1.08, --glass-ior: 1.48)
 *  - Lente cristalina interna deslizante (.gm-mag-lens): height 54px, radius 27px
 *    (--glass-dome: 0.30, --glass-depth: 1.16, --glass-frost: 0, --glass-press: 1.03)
 *  - Deslizamento magnético horizontal com curva elástica cubic-bezier(.28, 1.32, .42, 1) (460ms)
 *  - Suporte a toque direto e arrasto magnético com o polegar sobre a barra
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

const DOCK_PADDING = 6;

export interface BottomNavProps {
  /** Quando true (rolando para baixo), a barra encolhe em 2 orbes cristalinos (Menu à esquerda + Lupa à direita) */
  compact?: boolean;
  /** Chamado ao tocar no orbe do menu (esquerda) para expandir a barra flutuante */
  onExpandRequest?: () => void;
  /** Chamado ao tocar no orbe da lupa (direita) para abrir a pesquisa inteligente */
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
  const navigate = useNavigate();

  const barRef = useRef<HTMLElement | null>(null);
  const lensRef = useRef<HTMLDivElement | null>(null);
  const hasPositionedRef = useRef(false);
  const glideTimerRef = useRef<number | null>(null);

  // Estado de medição da lente cristalina aninhada
  const [slotWidth, setSlotWidth] = useState<number>(0);
  const [lensX, setLensX] = useState<number>(0);
  const [lensVisible, setLensVisible] = useState<boolean>(false);
  const [isGliding, setIsGliding] = useState<boolean>(false);
  const [isPressed, setIsPressed] = useState<boolean>(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  // Estado interno de arrasto magnético com o polegar
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    moved: boolean;
    barLeft: number;
    innerWidth: number;
    slotW: number;
    targetIdx: number;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    moved: false,
    barLeft: 0,
    innerWidth: 0,
    slotW: 0,
    targetIdx: -1,
  });

  const activeRouteIndex = useMemo(() => {
    const idx = MOBILE_CORE_NAV.findIndex(
      (it) =>
        location.pathname === it.to ||
        (it.to !== "/" && location.pathname.startsWith(it.to))
    );
    return idx;
  }, [location.pathname]);

  const visualActiveIndex = dragIndex !== null ? dragIndex : activeRouteIndex;

  const updateDockSheen = useCallback((xPx: number, widthPx: number, innerW: number) => {
    const barEl = barRef.current;
    if (!barEl || innerW <= 0) return;
    const centerPct = Math.max(8, Math.min(92, ((xPx + widthPx * 0.5) / innerW) * 100));
    barEl.style.setProperty("--cg-sheen-x", `${centerPct.toFixed(1)}%`);
  }, []);

  const syncLensPosition = useCallback(
    (targetIdx: number, animate: boolean) => {
      const barEl = barRef.current;
      const lensEl = lensRef.current;
      if (!barEl || !lensEl) return;

      const innerW = Math.max(0, barEl.clientWidth - DOCK_PADDING * 2);
      if (innerW <= 0) return;

      const computedSlotW = innerW / MOBILE_CORE_NAV.length;
      setSlotWidth(computedSlotW);

      if (targetIdx < 0 || targetIdx >= MOBILE_CORE_NAV.length) {
        setLensVisible(false);
        return;
      }

      const nextX = targetIdx * computedSlotW;

      if (!animate) {
        lensEl.style.transition = "none";
        lensEl.style.width = `${computedSlotW}px`;
        lensEl.style.transform = `translate3d(${nextX}px, 0, 0)`;
        void lensEl.offsetWidth;
        lensEl.style.transition = "";
      } else {
        setIsGliding(true);
        if (glideTimerRef.current !== null) {
          window.clearTimeout(glideTimerRef.current);
        }
        glideTimerRef.current = window.setTimeout(() => {
          setIsGliding(false);
          glideTimerRef.current = null;
        }, 470);
      }

      setLensX(nextX);
      setLensVisible(true);
      updateDockSheen(nextX, computedSlotW, innerW);
    },
    [updateDockSheen]
  );

  // Inicializa o motor óptico CRYSTAL Liquid Glass + listener de viewport
  useEffect(() => {
    setMounted(true);
    ensureCrystalGlassEngine();

    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    window.addEventListener("resize", handleResize, { passive: true });
    return () => {
      window.removeEventListener("resize", handleResize);
      if (glideTimerRef.current !== null) {
        window.clearTimeout(glideTimerRef.current);
      }
    };
  }, []);

  // Medição responsiva exata (ResizeObserver) para qualquer largura de smartphone (320px-440px)
  useEffect(() => {
    if (!mounted || !isMobile || compact) {
      hasPositionedRef.current = false;
      setIsGliding(false);
      setIsPressed(false);
      setDragIndex(null);
      return;
    }

    const barEl = barRef.current;
    if (!barEl) return;

    const rafId = window.requestAnimationFrame(() => {
      syncLensPosition(activeRouteIndex, false);
      hasPositionedRef.current = true;
    });

    const ro = new ResizeObserver(() => {
      if (!dragStateRef.current.active) {
        syncLensPosition(activeRouteIndex, false);
      }
    });
    ro.observe(barEl);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [mounted, isMobile, compact, activeRouteIndex, syncLensPosition]);

  // Desliza a lente cristalina magneticamente ao trocar de rota
  useEffect(() => {
    if (!mounted || !isMobile || compact) return;
    if (dragStateRef.current.active) return;

    const rafId = window.requestAnimationFrame(() => {
      syncLensPosition(activeRouteIndex, hasPositionedRef.current);
      hasPositionedRef.current = true;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeRouteIndex, mounted, isMobile, compact, syncLensPosition]);

  // Interação magnética tátil: tocar e deslizar o polegar pela barra faz a lente refratar ao vivo
  const handleDockPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const barEl = barRef.current;
      if (!barEl) return;
      const rect = barEl.getBoundingClientRect();
      const innerW = Math.max(1, rect.width - DOCK_PADDING * 2);
      const slotW = innerW / MOBILE_CORE_NAV.length;
      const relX = Math.max(0, Math.min(innerW - 1, e.clientX - rect.left - DOCK_PADDING));
      const idx = Math.max(0, Math.min(MOBILE_CORE_NAV.length - 1, Math.floor(relX / slotW)));

      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        moved: false,
        barLeft: rect.left,
        innerWidth: innerW,
        slotW,
        targetIdx: idx,
      };
      setIsPressed(true);
      preloadRoute(MOBILE_CORE_NAV[idx].to);
    },
    []
  );

  const handleDockPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const ds = dragStateRef.current;
      if (!ds.active || ds.pointerId !== e.pointerId) return;

      const delta = Math.abs(e.clientX - ds.startX);
      if (!ds.moved && delta > 9) {
        ds.moved = true;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {}
      }

      if (!ds.moved) return;

      const maxTranslate = Math.max(0, ds.innerWidth - ds.slotW);
      const rawCenterX = e.clientX - ds.barLeft - DOCK_PADDING - ds.slotW * 0.5;
      const clampedX = Math.max(0, Math.min(maxTranslate, rawCenterX));
      const hoverIdx = Math.max(
        0,
        Math.min(
          MOBILE_CORE_NAV.length - 1,
          Math.floor((e.clientX - ds.barLeft - DOCK_PADDING) / ds.slotW)
        )
      );

      ds.targetIdx = hoverIdx;
      setDragIndex(hoverIdx);
      setLensVisible(true);
      setLensX(clampedX);
      updateDockSheen(clampedX, ds.slotW, ds.innerWidth);
      preloadRoute(MOBILE_CORE_NAV[hoverIdx].to);
    },
    [updateDockSheen]
  );

  const finishDockDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>, cancelled: boolean) => {
      const ds = dragStateRef.current;
      if (!ds.active || ds.pointerId !== e.pointerId) return;

      const wasDragged = ds.moved;
      const targetIdx = ds.targetIdx;

      dragStateRef.current.active = false;
      dragStateRef.current.pointerId = null;
      dragStateRef.current.moved = false;

      setIsPressed(false);
      setDragIndex(null);

      if (wasDragged) {
        try {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
        } catch {}

        if (!cancelled && targetIdx >= 0 && targetIdx < MOBILE_CORE_NAV.length) {
          const targetItem = MOBILE_CORE_NAV[targetIdx];
          syncLensPosition(targetIdx, true);
          if (targetItem.to !== location.pathname) {
            navigate(targetItem.to);
          }
        } else {
          syncLensPosition(activeRouteIndex, true);
        }
      }
    },
    [activeRouteIndex, location.pathname, navigate, syncLensPosition]
  );

  if (!mounted || !isMobile) return null;

  const isDraggingNow = dragIndex !== null;

  const navContent = (
    <div className="md:hidden">
      <AnimatePresence initial={false}>
        {!compact ? (
          /* MAGNETIC DOCK NAV — CRYSTAL LIQUID GLASS (SUPERFÍCIES [glass] ANINHADAS) */
          <motion.nav
            ref={barRef}
            key="floating-magnetic-crystal-dock"
            aria-label="Menu principal mobile"
            data-glass="rail"
            data-sheen="0.82"
            onPointerDown={handleDockPointerDown}
            onPointerMove={handleDockPointerMove}
            onPointerUp={(e) => finishDockDrag(e, false)}
            onPointerCancel={(e) => finishDockDrag(e, true)}
            initial={{ y: 26, opacity: 0, scale: 0.95 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 22, opacity: 0, scale: 0.93 }}
            transition={{ type: "spring", stiffness: 520, damping: 36, mass: 0.6 }}
            className={`gm-bottom-nav gm-bottom-nav--floating gm-mag-dock select-none will-change-transform ${
              isGliding ? "is-gliding" : ""
            } ${isDraggingNow ? "is-dragging" : ""} ${isPressed ? "is-pressed" : ""}`}
            style={{
              bottom: "calc(max(env(safe-area-inset-bottom, 0px), 14px) + 10px)",
              zIndex: 800,
            }}
          >
            {/* Camada especular superior do trilho (sheen: 0.82) */}
            <span className="gm-mag-dock-sheen" aria-hidden="true" />

            {/* Lente cristalina interna deslizante (.nv-ind[glass], --glass-dome: 0.30, --glass-depth: 1.16) */}
            <div
              ref={lensRef}
              data-glass="lens"
              aria-hidden="true"
              className={`gm-mag-lens ${lensVisible ? "is-visible" : ""} ${
                isDraggingNow ? "is-dragging" : ""
              } ${isPressed ? "is-pressed" : ""} ${isGliding ? "is-gliding" : ""}`}
              style={{
                width: slotWidth > 0 ? `${slotWidth}px` : undefined,
                transform: `translate3d(${lensX}px, 0, 0)${
                  isPressed || isDraggingNow ? " scale(var(--glass-press, 1.03))" : ""
                }`,
              }}
            >
              <span className="gm-mag-lens-dome" aria-hidden="true" />
              <span className="gm-mag-lens-rim" aria-hidden="true" />
            </div>

            {MOBILE_CORE_NAV.map((it, idx) => {
              const Icon = it.icon;
              const isLocked = it.feature ? !canAccess(it.feature).allowed : false;
              const isActive = visualActiveIndex === idx;

              return (
                <NavLink
                  key={it.to}
                  to={it.to}
                  end={it.to === "/"}
                  data-i={idx}
                  onPointerDown={() => preloadRoute(it.to)}
                  onTouchStart={() => preloadRoute(it.to)}
                  onMouseEnter={() => preloadRoute(it.to)}
                  onClick={(e) => {
                    if (dragStateRef.current.moved) {
                      e.preventDefault();
                      return;
                    }
                    syncLensPosition(idx, true);
                  }}
                  style={{ "--ic": it.color } as React.CSSProperties}
                  className={() => `gm-bottom-nav-item gm-mag-item ${isActive ? "is-active on" : ""}`}
                >
                  {isLocked && (
                    <Lock
                      size={9.5}
                      strokeWidth={2.5}
                      className="gm-bottom-nav-lock absolute top-1.5 right-2 opacity-85 pointer-events-none"
                    />
                  )}
                  <Icon
                    size={20}
                    strokeWidth={isActive ? 2.35 : 1.95}
                    style={{
                      color: it.color,
                      stroke: it.color,
                    }}
                    className={`gm-mag-icon ${isLocked ? "opacity-45" : "opacity-100"}`}
                  />
                  <span
                    className={`gm-bottom-nav-label gm-mag-label ${
                      isLocked ? "opacity-55" : "opacity-100"
                    }`}
                  >
                    {it.label}
                  </span>
                </NavLink>
              );
            })}
          </motion.nav>
        ) : (
          /* ESTADO MINIMIZADO AO ROLAR PARA BAIXO: 2 ORBES CRYSTAL LIQUID GLASS */
          <motion.div
            key="minimized-crystal-orbs"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="gm-bottom-orbs-wrap fixed left-0 right-0 mx-auto z-[800] pointer-events-none flex items-center justify-between p-0"
            style={{
              bottom: "calc(max(env(safe-area-inset-bottom, 0px), 14px) + 10px)",
              width: "min(calc(100% - 24px), 440px)",
              height: "66px",
              zIndex: 800,
            }}
          >
            {/* Orbe esquerdo: Expandir Magnetic Dock */}
            <motion.button
              type="button"
              data-glass="orb"
              initial={{ scale: 0.5, x: -16, opacity: 0 }}
              animate={{ scale: 1, x: 0, opacity: 1 }}
              exit={{ scale: 0.5, x: -12, opacity: 0 }}
              transition={{ type: "spring", stiffness: 560, damping: 34, mass: 0.55 }}
              onClick={() => onExpandRequest?.()}
              aria-label="Expandir menu principal"
              title="Expandir menu"
              className="gm-liquid-orb gm-liquid-orb--menu gm-crystal-orb pointer-events-auto w-[62px] h-[62px] rounded-full flex items-center justify-center active:scale-95 transition-transform duration-150 cursor-pointer"
            >
              <LayoutGrid
                size={23}
                strokeWidth={2.15}
                style={{ color: "var(--gm-primary, #FE540B)", stroke: "var(--gm-primary, #FE540B)" }}
              />
            </motion.button>

            {/* Orbe direito: Pesquisa Inteligente no App */}
            <motion.button
              type="button"
              data-glass="orb"
              initial={{ scale: 0.5, x: 16, opacity: 0 }}
              animate={{ scale: 1, x: 0, opacity: 1 }}
              exit={{ scale: 0.5, x: 12, opacity: 0 }}
              transition={{ type: "spring", stiffness: 560, damping: 34, mass: 0.55 }}
              onClick={() => onOpenSearch?.()}
              aria-label="Pesquisar no app"
              title="Pesquisar no app"
              className="gm-liquid-orb gm-liquid-orb--search gm-crystal-orb pointer-events-auto w-[62px] h-[62px] rounded-full flex items-center justify-center active:scale-95 transition-transform duration-150 cursor-pointer"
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
