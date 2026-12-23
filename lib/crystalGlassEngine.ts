/**
 * CRYSTAL Liquid Glass — Motor Óptico de Refração Real (CardDigital GM)
 *
 * Gera mapas de deslocamento físico (Snell + perfil convexo de cúpula) em SVG
 * para superfícies [glass] aninhadas:
 *  - #gm-crystal-dock-refract  -> Trilho externo do dock (--glass-dome: 0.22, --glass-depth: 1.08)
 *  - #gm-crystal-lens-refract  -> Lente cristalina interna deslizante (--glass-dome: 0.30, --glass-depth: 1.16)
 *  - #gm-crystal-orb-refract   -> Orbes circulares do dock minimizado (--glass-dome: 0.32, --glass-depth: 1.14)
 *
 * Características ópticas fiéis ao preset CRYSTAL (--glass-frost: 0, sheen: 0.82, ior: 1.48, chroma: 0.015):
 *  - Centro cristalino sem névoa leitosa (frost = 0)
 *  - Curvatura convexa nas bordas que refrata e amplia visualmente o conteúdo sob a lente
 *  - Dispersão cromática sutil (R / G / B) nos chanfros da cúpula
 *  - Detecção automática de suporte a backdrop-filter: url(#...) (Chromium desktop & Android)
 *    com fallback especular puro de alta nitidez para iOS Safari / Firefox
 */

export interface CrystalLensSpec {
  id: string;
  width: number;
  height: number;
  radius: number;
  /** Curvatura da cúpula (0.18 - 0.38). Ex: 0.22 rail, 0.30 lens */
  dome: number;
  /** Profundidade óptica / escala de deslocamento. Ex: 1.08 rail, 1.16 lens */
  depth: number;
  /** Índice de refração (IOR). Ex: 1.48 */
  ior: number;
  /** Dispersão cromática RGB. Ex: 0.015 */
  chroma: number;
  /** Escala base em pixels do deslocamento óptico */
  displacementPx: number;
}

const CRYSTAL_SPECS: CrystalLensSpec[] = [
  {
    id: "gm-crystal-dock-refract",
    width: 360,
    height: 66,
    radius: 33,
    dome: 0.22,
    depth: 1.08,
    ior: 1.48,
    chroma: 0.015,
    displacementPx: 8,
  },
  {
    id: "gm-crystal-lens-refract",
    width: 96,
    height: 54,
    radius: 27,
    dome: 0.3,
    depth: 1.16,
    ior: 1.48,
    chroma: 0.015,
    displacementPx: 26,
  },
  {
    id: "gm-crystal-orb-refract",
    width: 64,
    height: 64,
    radius: 32,
    dome: 0.32,
    depth: 1.14,
    ior: 1.48,
    chroma: 0.015,
    displacementPx: 28,
  },
  {
    id: "gm-crystal-bar-refract",
    width: 520,
    height: 44,
    radius: 22,
    dome: 0.2,
    depth: 1.06,
    ior: 1.48,
    chroma: 0.015,
    displacementPx: 7,
  },
  {
    id: "gm-crystal-modal-refract",
    width: 480,
    height: 360,
    radius: 24,
    dome: 0.18,
    depth: 1.05,
    ior: 1.48,
    chroma: 0.014,
    displacementPx: 9,
  },
  {
    id: "gm-crystal-chip-refract",
    width: 140,
    height: 56,
    radius: 16,
    dome: 0.28,
    depth: 1.12,
    ior: 1.48,
    chroma: 0.015,
    displacementPx: 14,
  },
  {
    id: "gm-crystal-card-refract",
    width: 440,
    height: 86,
    radius: 20,
    dome: 0.18,
    depth: 1.06,
    ior: 1.48,
    chroma: 0.014,
    displacementPx: 8,
  },
];

const SVG_CONTAINER_ID = "gm-crystal-glass-defs";
let crystalMounted = false;
let crystalSupportedCache: boolean | null = null;

/**
 * Detecta se o navegador suporta SVG url(#...) dentro de backdrop-filter
 * (Chrome, Edge, Opera, Android Chrome / WebView Chromium).
 */
export function supportsCrystalSvgBackdrop(): boolean {
  if (crystalSupportedCache !== null) return crystalSupportedCache;
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }
  const ua = navigator.userAgent || "";
  const isIOS = /iP(hone|ad|od)/i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  const isSafariOnly = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|Android/i.test(ua);
  const isChromium =
    !isIOS &&
    !isFirefox &&
    !isSafariOnly &&
    (Boolean((window as unknown as { chrome?: unknown }).chrome) ||
      /Chrome|Chromium|Edg|OPR|Android/i.test(ua));

  crystalSupportedCache = isChromium;
  return isChromium;
}

/**
 * Distância com sinal (SDF) para um retângulo com cantos arredondados (cápsula)
 * centrada em (0, 0) com semi-dimensões (bx, by) e raio r.
 */
function roundedRectSdf(px: number, py: number, bx: number, by: number, r: number): number {
  const qx = Math.abs(px) - (bx - r);
  const qy = Math.abs(py) - (by - r);
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  const outside = Math.hypot(outX, outY);
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

/**
 * Gera um mapa de deslocamento físico (canal R = dx, canal G = dy) representando
 * a refração por Lei de Snell através de uma lente de cristal convexa.
 */
function buildConvexDisplacementDataUrl(spec: CrystalLensSpec): string {
  const { width, height, radius, dome, depth, ior } = spec;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const img = ctx.createImageData(width, height);
  const data = img.data;
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const r = Math.min(radius, halfW, halfH);
  // Espessura da zona curva do chanfro proporcional ao --glass-dome
  const bezelWidth = Math.max(6, Math.min(halfH, height * dome * 1.15));
  const iorGain = Math.max(0.25, (ior - 1.0) * depth);
  const eps = 1.0;

  for (let y = 0; y < height; y++) {
    const py = y + 0.5 - halfH;
    for (let x = 0; x < width; x++) {
      const px = x + 0.5 - halfW;
      const dist = roundedRectSdf(px, py, halfW, halfH, r);
      const idx = (y * width + x) * 4;

      if (dist >= 0) {
        // Fora da cápsula: deslocamento neutro (128, 128)
        data[idx] = 128;
        data[idx + 1] = 128;
        data[idx + 2] = 128;
        data[idx + 3] = 255;
        continue;
      }

      // Profundidade para dentro a partir da borda [0 .. bezelWidth]
      const inset = -dist;
      const t = Math.min(1, inset / bezelWidth);

      // Perfil de cúpula óptica: inclinação acentuada na borda, suave e plana no centro (frost=0)
      const slopeCurve = Math.pow(1 - t, 1.85);

      // Leve curvatura global da lente convexa para efeito sutil de ampliação no corpo da lente
      const globalDomeX = (px / halfW) * 0.14 * dome * depth;
      const globalDomeY = (py / halfH) * 0.18 * dome * depth;

      // Gradiente do SDF aponta para fora; a lente refrata raios para dentro (sinal negativo)
      const gx =
        roundedRectSdf(px + eps, py, halfW, halfH, r) -
        roundedRectSdf(px - eps, py, halfW, halfH, r);
      const gy =
        roundedRectSdf(px, py + eps, halfW, halfH, r) -
        roundedRectSdf(px, py - eps, halfW, halfH, r);
      const glen = Math.hypot(gx, gy) || 1;
      const nx = gx / glen;
      const ny = gy / glen;

      const bevelForce = slopeCurve * iorGain;
      const dx = Math.max(-1, Math.min(1, -(nx * bevelForce + globalDomeX)));
      const dy = Math.max(-1, Math.min(1, -(ny * bevelForce + globalDomeY)));

      data[idx] = Math.round(128 + dx * 127);
      data[idx + 1] = Math.round(128 + dy * 127);
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

function createCrystalFilterElement(
  ns: "http://www.w3.org/2000/svg",
  spec: CrystalLensSpec,
  dataUrl: string
): SVGFilterElement {
  const filter = document.createElementNS(ns, "filter");
  filter.id = spec.id;
  filter.setAttribute("x", "0%");
  filter.setAttribute("y", "0%");
  filter.setAttribute("width", "100%");
  filter.setAttribute("height", "100%");
  filter.setAttribute("primitiveUnits", "objectBoundingBox");
  filter.setAttribute("color-interpolation-filters", "sRGB");

  const feImage = document.createElementNS(ns, "feImage");
  feImage.setAttribute("href", dataUrl);
  feImage.setAttributeNS("http://www.w3.org/1999/xlink", "xlink:href", dataUrl);
  feImage.setAttribute("x", "0");
  feImage.setAttribute("y", "0");
  feImage.setAttribute("width", "1");
  feImage.setAttribute("height", "1");
  feImage.setAttribute("preserveAspectRatio", "none");
  feImage.setAttribute("result", "dispMap");
  filter.appendChild(feImage);

  // Dispersão cromática sutil proporcional a --glass-chroma (0.015)
  const baseScale = spec.displacementPx * 0.0044;
  const chromaSpread = Math.max(0.06, spec.chroma * 8.0);
  const scaleR = (baseScale * (1 + chromaSpread)).toFixed(4);
  const scaleG = baseScale.toFixed(4);
  const scaleB = (baseScale * (1 - chromaSpread)).toFixed(4);

  const makeChannel = (
    scale: string,
    matrixValues: string,
    dispResult: string,
    colorResult: string
  ) => {
    const disp = document.createElementNS(ns, "feDisplacementMap");
    disp.setAttribute("in", "SourceGraphic");
    disp.setAttribute("in2", "dispMap");
    disp.setAttribute("scale", scale);
    disp.setAttribute("xChannelSelector", "R");
    disp.setAttribute("yChannelSelector", "G");
    disp.setAttribute("result", dispResult);

    const cm = document.createElementNS(ns, "feColorMatrix");
    cm.setAttribute("in", dispResult);
    cm.setAttribute("type", "matrix");
    cm.setAttribute("values", matrixValues);
    cm.setAttribute("result", colorResult);

    filter.appendChild(disp);
    filter.appendChild(cm);
  };

  makeChannel(
    scaleR,
    "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0",
    "dispR",
    "chanR"
  );
  makeChannel(
    scaleG,
    "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0",
    "dispG",
    "chanG"
  );
  makeChannel(
    scaleB,
    "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0",
    "dispB",
    "chanB"
  );

  // Soma aritmética pura de R + G + B preservando fidelidade cromática 1:1 no centro da lente
  const addRG = document.createElementNS(ns, "feComposite");
  addRG.setAttribute("in", "chanR");
  addRG.setAttribute("in2", "chanG");
  addRG.setAttribute("operator", "arithmetic");
  addRG.setAttribute("k1", "0");
  addRG.setAttribute("k2", "1");
  addRG.setAttribute("k3", "1");
  addRG.setAttribute("k4", "0");
  addRG.setAttribute("result", "chanRG");

  const addRGB = document.createElementNS(ns, "feComposite");
  addRGB.setAttribute("in", "chanRG");
  addRGB.setAttribute("in2", "chanB");
  addRGB.setAttribute("operator", "arithmetic");
  addRGB.setAttribute("k1", "0");
  addRGB.setAttribute("k2", "1");
  addRGB.setAttribute("k3", "1");
  addRGB.setAttribute("k4", "0");
  addRGB.setAttribute("result", "refracted");

  // Restaura alpha original intacto
  const restoreAlpha = document.createElementNS(ns, "feComposite");
  restoreAlpha.setAttribute("in", "refracted");
  restoreAlpha.setAttribute("in2", "SourceGraphic");
  restoreAlpha.setAttribute("operator", "in");
  restoreAlpha.setAttribute("result", "final");

  filter.appendChild(addRG);
  filter.appendChild(addRGB);
  filter.appendChild(restoreAlpha);

  return filter;
}

/**
 * Monta os filtros SVG CRYSTAL Liquid Glass uma única vez no DOM
 * e aplica a classe `gm-crystal-optical` no `<html>` quando suportado.
 */
export function ensureCrystalGlassEngine(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const supported = supportsCrystalSvgBackdrop();
  document.documentElement.classList.toggle("gm-crystal-optical", supported);

  if (!supported) {
    return false;
  }

  if (crystalMounted && document.getElementById(SVG_CONTAINER_ID)) {
    return true;
  }

  try {
    const ns = "http://www.w3.org/2000/svg" as const;
    const existingSvg = document.getElementById(SVG_CONTAINER_ID);
    if (existingSvg) existingSvg.remove();

    const svg = document.createElementNS(ns, "svg");
    svg.id = SVG_CONTAINER_ID;
    svg.setAttribute("aria-hidden", "true");
    svg.style.cssText =
      "position:fixed;width:0;height:0;left:-9999px;top:-9999px;pointer-events:none;overflow:hidden";

    const defs = document.createElementNS(ns, "defs");

    for (const spec of CRYSTAL_SPECS) {
      const dataUrl = buildConvexDisplacementDataUrl(spec);
      if (!dataUrl) continue;
      defs.appendChild(createCrystalFilterElement(ns, spec, dataUrl));
    }

    svg.appendChild(defs);
    document.body.appendChild(svg);
    crystalMounted = true;
    return true;
  } catch {
    document.documentElement.classList.remove("gm-crystal-optical");
    return false;
  }
}
