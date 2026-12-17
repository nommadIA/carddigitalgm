/**
 * Motor Óptico Real Liquid Glass (#liquid-refraction) + Controlador de Simbiose Líquida
 * - Injeta o filtro SVG #liquid-refraction em navegadores Chromium (Chrome, Edge, Android WebView/Chrome)
 * - Reage à rolagem (window e .gm-main) com pulso turbulento suave
 * - Controla a animação Simbiose em 2 fases (Reach: ponte líquida -> Host: hospedagem + onda interna)
 */

export type SymbiosisAxis = "x" | "y" | "2d";

export interface SymbiosisController {
  moveTo: (targetEl: HTMLElement | null, animate?: boolean) => void;
  glideTo: (targetEl: HTMLElement | null, isHovering?: boolean) => void;
  settle: (targetEl?: HTMLElement | null) => void;
  setSheen: (xPct: number, yPct: number) => void;
  hide: () => void;
  destroy: () => void;
}

let engineMountedCount = 0;
let cleanupEngineFn: (() => void) | null = null;

export function initRealLiquidGlassEngine(): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return () => {};
  }

  engineMountedCount += 1;
  if (engineMountedCount > 1 && cleanupEngineFn) {
    return () => {
      engineMountedCount = Math.max(0, engineMountedCount - 1);
      if (engineMountedCount === 0 && cleanupEngineFn) {
        cleanupEngineFn();
        cleanupEngineFn = null;
      }
    };
  }

  const ua = navigator.userAgent || "";
  const winAny = window as unknown as { chrome?: unknown };
  const isTouchMobile =
    window.innerWidth < 768 ||
    Boolean(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  const isChromiumDesktop =
    !isTouchMobile &&
    (!!winAny.chrome || /Chrome|Chromium|Edg|OPR/i.test(ua)) &&
    !/CriOS|FxiOS|Firefox|Android/i.test(ua);

  document.documentElement.classList.toggle("lg-refract", isChromiumDesktop);

  if (!isChromiumDesktop) {
    return () => {
      engineMountedCount = Math.max(0, engineMountedCount - 1);
    };
  }

  // Reutiliza o filtro SVG #liquid-refraction único declarado no <body> do index.html
  let injectedSvg: SVGSVGElement | null = null;
  if (!document.getElementById("liquid-refraction")) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.id = "lg_refract_svg";
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText =
      "position:fixed;width:0;height:0;left:-9999px;top:-9999px;pointer-events:none;overflow:hidden";

    const defs = document.createElementNS(ns, "defs");
    const f = document.createElementNS(ns, "filter");
    f.id = "liquid-refraction";
    f.setAttribute("x", "-8%");
    f.setAttribute("y", "-8%");
    f.setAttribute("width", "116%");
    f.setAttribute("height", "116%");
    f.setAttribute("color-interpolation-filters", "sRGB");

    const tb = document.createElementNS(ns, "feTurbulence");
    tb.setAttribute("type", "fractalNoise");
    tb.setAttribute("baseFrequency", "0.012 0.014");
    tb.setAttribute("numOctaves", "2");
    tb.setAttribute("seed", "7");
    tb.setAttribute("result", "noise");

    const wb = document.createElementNS(ns, "feGaussianBlur");
    wb.setAttribute("in", "noise");
    wb.setAttribute("stdDeviation", "1.6");
    wb.setAttribute("result", "softNoise");

    const dm = document.createElementNS(ns, "feDisplacementMap");
    dm.setAttribute("in", "SourceGraphic");
    dm.setAttribute("in2", "softNoise");
    dm.setAttribute("scale", "18");
    dm.setAttribute("xChannelSelector", "R");
    dm.setAttribute("yChannelSelector", "G");

    f.append(tb, wb, dm);
    defs.appendChild(f);
    svg.appendChild(defs);
    document.body.appendChild(svg);
    injectedSvg = svg;
  }

  cleanupEngineFn = () => {
    document.documentElement.classList.remove("lg-refract");
    if (injectedSvg) injectedSvg.remove();
  };

  return () => {
    engineMountedCount = Math.max(0, engineMountedCount - 1);
    if (engineMountedCount === 0 && cleanupEngineFn) {
      cleanupEngineFn();
      cleanupEngineFn = null;
    }
  };
}

interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function measureRelativeBox(containerEl: HTMLElement, targetEl: HTMLElement): BoxRect {
  const cRect = containerEl.getBoundingClientRect();
  const tRect = targetEl.getBoundingClientRect();
  return {
    left: tRect.left - cRect.left + containerEl.scrollLeft,
    top: tRect.top - cRect.top + containerEl.scrollTop,
    width: tRect.width,
    height: tRect.height,
  };
}

export function createSymbiosisController(
  containerEl: HTMLElement,
  axis: SymbiosisAxis = "x"
): SymbiosisController {
  let lastRect: BoxRect | null = null;
  let t1: number | null = null;
  let t2: number | null = null;

  const pill = containerEl.querySelector<HTMLElement>(":scope > .symb-pill") ||
    containerEl.querySelector<HTMLElement>(".symb-pill");
  const trail = containerEl.querySelector<HTMLElement>(":scope > .symb-trail") ||
    containerEl.querySelector<HTMLElement>(".symb-trail");

  const setBox = (el: HTMLElement, r: BoxRect) => {
    el.style.left = `${r.left}px`;
    el.style.top = `${r.top}px`;
    el.style.width = `${r.width}px`;
    el.style.height = `${r.height}px`;
  };

  const clearTimers = () => {
    if (t1 !== null) {
      window.clearTimeout(t1);
      t1 = null;
    }
    if (t2 !== null) {
      window.clearTimeout(t2);
      t2 = null;
    }
  };

  const hide = () => {
    clearTimers();
    containerEl.classList.remove("symb-reach", "symb-host", "symb-glide", "symb-hovering");
    if (pill) pill.style.opacity = "0";
    if (trail) trail.style.opacity = "0";
  };

  const setSheen = (xPct: number, yPct: number) => {
    if (!pill) return;
    const cx = Math.max(8, Math.min(92, xPct));
    const cy = Math.max(6, Math.min(94, yPct));
    pill.style.setProperty("--lg-gx", `${cx.toFixed(1)}%`);
    pill.style.setProperty("--lg-gy", `${cy.toFixed(1)}%`);
  };

  const glideTo = (targetBtn: HTMLElement | null, isHovering = true) => {
    clearTimers();
    containerEl.classList.remove("symb-reach", "symb-host");
    if (!pill || !trail) return;
    if (!targetBtn) {
      containerEl.classList.remove("symb-glide", "symb-hovering");
      pill.style.opacity = "0";
      trail.style.opacity = "0";
      return;
    }

    const to = measureRelativeBox(containerEl, targetBtn);
    if (to.width <= 0 || to.height <= 0) return;

    const hadLast = lastRect !== null;
    if (!hadLast) {
      pill.style.transition = "none";
      trail.style.transition = "none";
      setBox(pill, to);
      setBox(trail, to);
      pill.style.opacity = "1";
      trail.style.opacity = "0";
      void pill.offsetWidth;
      pill.style.transition = "";
      trail.style.transition = "";
    } else {
      pill.style.transition = "";
      trail.style.transition = "";
      containerEl.classList.add("symb-glide");
      containerEl.classList.toggle("symb-hovering", isHovering);
      setBox(pill, to);
      setBox(trail, to);
      pill.style.opacity = "1";
      trail.style.opacity = "0";
    }

    if (!isHovering) {
      setSheen(50, 12);
      t2 = window.setTimeout(() => {
        containerEl.classList.remove("symb-glide", "symb-hovering");
        t2 = null;
      }, 240);
    }

    lastRect = to;
  };

  const settle = (targetBtn?: HTMLElement | null) => {
    clearTimers();
    containerEl.classList.remove("symb-reach", "symb-host", "symb-hovering");
    setSheen(50, 12);
    if (!pill || !trail) return;
    if (targetBtn) {
      const to = measureRelativeBox(containerEl, targetBtn);
      if (to.width > 0 && to.height > 0) {
        const moved =
          lastRect !== null &&
          (Math.abs(lastRect.left - to.left) > 1 || Math.abs(lastRect.top - to.top) > 1);
        if (moved) {
          containerEl.classList.add("symb-glide");
          pill.style.transition = "";
          trail.style.transition = "";
          setBox(pill, to);
          setBox(trail, to);
          pill.style.opacity = "1";
          trail.style.opacity = "0";
          t2 = window.setTimeout(() => {
            containerEl.classList.remove("symb-glide");
            t2 = null;
          }, 220);
        } else {
          containerEl.classList.remove("symb-glide");
          pill.style.transition = "none";
          trail.style.transition = "none";
          setBox(pill, to);
          setBox(trail, to);
          pill.style.opacity = "1";
          trail.style.opacity = "0";
        }
        lastRect = to;
        return;
      }
    }
    containerEl.classList.remove("symb-glide");
  };

  const moveTo = (targetBtn: HTMLElement | null, animate = true) => {
    clearTimers();
    containerEl.classList.remove("symb-reach", "symb-host", "symb-glide", "symb-hovering");
    setSheen(50, 12);
    if (!pill || !trail) return;
    if (!targetBtn) {
      pill.style.opacity = "0";
      trail.style.opacity = "0";
      return;
    }

    const to = measureRelativeBox(containerEl, targetBtn);
    if (to.width <= 0 || to.height <= 0) return;

    const moved =
      lastRect !== null &&
      (Math.abs(lastRect.left - to.left) > 1 || Math.abs(lastRect.top - to.top) > 1);

    if (animate && lastRect && moved) {
      const dx = to.left - lastRect.left;
      const dy = to.top - lastRect.top;

      let effectiveAxis: "x" | "y" | "2d" = axis;
      if (axis === "2d") {
        if (Math.abs(dy) < 6) effectiveAxis = "x";
        else if (Math.abs(dx) < 6) effectiveAxis = "y";
        else effectiveAxis = "2d";
      }

      if (effectiveAxis === "x") {
        const forward = dx > 0;
        containerEl.style.setProperty("--symb-ox", forward ? "12%" : "88%");
        containerEl.style.setProperty("--symb-oy", "50%");
      } else if (effectiveAxis === "y") {
        const forward = dy > 0;
        containerEl.style.setProperty("--symb-ox", "50%");
        containerEl.style.setProperty("--symb-oy", forward ? "12%" : "88%");
      } else {
        containerEl.style.setProperty("--symb-ox", dx > 0 ? "18%" : "82%");
        containerEl.style.setProperty("--symb-oy", dy > 0 ? "18%" : "82%");
      }

      pill.style.transition = "none";
      trail.style.transition = "none";
      setBox(pill, lastRect);
      setBox(trail, lastRect);
      pill.style.opacity = "1";
      trail.style.opacity = "0.68";
      void pill.offsetWidth;

      let bridge: BoxRect;
      if (effectiveAxis === "x") {
        const forward = dx > 0;
        bridge = forward
          ? {
              left: lastRect.left + 8,
              top: to.top,
              width: Math.max(to.width, to.left + to.width - (lastRect.left + 8)),
              height: to.height,
            }
          : {
              left: to.left,
              top: to.top,
              width: Math.max(to.width, lastRect.left + lastRect.width - 8 - to.left),
              height: to.height,
            };
      } else if (effectiveAxis === "y") {
        const forward = dy > 0;
        bridge = forward
          ? {
              left: to.left,
              top: lastRect.top + 8,
              width: to.width,
              height: Math.max(to.height, to.top + to.height - (lastRect.top + 8)),
            }
          : {
              left: to.left,
              top: to.top,
              width: to.width,
              height: Math.max(to.height, lastRect.top + lastRect.height - 8 - to.top),
            };
      } else {
        const minL = Math.min(lastRect.left, to.left);
        const maxR = Math.max(lastRect.left + lastRect.width, to.left + to.width);
        const minT = Math.min(lastRect.top, to.top);
        const maxB = Math.max(lastRect.top + lastRect.height, to.top + to.height);
        bridge = {
          left: minL + (dx > 0 ? 6 : 0),
          top: minT + (dy > 0 ? 6 : 0),
          width: Math.max(to.width, maxR - minL - 6),
          height: Math.max(to.height, maxB - minT - 6),
        };
      }

      window.requestAnimationFrame(() => {
        pill.style.transition = "";
        trail.style.transition = "";
        containerEl.classList.add("symb-reach");
        setBox(pill, bridge);
        setBox(trail, bridge);
        trail.style.opacity = "0.52";

        t1 = window.setTimeout(() => {
          containerEl.classList.remove("symb-reach");
          containerEl.classList.add("symb-host");
          setBox(pill, to);
          setBox(trail, to);
          trail.style.opacity = "0";
          t2 = window.setTimeout(() => {
            containerEl.classList.remove("symb-host");
            t2 = null;
          }, 260);
          t1 = null;
        }, 125);
      });
    } else {
      pill.style.transition = "none";
      trail.style.transition = "none";
      setBox(pill, to);
      setBox(trail, to);
      pill.style.opacity = "1";
      trail.style.opacity = "0";
    }

    lastRect = to;
  };

  return {
    moveTo,
    glideTo,
    settle,
    setSheen,
    hide,
    destroy: () => {
      clearTimers();
      containerEl.classList.remove("symb-reach", "symb-host", "symb-glide", "symb-hovering");
    },
  };
}

export interface ElasticQuickSymbiosisController {
  snapTo: (tileEl: HTMLElement | null, animate?: boolean) => void;
  handlePointerMove: (clientX: number, clientY: number, hoveredTileEl: HTMLElement | null) => void;
  handlePointerLeave: () => void;
  syncLayout: () => void;
  destroy: () => void;
}

/**
 * Controlador de Simbiose Líquida Elástica 100% GPU (Zero Reflow · 60/120Hz):
 * - Tamanho fixo em quadrado arredondado 1:1 no layout (width/height estáticos após medição)
 * - Toda movimentação, estiramento elástico, afinamento de volume e balanço líquido rodam
 *   exclusivamente via `transform: translate3d(...) scale(...) skew(...)` na GPU (0ms de layout)
 * - Cacheia coordenadas das caixas para evitar `getBoundingClientRect()` em cada `pointermove`
 * - Pausa automaticamente o loop rAF em repouso (0% CPU ociosa).
 */
export function createElasticQuickSymbiosis(
  containerEl: HTMLElement
): ElasticQuickSymbiosisController {
  const pill =
    containerEl.querySelector<HTMLElement>(":scope > .symb-pill") ||
    containerEl.querySelector<HTMLElement>(".symb-pill");
  const trail =
    containerEl.querySelector<HTMLElement>(":scope > .symb-trail") ||
    containerEl.querySelector<HTMLElement>(".symb-trail");

  let anchorEl: HTMLElement | null = null;
  let baseSize = 0;
  let containerLeft = 0;
  let containerTop = 0;
  let lastMeasureTime = 0;
  const rectCache = new Map<HTMLElement, BoxRect>();

  let rafId: number | null = null;
  let lastTs = 0;
  let initialized = false;
  let isPulling = false;

  // Molas independentes: posição (x, y) e estiramento líquido (sx, sy >= 1 durante puxão)
  const cur = { x: 0, y: 0, sx: 1, sy: 1 };
  const vel = { x: 0, y: 0, sx: 0, sy: 0 };
  const tgt = { x: 0, y: 0, sx: 1, sy: 1 };

  const measureSquareUncached = (el: HTMLElement, cRect: DOMRect): BoxRect | null => {
    const tRect = el.getBoundingClientRect();
    if (tRect.width <= 0 || tRect.height <= 0) return null;

    const itemEl = el.closest<HTMLElement>(".gm-quick-item");
    const itemRect = itemEl ? itemEl.getBoundingClientRect() : tRect;

    const minFromTile = Math.max(tRect.width, tRect.height) + 40;
    const idealSize = Math.max(itemRect.height + 10, minFromTile);
    const maxCellWidth = Math.max(tRect.width + 24, itemRect.width + 8);
    const size = Math.min(idealSize, maxCellWidth);

    const cx = itemRect.left - cRect.left + containerEl.scrollLeft + itemRect.width / 2;
    const cy = itemRect.top - cRect.top + containerEl.scrollTop + itemRect.height / 2;
    return {
      left: cx - size / 2,
      top: cy - size / 2,
      width: size,
      height: size,
    };
  };

  const refreshCache = () => {
    const cRect = containerEl.getBoundingClientRect();
    containerLeft = cRect.left;
    containerTop = cRect.top;
    lastMeasureTime = performance.now();
    rectCache.clear();

    const tiles = containerEl.querySelectorAll<HTMLElement>(".gm-quick-tile-box");
    tiles.forEach((tile) => {
      const box = measureSquareUncached(tile, cRect);
      if (box) rectCache.set(tile, box);
    });
  };

  const getCachedBox = (el: HTMLElement): BoxRect | null => {
    const existing = rectCache.get(el);
    if (existing) return existing;
    const cRect = containerEl.getBoundingClientRect();
    containerLeft = cRect.left;
    containerTop = cRect.top;
    const box = measureSquareUncached(el, cRect);
    if (box) rectCache.set(el, box);
    return box;
  };

  const findMagnetHit = (px: number, py: number): HTMLElement | null => {
    for (const [tileEl, box] of rectCache.entries()) {
      // Margem interna de 4px para o imã capturar o ícone + legenda com precisão
      if (
        px >= box.left + 4 &&
        px <= box.left + box.width - 4 &&
        py >= box.top + 4 &&
        py <= box.top + box.height - 4
      ) {
        return tileEl;
      }
    }
    return null;
  };

  const applyGpuTransform = () => {
    if (!pill) return;

    // Durante voo entre botões (não durante o puxão ancorado), adiciona alongamento líquido pela velocidade
    let finalSx = cur.sx;
    let finalSy = cur.sy;
    if (!isPulling) {
      const vStretchX = Math.min(0.28, Math.abs(vel.x) / 1150);
      const vStretchY = Math.min(0.28, Math.abs(vel.y) / 1150);
      finalSx = Math.max(0.86, Math.min(1.42, cur.sx + vStretchX - vStretchY * 0.35));
      finalSy = Math.max(0.86, Math.min(1.42, cur.sy + vStretchY - vStretchX * 0.35));
    } else {
      // Ao puxar no ímã, nunca encolhe abaixo de 1.0 (jamais invade a área do ícone/legenda)
      finalSx = Math.max(1, Math.min(1.55, cur.sx));
      finalSy = Math.max(1, Math.min(1.55, cur.sy));
    }

    pill.style.transform = `translate3d(${cur.x.toFixed(2)}px, ${cur.y.toFixed(2)}px, 0) scale(${finalSx.toFixed(4)}, ${finalSy.toFixed(4)})`;
  };

  const ensureBaseGeometry = (size: number) => {
    if (!pill || Math.abs(baseSize - size) < 0.5) return;
    baseSize = size;
    pill.style.transition = "none";
    pill.style.left = "0px";
    pill.style.top = "0px";
    pill.style.width = `${size.toFixed(1)}px`;
    pill.style.height = `${size.toFixed(1)}px`;
    pill.style.borderRadius = "26px";
    pill.style.opacity = "1";
    if (trail) trail.style.opacity = "0";
  };

  const stepPhysics = (ts: number) => {
    if (!lastTs) lastTs = ts;
    const dt = Math.min(0.028, Math.max(0.004, (ts - lastTs) / 1000));
    lastTs = ts;

    // Quando puxando no ímã: mola sincronizada (mesmo k/d para pos e scale) garante que a borda ancorada fique 100% imóvel!
    const posK = isPulling ? 260 : 235;
    const posD = isPulling ? 22 : 14.2;

    const scaleK = isPulling ? 260 : 225;
    const scaleD = isPulling ? 22 : 12.2;

    const dx = cur.x - tgt.x;
    const dy = cur.y - tgt.y;
    vel.x += (-posK * dx - posD * vel.x) * dt;
    vel.y += (-posK * dy - posD * vel.y) * dt;
    cur.x += vel.x * dt;
    cur.y += vel.y * dt;

    const dsx = cur.sx - tgt.sx;
    const dsy = cur.sy - tgt.sy;
    vel.sx += (-scaleK * dsx - scaleD * vel.sx) * dt;
    vel.sy += (-scaleK * dsy - scaleD * vel.sy) * dt;
    cur.sx += vel.sx * dt;
    cur.sy += vel.sy * dt;

    const settled =
      Math.abs(dx) < 0.08 &&
      Math.abs(dy) < 0.08 &&
      Math.abs(vel.x) < 0.14 &&
      Math.abs(vel.y) < 0.14 &&
      Math.abs(dsx) < 0.0015 &&
      Math.abs(dsy) < 0.0015 &&
      Math.abs(vel.sx) < 0.006 &&
      Math.abs(vel.sy) < 0.006;

    if (settled) {
      cur.x = tgt.x;
      cur.y = tgt.y;
      cur.sx = tgt.sx;
      cur.sy = tgt.sy;
      vel.x = vel.y = vel.sx = vel.sy = 0;
      applyGpuTransform();
      rafId = null;
      lastTs = 0;
      return;
    }

    applyGpuTransform();
    rafId = window.requestAnimationFrame(stepPhysics);
  };

  const ensureLoop = () => {
    if (rafId === null) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(stepPhysics);
    }
  };

  const snapTo = (tileEl: HTMLElement | null, animate = true) => {
    if (!pill) return;
    if (!tileEl) {
      pill.style.opacity = "0";
      return;
    }

    if (!initialized || rectCache.size === 0) {
      refreshCache();
    }

    const nextBox = getCachedBox(tileEl);
    if (!nextBox) return;
    ensureBaseGeometry(nextBox.width);

    const prevBox = anchorEl ? getCachedBox(anchorEl) : null;
    const changed = anchorEl !== tileEl;
    anchorEl = tileEl;
    isPulling = false;

    if (!initialized || !animate) {
      initialized = true;
      cur.x = tgt.x = nextBox.left;
      cur.y = tgt.y = nextBox.top;
      cur.sx = tgt.sx = 1;
      cur.sy = tgt.sy = 1;
      vel.x = vel.y = vel.sx = vel.sy = 0;
      applyGpuTransform();
      return;
    }

    if (changed && prevBox) {
      const dx = nextBox.left - prevBox.left;
      const dy = nextBox.top - prevBox.top;
      const dist = Math.hypot(dx, dy) || 1;
      const ux = dx / dist;
      const uy = dy / dist;

      // Impulso elástico líquido ao descolar e encaixar no novo botão
      const intensity = Math.min(1, dist / 140);
      vel.sx += (Math.abs(ux) * 3.2 - Math.abs(uy) * 1.3) * intensity;
      vel.sy += (Math.abs(uy) * 3.2 - Math.abs(ux) * 1.3) * intensity;
    }

    tgt.x = nextBox.left;
    tgt.y = nextBox.top;
    tgt.sx = 1;
    tgt.sy = 1;
    ensureLoop();
  };

  const handlePointerMove = (
    clientX: number,
    clientY: number,
    _hoveredTileEl: HTMLElement | null
  ) => {
    if (!pill) return;

    const now = performance.now();
    if (now - lastMeasureTime > 240 || rectCache.size === 0) {
      refreshCache();
    }

    const px = clientX - containerLeft + containerEl.scrollLeft;
    const py = clientY - containerTop + containerEl.scrollTop;

    // Verifica se o ponteiro entrou na área do ímã (ícone + legenda) de outro botão
    const hitTile = findMagnetHit(px, py);
    if (hitTile && hitTile !== anchorEl) {
      snapTo(hitTile, true);
      return;
    }

    if (!anchorEl) return;
    const anchorBox = getCachedBox(anchorEl);
    if (!anchorBox) return;

    const s = anchorBox.width;
    const cx = anchorBox.left + s / 2;
    const cy = anchorBox.top + s / 2;
    const dx = px - cx;
    const dy = py - cy;

    // Zona morta central dentro do ímã: mantém quadrado 1:1 perfeito sem mexer
    const half = s / 2;
    const deadZone = half * 0.42;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);

    if (absDx <= deadZone && absDy <= deadZone) {
      isPulling = false;
      tgt.x = anchorBox.left;
      tgt.y = anchorBox.top;
      tgt.sx = 1;
      tgt.sy = 1;
      ensureLoop();
      return;
    }

    // ESTIRAMENTO UNIDIRECIONAL ANCORADO NO ÍMÃ:
    // A borda oposta ao mouse permanece 100% fixa na borda do ímã (nunca entra sobre o ícone/legenda!).
    // Apenas a(s) borda(s) na direção da seta do mouse esticam/aumentam elasticamente!
    isPulling = true;

    const maxExtend = Math.min(s * 0.48, 56);
    const excessX = Math.max(0, absDx - deadZone);
    const excessY = Math.max(0, absDy - deadZone);

    const extX = excessX > 0 ? maxExtend * Math.tanh(excessX / (s * 0.72)) : 0;
    const extY = excessY > 0 ? maxExtend * Math.tanh(excessY / (s * 0.72)) : 0;

    const dirX = dx >= 0 ? 1 : -1;
    const dirY = dy >= 0 ? 1 : -1;

    // Matemática exata de ancoragem:
    // scale = (s + ext) / s e translate = anchor + dir * (ext / 2)
    // Resultado: borda oposta fica exatamente em anchorBox.left/right/top/bottom!
    tgt.sx = (s + extX) / s;
    tgt.sy = (s + extY) / s;
    tgt.x = anchorBox.left + dirX * (extX / 2);
    tgt.y = anchorBox.top + dirY * (extY / 2);
    ensureLoop();
  };

  const handlePointerLeave = () => {
    isPulling = false;
    if (!anchorEl) return;
    const anchorBox = getCachedBox(anchorEl);
    if (!anchorBox) return;

    tgt.x = anchorBox.left;
    tgt.y = anchorBox.top;
    tgt.sx = 1;
    tgt.sy = 1;
    ensureLoop();
  };

  const syncLayout = () => {
    refreshCache();
    if (!anchorEl) return;
    snapTo(anchorEl, false);
  };

  return {
    snapTo,
    handlePointerMove,
    handlePointerLeave,
    syncLayout,
    destroy: () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      rectCache.clear();
      if (pill) {
        pill.style.transform = "";
        pill.style.borderRadius = "";
      }
    },
  };
}
