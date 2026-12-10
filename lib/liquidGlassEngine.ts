/**
 * Motor Óptico Real Liquid Glass (#liquid-refraction) + Controlador de Simbiose Líquida
 * - Injeta o filtro SVG #liquid-refraction em navegadores Chromium (Chrome, Edge, Android WebView/Chrome)
 * - Reage à rolagem (window e .gm-main) com pulso turbulento suave
 * - Controla a animação Simbiose em 2 fases (Reach: ponte líquida -> Host: hospedagem + onda interna)
 */

export type SymbiosisAxis = "x" | "y" | "2d";

export interface SymbiosisController {
  moveTo: (targetEl: HTMLElement | null, animate?: boolean) => void;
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
  const isChromium =
    (!!winAny.chrome || /Chrome|Chromium|Edg|OPR|Android.*AppleWebKit/i.test(ua)) &&
    !/CriOS|FxiOS|Firefox/i.test(ua);

  if (!isChromium) {
    return () => {
      engineMountedCount = Math.max(0, engineMountedCount - 1);
    };
  }

  const existing = document.getElementById("lg_refract_svg");
  if (existing) existing.remove();

  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.id = "lg_refract_svg";
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText =
    "position:fixed;width:0;height:0;left:-9999px;top:-9999px;pointer-events:none";

  const defs = document.createElementNS(ns, "defs");
  const f = document.createElementNS(ns, "filter");
  f.id = "liquid-refraction";
  f.setAttribute("x", "-15%");
  f.setAttribute("y", "-15%");
  f.setAttribute("width", "130%");
  f.setAttribute("height", "130%");
  f.setAttribute("color-interpolation-filters", "sRGB");

  const tb = document.createElementNS(ns, "feTurbulence");
  tb.setAttribute("type", "fractalNoise");
  tb.setAttribute("baseFrequency", "0.018 0.032");
  tb.setAttribute("numOctaves", "3");
  tb.setAttribute("seed", "7");
  tb.setAttribute("x", "-25%");
  tb.setAttribute("y", "-25%");
  tb.setAttribute("width", "150%");
  tb.setAttribute("height", "150%");
  tb.setAttribute("result", "rawWave");

  const wb = document.createElementNS(ns, "feGaussianBlur");
  wb.setAttribute("in", "rawWave");
  wb.setAttribute("stdDeviation", "1.35");
  wb.setAttribute("result", "smoothWave");

  const ct = document.createElementNS(ns, "feComponentTransfer");
  ct.setAttribute("in", "smoothWave");
  ct.setAttribute("result", "liquidMap");

  const fr = document.createElementNS(ns, "feFuncR");
  fr.setAttribute("type", "linear");
  fr.setAttribute("slope", "2.6");
  fr.setAttribute("intercept", "-0.8");

  const fg = document.createElementNS(ns, "feFuncG");
  fg.setAttribute("type", "linear");
  fg.setAttribute("slope", "1.35");
  fg.setAttribute("intercept", "-0.175");

  const fa = document.createElementNS(ns, "feFuncA");
  fa.setAttribute("type", "discrete");
  fa.setAttribute("tableValues", "1");

  ct.append(fr, fg, fa);

  const wo = document.createElementNS(ns, "feOffset");
  wo.setAttribute("in", "liquidMap");
  wo.setAttribute("dx", "0");
  wo.setAttribute("dy", "0");
  wo.setAttribute("result", "movingWave");

  const dm = document.createElementNS(ns, "feDisplacementMap");
  dm.setAttribute("in", "SourceGraphic");
  dm.setAttribute("in2", "movingWave");
  dm.setAttribute("scale", "28");
  dm.setAttribute("xChannelSelector", "R");
  dm.setAttribute("yChannelSelector", "G");
  dm.setAttribute("result", "refracted");

  const ef = document.createElementNS(ns, "feGaussianBlur");
  ef.setAttribute("in", "SourceGraphic");
  ef.setAttribute("stdDeviation", "7");
  ef.setAttribute("result", "edgeFill");

  const cp = document.createElementNS(ns, "feComposite");
  cp.setAttribute("in", "refracted");
  cp.setAttribute("in2", "edgeFill");
  cp.setAttribute("operator", "over");

  f.append(tb, wb, ct, wo, dm, ef, cp);
  defs.appendChild(f);
  svg.appendChild(defs);
  document.body.appendChild(svg);
  document.documentElement.classList.add("lg-refract");

  let phase = 0;
  let energy = 0;
  let lastY = 0;
  let raf = 0;
  const baseScale = 28;

  const step = () => {
    raf = 0;
    if (energy < 0.012) {
      energy = 0;
      dm.setAttribute("scale", String(baseScale));
      return;
    }
    phase += 0.09 + energy * 0.2;
    wo.setAttribute("dx", (Math.sin(phase) * 16).toFixed(1));
    wo.setAttribute("dy", (Math.cos(phase * 0.85) * 12).toFixed(1));
    dm.setAttribute("scale", (baseScale + energy * 14).toFixed(1));
    energy *= 0.9;
    raf = window.requestAnimationFrame(step);
  };

  const handleScroll = (ev: Event) => {
    const target = ev.target as HTMLElement | Document | null;
    let curY = window.scrollY || 0;
    if (target && target !== document && typeof (target as HTMLElement).scrollTop === "number") {
      curY = (target as HTMLElement).scrollTop;
    }
    const dy = Math.abs(curY - lastY);
    lastY = curY;
    if (dy > 0.5) {
      energy = Math.min(1, energy + Math.min(0.45, dy / 55));
      if (!raf) raf = window.requestAnimationFrame(step);
    }
  };

  window.addEventListener("scroll", handleScroll, { passive: true, capture: true });

  cleanupEngineFn = () => {
    window.removeEventListener("scroll", handleScroll, { capture: true } as EventListenerOptions);
    if (raf) window.cancelAnimationFrame(raf);
    document.documentElement.classList.remove("lg-refract");
    svg.remove();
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
    containerEl.classList.remove("symb-reach", "symb-host");
    if (pill) pill.style.opacity = "0";
    if (trail) trail.style.opacity = "0";
  };

  const moveTo = (targetBtn: HTMLElement | null, animate = true) => {
    clearTimers();
    containerEl.classList.remove("symb-reach", "symb-host");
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
          }, 420);
          t1 = null;
        }, 185);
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
    hide,
    destroy: () => {
      clearTimers();
      containerEl.classList.remove("symb-reach", "symb-host");
    },
  };
}
