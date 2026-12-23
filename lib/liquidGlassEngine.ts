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
  tugToward?: (clientX: number, clientY: number, isOverGap?: boolean) => void;
  handlePointerMove?: (
    clientX: number,
    clientY: number,
    onAnchorChange?: (el: HTMLElement | null) => void
  ) => HTMLElement | null;
  syncLayout?: () => void;
  setPressed?: (pressed: boolean) => void;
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

function measureUnscaledRelativeBox(containerEl: HTMLElement, targetEl: HTMLElement): BoxRect {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = targetEl;
  let reached = false;
  while (node && node !== containerEl) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
    if (node === containerEl) {
      reached = true;
      break;
    }
  }
  if (reached && targetEl.offsetWidth > 0 && targetEl.offsetHeight > 0) {
    return {
      left: x,
      top: y,
      width: targetEl.offsetWidth,
      height: targetEl.offsetHeight,
    };
  }
  return measureRelativeBox(containerEl, targetEl);
}

export function createSymbiosisController(
  containerEl: HTMLElement,
  axis: SymbiosisAxis = "x"
): SymbiosisController {
  const pill =
    containerEl.querySelector<HTMLElement>(":scope > .symb-pill") ||
    containerEl.querySelector<HTMLElement>(".symb-pill");
  const trail =
    containerEl.querySelector<HTMLElement>(":scope > .symb-trail") ||
    containerEl.querySelector<HTMLElement>(".symb-trail");

  const prefersReducedMotion =
    typeof window !== "undefined" &&
    Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const isVertical = axis === "y";

  // Estado físico 120Hz 100% GPU (Apenas 1 escrita de transform por frame)
  const cur = { x: 0, y: 0, w: 0, h: 0, sx: 1, sy: 1, sheenX: 50, sheenY: 14 };
  const vel = { x: 0, y: 0, w: 0, h: 0, sx: 0, sy: 0 };
  const tgt = { x: 0, y: 0, w: 0, h: 0, sx: 1, sy: 1, sheenX: 50, sheenY: 14 };
  let anchor: BoxRect | null = null;
  let anchorEl: HTMLElement | null = null;

  let initialized = false;
  let visible = false;
  let isHoveringState = false;
  let isPressedState = false;
  let isPulling = false;
  let lastWrittenW = -1;
  let lastWrittenH = -1;
  let containerLeft = 0;
  let containerTop = 0;
  let lastCacheTs = 0;
  let detachTimestamp = 0;
  let rafId: number | null = null;
  let lastTs = 0;
  let hoverLeaveTimer: number | null = null;

  // Cache de caixas dos itens do menu para 0ms de reflow durante pointermove
  const itemBoxCache = new Map<HTMLElement, BoxRect>();

  const refreshItemCache = (force = false) => {
    const now = performance.now();
    if (!force && itemBoxCache.size > 0 && now - lastCacheTs < 240) return;
    const cRect = containerEl.getBoundingClientRect();
    containerLeft = cRect.left;
    containerTop = cRect.top;
    lastCacheTs = now;
    itemBoxCache.clear();

    if (!isVertical) return;
    const items = containerEl.querySelectorAll<HTMLElement>(".gm-gsb-item, .gm-gsb-sub");
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      if (el.classList.contains("gm-gsb-sub")) {
        const subsWrap = el.closest<HTMLElement>(".gm-gsb-subs");
        if (subsWrap && subsWrap.getBoundingClientRect().height < 4) continue;
      }
      const box = measureUnscaledRelativeBox(containerEl, el);
      if (box.width > 0 && box.height > 0) {
        itemBoxCache.set(el, box);
      }
    }
    if (anchorEl) {
      const updated = itemBoxCache.get(anchorEl);
      if (updated) anchor = { ...updated };
    }
  };

  const getItemBox = (el: HTMLElement): BoxRect => {
    const cached = itemBoxCache.get(el);
    if (cached && cached.width > 0 && cached.height > 0) return cached;
    const measured = measureUnscaledRelativeBox(containerEl, el);
    if (measured.width > 0 && measured.height > 0) {
      itemBoxCache.set(el, measured);
    }
    return measured;
  };

  const findMagnetItem = (px: number, py: number, useInsetCore: boolean): HTMLElement | null => {
    for (const [el, box] of itemBoxCache.entries()) {
      // Margem vertical interna (núcleo magnético): enquanto o mouse arrasta pelo espaço
      // ou pela borda externa do próximo item (ex: de Orçamentos para Clientes), a cápsula
      // continua grudada esticando como líquido até o cursor atingir o núcleo do próximo item!
      const padY = useInsetCore ? Math.min(11, box.height * 0.31) : 0;
      const padX = useInsetCore ? 4 : 0;
      if (
        px >= box.left + padX &&
        px <= box.left + box.width - padX &&
        py >= box.top + padY &&
        py <= box.top + box.height - padY
      ) {
        return el;
      }
    }
    return null;
  };

  const clearTimers = () => {
    if (hoverLeaveTimer !== null) {
      window.clearTimeout(hoverLeaveTimer);
      hoverLeaveTimer = null;
    }
  };

  const stopLoop = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
    lastTs = 0;
  };

  const triggerSpreadWave = () => {
    if (isVertical || !pill || prefersReducedMotion) return;
    const spread = pill.querySelector<HTMLElement>(".symb-spread");
    if (!spread) return;
    spread.style.setProperty("--symb-ox", `${cur.sheenX.toFixed(1)}%`);
    spread.style.setProperty("--symb-oy", `${cur.sheenY.toFixed(1)}%`);
    spread.classList.remove("is-pulsing");
    void spread.offsetWidth;
    spread.classList.add("is-pulsing");
  };

  const setTargetJellyRest = () => {
    if (isPressedState) {
      // Compressão gelatinosa tátil ao clicar
      tgt.sx = isVertical ? 1.052 : 0.96;
      tgt.sy = isVertical ? 0.80 : 1.032;
      return;
    }
    if (isHoveringState) {
      tgt.sx = isVertical ? 1.016 : 1.025;
      tgt.sy = isVertical ? 1.03 : 1.025;
      return;
    }
    tgt.sx = 1;
    tgt.sy = 1;
  };

  const applyFrame = () => {
    if (!pill) return;

    if (Math.abs(cur.w - lastWrittenW) > 0.25) {
      pill.style.width = `${cur.w.toFixed(1)}px`;
      lastWrittenW = cur.w;
    }
    if (Math.abs(cur.h - lastWrittenH) > 0.25) {
      pill.style.height = `${cur.h.toFixed(1)}px`;
      lastWrittenH = cur.h;
    }

    let sx = cur.sx;
    let sy = cur.sy;

    if (!prefersReducedMotion) {
      if (isVertical) {
        if (!isPulling) {
          // Alongamento líquido de gota durante o salto após desgrudar (preservando volume)
          const vStretchY = Math.min(0.55, Math.abs(vel.y) / 920);
          const vStretchX = Math.min(0.14, Math.abs(vel.x) / 1350);
          sx = cur.sx * (1 + vStretchX - vStretchY * 0.28);
          sy = cur.sy * (1 + vStretchY - vStretchX * 0.28);
        }
      } else {
        const vStretchX = Math.min(0.16, Math.abs(vel.x) / 2100);
        const vStretchY = Math.min(0.14, Math.abs(vel.y) / 2400);
        sx = cur.sx * (1 + vStretchX - vStretchY * 0.34);
        sy = cur.sy * (1 + vStretchY - vStretchX * 0.30);
      }
    }

    // Limites seguros sem corte nas laterais da sidebar, mas com gelatina vertical super evidente
    const clampedSx = Math.max(0.84, Math.min(1.072, sx));
    const clampedSy = Math.max(0.64, Math.min(2.25, sy));

    pill.style.transform = `translate3d(${cur.x.toFixed(2)}px, ${cur.y.toFixed(2)}px, 0) scale(${clampedSx.toFixed(4)}, ${clampedSy.toFixed(4)})`;

    if (!isVertical) {
      pill.style.setProperty("--lg-gx", `${cur.sheenX.toFixed(1)}%`);
      pill.style.setProperty("--lg-gy", `${cur.sheenY.toFixed(1)}%`);
    }
  };

  const stepPhysics = (ts: number) => {
    if (!lastTs) lastTs = ts;
    const rawDt = Math.min(0.028, Math.max(0.003, (ts - lastTs) / 1000));
    lastTs = ts;

    // Sub-stepping (2 passos quando dt > 10ms) garante estabilidade absoluta e fluidez 120Hz sedosa
    const subSteps = rawDt > 0.01 ? 2 : 1;
    const dt = rawDt / subSteps;

    // Enquanto puxa grudado: mola viscosa sincronizada (mesmo K e D) trava a borda oposta 100% imóvel!
    // Ao desgrudar e pousar: molas gelatinosas super evidentes (zeta ~ 0.21) com overshoot líquido e rebote macio!
    const posK = isVertical ? (isPulling ? 340 : 225) : 315;
    const posD = isVertical ? (isPulling ? 28.5 : 12.2) : 20.4;
    const sizeK = isVertical ? 260 : 365;
    const sizeD = isVertical ? 14.5 : 23.2;
    const jellyK = isPressedState ? 480 : isVertical ? (isPulling ? 340 : 195) : 295;
    const jellyD = isPressedState ? 18 : isVertical ? (isPulling ? 28.5 : 6.0) : 17.8;

    for (let s = 0; s < subSteps; s++) {
      const dx = cur.x - tgt.x;
      const dy = cur.y - tgt.y;
      const prevVelY = vel.y;

      vel.x += (-posK * dx - posD * vel.x) * dt;
      vel.y += (-posK * dy - posD * vel.y) * dt;
      cur.x += vel.x * dt;
      cur.y += vel.y * dt;

      // Impacto de pouso gelatinoso: desaceleração no novo item comprime a gota em squash-and-stretch evidente
      if (isVertical && !prefersReducedMotion && !isPressedState && !isPulling) {
        const accelY = (vel.y - prevVelY) / dt;
        if (vel.y * accelY < -4200 && Math.abs(dy) < 24) {
          const brake = Math.min(2.4, Math.abs(vel.y) / 300);
          vel.sy -= brake * 18.0 * dt;
          vel.sx += brake * 5.2 * dt;
        }
      }

      const dw = cur.w - tgt.w;
      const dh = cur.h - tgt.h;
      vel.w += (-sizeK * dw - sizeD * vel.w) * dt;
      vel.h += (-sizeK * dh - sizeD * vel.h) * dt;
      cur.w += vel.w * dt;
      cur.h += vel.h * dt;

      const dsx = cur.sx - tgt.sx;
      const dsy = cur.sy - tgt.sy;
      vel.sx += (-jellyK * dsx - jellyD * vel.sx) * dt;
      vel.sy += (-jellyK * dsy - jellyD * vel.sy) * dt;
      cur.sx += vel.sx * dt;
      cur.sy += vel.sy * dt;
    }

    if (!isVertical) {
      const sheenSmooth = 1 - Math.exp(-18 * rawDt);
      cur.sheenX += (tgt.sheenX - cur.sheenX) * sheenSmooth;
      cur.sheenY += (tgt.sheenY - cur.sheenY) * sheenSmooth;
    }

    const settled =
      Math.abs(cur.x - tgt.x) < 0.04 &&
      Math.abs(cur.y - tgt.y) < 0.04 &&
      Math.abs(vel.x) < 0.08 &&
      Math.abs(vel.y) < 0.08 &&
      Math.abs(cur.w - tgt.w) < 0.08 &&
      Math.abs(cur.h - tgt.h) < 0.08 &&
      Math.abs(vel.w) < 0.1 &&
      Math.abs(vel.h) < 0.1 &&
      Math.abs(cur.sx - tgt.sx) < 0.0006 &&
      Math.abs(cur.sy - tgt.sy) < 0.0006 &&
      Math.abs(vel.sx) < 0.003 &&
      Math.abs(vel.sy) < 0.003 &&
      (isVertical ||
        (Math.abs(cur.sheenX - tgt.sheenX) < 0.12 &&
          Math.abs(cur.sheenY - tgt.sheenY) < 0.12));

    if (settled) {
      cur.x = tgt.x;
      cur.y = tgt.y;
      cur.w = tgt.w;
      cur.h = tgt.h;
      cur.sx = tgt.sx;
      cur.sy = tgt.sy;
      cur.sheenX = tgt.sheenX;
      cur.sheenY = tgt.sheenY;
      vel.x = vel.y = vel.w = vel.h = vel.sx = vel.sy = 0;
      applyFrame();
      stopLoop();
      return;
    }

    applyFrame();
    rafId = window.requestAnimationFrame(stepPhysics);
  };

  const ensureLoop = () => {
    if (prefersReducedMotion) {
      cur.x = tgt.x;
      cur.y = tgt.y;
      cur.w = tgt.w;
      cur.h = tgt.h;
      cur.sx = tgt.sx;
      cur.sy = tgt.sy;
      cur.sheenX = tgt.sheenX;
      cur.sheenY = tgt.sheenY;
      vel.x = vel.y = vel.w = vel.h = vel.sx = vel.sy = 0;
      applyFrame();
      return;
    }
    if (rafId === null) {
      lastTs = 0;
      rafId = window.requestAnimationFrame(stepPhysics);
    }
  };

  const snapImmediate = (box: BoxRect, el: HTMLElement | null) => {
    anchor = { ...box };
    anchorEl = el;
    cur.x = tgt.x = box.left;
    cur.y = tgt.y = box.top;
    cur.w = tgt.w = box.width;
    cur.h = tgt.h = box.height;
    setTargetJellyRest();
    cur.sx = tgt.sx;
    cur.sy = tgt.sy;
    vel.x = vel.y = vel.w = vel.h = vel.sx = vel.sy = 0;
    initialized = true;
    applyFrame();
  };

  const hide = () => {
    clearTimers();
    stopLoop();
    visible = false;
    isHoveringState = false;
    isPressedState = false;
    isPulling = false;
    anchor = null;
    anchorEl = null;
    containerEl.classList.remove("symb-reach", "symb-host", "symb-glide", "symb-hovering");
    if (pill) pill.style.opacity = "0";
    if (trail) trail.style.opacity = "0";
  };

  const setSheen = (xPct: number, yPct: number) => {
    if (!pill || !visible || isVertical) return;
    tgt.sheenX = Math.max(8, Math.min(92, xPct));
    tgt.sheenY = Math.max(8, Math.min(92, yPct));
    ensureLoop();
  };

  const applyAnchoredLiquidPull = (px: number, py: number, forceOutsideItem: boolean) => {
    if (!anchor || prefersReducedMotion || isPressedState) return;

    const cx = anchor.left + anchor.width * 0.5;
    const cy = anchor.top + anchor.height * 0.5;
    const dx = px - cx;
    const dy = py - cy;
    const absDy = Math.abs(dy);
    const deadY = anchor.height * 0.18;

    // Dentro da zona central confortável do item (logo após pousar, respeita janela do rebote gelatinoso)
    if (!forceOutsideItem && (absDy <= deadY || performance.now() - detachTimestamp < 210)) {
      if (isPulling) {
        isPulling = false;
        setTargetJellyRest();
        tgt.x = anchor.left;
        tgt.y = anchor.top;
        ensureLoop();
      }
      return;
    }

    isPulling = true;
    const excessY = Math.max(0, absDy - deadY);
    // Esticamento líquido generoso e super visível (até +44px / ~2.2x) com a borda oposta 100% grudada!
    const maxExtY = Math.min(anchor.height * 1.18, 44);
    const extY = maxExtY * Math.tanh(excessY / (anchor.height * 0.62));
    const dirY = dy >= 0 ? 1 : -1;

    const nextSy = (anchor.height + extY) / anchor.height;
    // Afinamento lateral suave preservando volume enquanto o líquido estica para o próximo item
    const nextSx = Math.max(0.87, 1.016 - (nextSy - 1) * 0.13);

    tgt.sy = nextSy;
    tgt.sx = nextSx;
    // Matemática exata de ancoragem: borda traseira fica 100% colada no item de origem (ex: Orçamentos)
    tgt.y = anchor.top + dirY * (extY * 0.5);
    tgt.x = anchor.left + Math.tanh(dx / 150) * 2.8;
    ensureLoop();
  };

  const tugToward = (clientX: number, clientY: number, isOverGap = false) => {
    if (!pill || !visible || !initialized || !anchor || !isVertical) return;
    refreshItemCache(false);
    const px = clientX - containerLeft + containerEl.scrollLeft;
    const py = clientY - containerTop + containerEl.scrollTop;
    applyAnchoredLiquidPull(px, py, isOverGap);
  };

  const setPressed = (pressed: boolean) => {
    if (isPressedState === pressed) return;
    isPressedState = pressed;
    isPulling = false;
    if (anchor) {
      tgt.x = anchor.left;
      tgt.y = anchor.top;
    }
    setTargetJellyRest();
    if (!prefersReducedMotion && isVertical) {
      if (pressed) {
        vel.sy -= 3.8;
        vel.sx += 1.4;
      } else {
        // Rebote gelatinoso vivo ao soltar o clique
        vel.sy += 5.2;
        vel.sx -= 1.6;
      }
    }
    ensureLoop();
  };

  const glideTo = (targetBtn: HTMLElement | null, isHovering = true) => {
    clearTimers();
    containerEl.classList.remove("symb-reach", "symb-host");
    if (!pill) return;
    if (trail) trail.style.opacity = "0";

    if (!targetBtn) {
      isHoveringState = false;
      isPressedState = false;
      isPulling = false;
      visible = false;
      anchor = null;
      anchorEl = null;
      containerEl.classList.remove("symb-glide", "symb-hovering");
      pill.style.opacity = "0";
      return;
    }

    refreshItemCache(itemBoxCache.size === 0);
    const to = getItemBox(targetBtn);
    if (to.width <= 0 || to.height <= 0) return;

    const prevPullTension = isPulling ? Math.max(0, cur.sy - 1) : 0;
    const prevTop = anchor ? anchor.top : cur.y;
    const prevLeft = anchor ? anchor.left : cur.x;

    isPulling = false;
    isHoveringState = isHovering;
    setTargetJellyRest();

    if (!isHovering) {
      tgt.sheenX = 50;
      tgt.sheenY = 14;
    }

    if (!initialized || !visible) {
      snapImmediate(to, targetBtn);
      visible = true;
      pill.style.opacity = "1";
      containerEl.classList.toggle("symb-hovering", isHovering);
      return;
    }

    const jumpDist = Math.hypot(to.left - prevLeft, to.top - prevTop);
    anchor = { ...to };
    anchorEl = targetBtn;

    if (!prefersReducedMotion && jumpDist > 4) {
      detachTimestamp = performance.now();
      if (isVertical) {
        // Impulso de desgrude + mola gelatinosa SUPER EVIDENTE ao saltar para o novo item!
        const snapIntensity = Math.min(2.2, 0.85 + jumpDist / 68 + prevPullTension * 1.35);
        // Como a gota estava esticada (sy > 1) e desgrudou, gera compressão gelatinosa marcante no pouso
        vel.sy += 4.6 * snapIntensity;
        vel.sx -= 1.45 * snapIntensity;
        if (Math.abs(to.width - cur.w) > 12) {
          vel.sx += 1.0;
        }
      } else {
        const impulse = Math.min(0.85, jumpDist / 300);
        vel.sx += impulse;
        vel.sy -= impulse * 0.35;
      }
    }

    tgt.x = to.left;
    tgt.y = to.top;
    tgt.w = to.width;
    tgt.h = to.height;
    visible = true;
    pill.style.opacity = "1";
    containerEl.classList.add("symb-glide");
    containerEl.classList.toggle("symb-hovering", isHovering);
    ensureLoop();

    if (!isHovering) {
      hoverLeaveTimer = window.setTimeout(() => {
        containerEl.classList.remove("symb-glide", "symb-hovering");
        hoverLeaveTimer = null;
      }, 420);
    }
  };

  // Controle unificado de ponteiro na sidebar:
  // 1) Se já estiver ancorado em um item (ex: Orçamentos), mantém a borda grudada esticando
  //    enquanto o cursor cruza o espaço e a borda do próximo item (ex: Clientes).
  // 2) No instante em que o cursor atinge o núcleo magnético de Clientes, DESGRUDA e salta
  //    com molas gelatinosas super evidentes!
  const handlePointerMove = (
    clientX: number,
    clientY: number,
    onAnchorChange?: (el: HTMLElement | null) => void
  ): HTMLElement | null => {
    if (!pill || !isVertical) return anchorEl;
    refreshItemCache(false);

    const px = clientX - containerLeft + containerEl.scrollLeft;
    const py = clientY - containerTop + containerEl.scrollTop;

    // Quando já estamos interagindo na barra, exige entrar no núcleo magnético do próximo item
    // para que o estiramento líquido e o desgrude fiquem 100% visíveis e deliciosos!
    const useInsetCore = isHoveringState && Boolean(anchorEl);
    const hitEl = findMagnetItem(px, py, useInsetCore);

    if (hitEl && hitEl !== anchorEl) {
      glideTo(hitEl, true);
      onAnchorChange?.(hitEl);
      return hitEl;
    }

    if (hitEl && hitEl === anchorEl && !isHoveringState) {
      isHoveringState = true;
      setTargetJellyRest();
      containerEl.classList.add("symb-glide", "symb-hovering");
      onAnchorChange?.(hitEl);
      ensureLoop();
    }

    if (!anchor || !anchorEl) return null;

    const insideCurrentItem =
      px >= anchor.left &&
      px <= anchor.left + anchor.width &&
      py >= anchor.top &&
      py <= anchor.top + anchor.height;

    applyAnchoredLiquidPull(px, py, !insideCurrentItem);
    return anchorEl;
  };

  const syncLayout = () => {
    refreshItemCache(true);
    if (anchorEl && anchor) {
      tgt.x = anchor.left;
      tgt.y = anchor.top;
      tgt.w = anchor.width;
      tgt.h = anchor.height;
      ensureLoop();
    }
  };

  const settle = (targetBtn?: HTMLElement | null) => {
    clearTimers();
    isPressedState = false;
    isHoveringState = false;
    isPulling = false;
    setTargetJellyRest();
    tgt.sheenX = 50;
    tgt.sheenY = 14;
    containerEl.classList.remove("symb-reach", "symb-host", "symb-hovering");
    if (!pill) return;
    if (trail) trail.style.opacity = "0";
    triggerSpreadWave();

    if (!prefersReducedMotion && isVertical) {
      // Rebote gelatinoso marcante ao confirmar o clique
      vel.sx += 1.6;
      vel.sy -= 4.2;
    }

    if (targetBtn) {
      refreshItemCache(true);
      const to = getItemBox(targetBtn);
      if (to.width > 0 && to.height > 0) {
        anchor = { ...to };
        anchorEl = targetBtn;
        if (!initialized || !visible) {
          snapImmediate(to, targetBtn);
          visible = true;
          pill.style.opacity = "1";
        } else {
          tgt.x = to.left;
          tgt.y = to.top;
          tgt.w = to.width;
          tgt.h = to.height;
          visible = true;
          pill.style.opacity = "1";
          ensureLoop();
        }
        return;
      }
    }
    ensureLoop();
  };

  const moveTo = (targetBtn: HTMLElement | null, animate = true) => {
    clearTimers();
    isPressedState = false;
    isHoveringState = false;
    isPulling = false;
    setTargetJellyRest();
    tgt.sheenX = 50;
    tgt.sheenY = 14;
    containerEl.classList.remove("symb-reach", "symb-host", "symb-glide", "symb-hovering");

    if (!pill) return;
    if (trail) trail.style.opacity = "0";

    if (!targetBtn) {
      visible = false;
      anchor = null;
      anchorEl = null;
      pill.style.opacity = "0";
      return;
    }

    refreshItemCache(true);
    const to = getItemBox(targetBtn);
    if (to.width <= 0 || to.height <= 0) return;

    if (!animate || !initialized || !visible) {
      snapImmediate(to, targetBtn);
      visible = true;
      pill.style.opacity = "1";
      return;
    }

    const prevTop = anchor ? anchor.top : cur.y;
    const prevLeft = anchor ? anchor.left : cur.x;
    const jumpDist = Math.hypot(to.left - prevLeft, to.top - prevTop);
    anchor = { ...to };
    anchorEl = targetBtn;

    if (!prefersReducedMotion && isVertical && jumpDist > 8) {
      detachTimestamp = performance.now();
      const snapIntensity = Math.min(2.0, 0.75 + jumpDist / 78);
      vel.sy += 3.8 * snapIntensity;
      vel.sx -= 1.2 * snapIntensity;
    }

    tgt.x = to.left;
    tgt.y = to.top;
    tgt.w = to.width;
    tgt.h = to.height;
    visible = true;
    pill.style.opacity = "1";
    ensureLoop();
  };

  return {
    moveTo,
    glideTo,
    settle,
    setSheen,
    tugToward,
    handlePointerMove,
    syncLayout,
    setPressed,
    hide,
    destroy: () => {
      clearTimers();
      stopLoop();
      itemBoxCache.clear();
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
