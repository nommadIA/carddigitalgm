import { supabase } from "./supabase";

export type OfficialBrandingSlot =
  | "menu_logo_url"
  | "menu_logo_light_url"
  | "footer_logo_url"
  | "footer_logo_light_url"
  | "favicon_url"
  | "intro_logo_url"
  | "intro_logo_light_url"
  | "login_top_logo_url"
  | "login_top_logo_light_url"
  | "intro_video_mobile_url"
  | "intro_video_desktop_url";

export interface OfficialAppBranding {
  id: string;
  menu_logo_url: string | null;
  menu_logo_light_url: string | null;
  footer_logo_url: string | null;
  footer_logo_light_url: string | null;
  favicon_url: string | null;
  intro_logo_url: string | null;
  intro_logo_light_url: string | null;
  login_top_logo_url: string | null;
  login_top_logo_light_url: string | null;
  intro_video_mobile_url: string | null;
  intro_video_desktop_url: string | null;
  updated_by?: string | null;
  updated_at?: string | null;
}

export const OFFICIAL_BRANDING_STORAGE_KEY = "gm.official_branding.v1";
export const OFFICIAL_BRANDING_EVENT = "gm:official-branding-updated";

export const DEFAULT_OFFICIAL_APP_LOGO =
  "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/LOGO%20APP%20oficial.svg";

export const OFFICIAL_INTRO_VIDEO_VERSION = "v2";

/** Vídeo de abertura oficial otimizado (1080×1920 H.264 High, 513 KB) para smartphones */
export const DEFAULT_OFFICIAL_MOBILE_INTRO_VIDEO = "/assets/intro-mobile-v2.mp4";

/** Vídeo de abertura oficial otimizado (1920×1080 H.264 High, 391 KB) para desktop */
export const DEFAULT_OFFICIAL_DESKTOP_INTRO_VIDEO = "/assets/intro-desktop-v2.mp4";

export const EMPTY_OFFICIAL_BRANDING: OfficialAppBranding = {
  id: "global",
  menu_logo_url: null,
  menu_logo_light_url: null,
  footer_logo_url: null,
  footer_logo_light_url: null,
  favicon_url: null,
  intro_logo_url: null,
  intro_logo_light_url: null,
  login_top_logo_url: null,
  login_top_logo_light_url: null,
  intro_video_mobile_url: null,
  intro_video_desktop_url: null,
  updated_by: null,
  updated_at: null,
};

/**
 * Validates branding URLs to allow only safe http(s) or relative root paths.
 * Blocks javascript:, data:text/html, and malformed protocols.
 */
export function sanitizeBrandingUrl(url?: string | null): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function isEpsFileUrl(url?: string | null): boolean {
  if (!url) return false;
  const clean = url.split("?")[0].toLowerCase();
  return clean.endsWith(".eps");
}

export function isRenderableLogoUrl(url?: string | null): boolean {
  const safe = sanitizeBrandingUrl(url);
  if (!safe) return false;
  return !isEpsFileUrl(safe);
}

export function resolveOfficialLogoForMode(
  darkUrl?: string | null,
  lightUrl?: string | null,
  mode: "dark" | "light" = "dark"
): string | null {
  if (mode === "light") {
    if (isRenderableLogoUrl(lightUrl)) return sanitizeBrandingUrl(lightUrl);
    if (isRenderableLogoUrl(darkUrl)) return sanitizeBrandingUrl(darkUrl);
    return null;
  }
  if (isRenderableLogoUrl(darkUrl)) return sanitizeBrandingUrl(darkUrl);
  if (isRenderableLogoUrl(lightUrl)) return sanitizeBrandingUrl(lightUrl);
  return null;
}

export function isIntroVideoSlot(slot: OfficialBrandingSlot): boolean {
  return slot === "intro_video_mobile_url" || slot === "intro_video_desktop_url";
}

export function isRenderableVideoUrl(url?: string | null): boolean {
  const safe = sanitizeBrandingUrl(url);
  if (!safe) return false;
  const clean = safe.split("?")[0].toLowerCase();
  return clean.endsWith(".mp4") || clean.endsWith(".webm") || clean.endsWith(".mov");
}

export function isCurrentIntroVideoCloudUrl(url?: string | null): boolean {
  const safe = sanitizeBrandingUrl(url);
  if (!safe) return false;
  return /^https?:\/\//i.test(safe) && safe.includes(`_${OFFICIAL_INTRO_VIDEO_VERSION}_`);
}

function normalizeBranding(raw: Partial<OfficialAppBranding> | null | undefined): OfficialAppBranding {
  return {
    id: "global",
    menu_logo_url: sanitizeBrandingUrl(raw?.menu_logo_url),
    menu_logo_light_url: sanitizeBrandingUrl(raw?.menu_logo_light_url),
    footer_logo_url: sanitizeBrandingUrl(raw?.footer_logo_url),
    footer_logo_light_url: sanitizeBrandingUrl(raw?.footer_logo_light_url),
    favicon_url: sanitizeBrandingUrl(raw?.favicon_url),
    intro_logo_url: sanitizeBrandingUrl(raw?.intro_logo_url),
    intro_logo_light_url: sanitizeBrandingUrl(raw?.intro_logo_light_url),
    login_top_logo_url: sanitizeBrandingUrl(raw?.login_top_logo_url),
    login_top_logo_light_url: sanitizeBrandingUrl(raw?.login_top_logo_light_url),
    intro_video_mobile_url: sanitizeBrandingUrl(raw?.intro_video_mobile_url),
    intro_video_desktop_url: sanitizeBrandingUrl(raw?.intro_video_desktop_url),
    updated_by: raw?.updated_by || null,
    updated_at: raw?.updated_at || null,
  };
}

export function readOfficialBrandingCache(): OfficialAppBranding {
  try {
    if (typeof localStorage === "undefined") return EMPTY_OFFICIAL_BRANDING;
    const raw = localStorage.getItem(OFFICIAL_BRANDING_STORAGE_KEY);
    if (!raw) return EMPTY_OFFICIAL_BRANDING;
    return normalizeBranding(JSON.parse(raw));
  } catch {
    return EMPTY_OFFICIAL_BRANDING;
  }
}

export function writeOfficialBrandingCache(branding: OfficialAppBranding): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(OFFICIAL_BRANDING_STORAGE_KEY, JSON.stringify(normalizeBranding(branding)));
  } catch {}
}

export function applyOfficialFaviconToDOM(faviconUrl?: string | null): void {
  if (typeof document === "undefined") return;
  const safe = isRenderableLogoUrl(faviconUrl) ? sanitizeBrandingUrl(faviconUrl) : null;
  if (!safe) return;

  const isSvg = safe.split("?")[0].toLowerCase().endsWith(".svg");
  const mime = isSvg ? "image/svg+xml" : "image/png";

  const existingIcons = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="icon"], link[rel="shortcut icon"]'
  );
  if (existingIcons.length > 0) {
    existingIcons.forEach((link) => {
      link.href = safe;
      if (link.rel === "icon") {
        link.type = mime;
      }
    });
  } else {
    const link = document.createElement("link");
    link.rel = "icon";
    link.type = mime;
    link.href = safe;
    document.head.appendChild(link);
  }

  // Only update apple-touch-icon for raster PNG/WebP (iOS Safari ignores SVG for apple-touch-icon)
  if (!isSvg) {
    const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleIcon) {
      appleIcon.href = safe;
    }
  }
}

const MASTER_TENANT_FALLBACK_ID = "6f4ee596-eb5e-415f-9189-d571ad85ed95";
const BRANDING_MANIFEST_PATH = `${MASTER_TENANT_FALLBACK_ID}/official-branding/branding_manifest.json`;

function isMissingTableError(error: any): boolean {
  const code = String(error?.code || "");
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("official_app_branding") ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

function isMissingColumnError(error: any): boolean {
  const code = String(error?.code || "");
  const msg = String(error?.message || error || "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("column") ||
    msg.includes("schema cache")
  );
}

async function fetchOfficialBrandingManifest(): Promise<OfficialAppBranding | null> {
  try {
    const { data } = supabase.storage
      .from("tenant-assets")
      .getPublicUrl(BRANDING_MANIFEST_PATH);
    if (!data?.publicUrl) return null;
    const res = await fetch(`${data.publicUrl}?t=${Math.floor(Date.now() / 30000)}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = await res.json();
    if (!json || typeof json !== "object") return null;
    return normalizeBranding(json);
  } catch {
    return null;
  }
}

async function saveOfficialBrandingManifest(payload: OfficialAppBranding): Promise<void> {
  const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
  const { error } = await supabase.storage
    .from("tenant-assets")
    .upload(BRANDING_MANIFEST_PATH, blob, {
      upsert: true,
      contentType: "application/json",
      cacheControl: "30",
    });
  if (error) throw error;
}

async function fetchOfficialBrandingFallback(): Promise<OfficialAppBranding | null> {
  try {
    const { data, error } = await supabase
      .from("app_settings")
      .select("bio_config")
      .eq("tenant_id", MASTER_TENANT_FALLBACK_ID)
      .maybeSingle();

    if (error || !data?.bio_config?.official_app_branding) return null;
    return normalizeBranding(data.bio_config.official_app_branding);
  } catch {
    return null;
  }
}

async function saveOfficialBrandingFallback(
  payload: OfficialAppBranding
): Promise<OfficialAppBranding> {
  const { data: existing } = await supabase
    .from("app_settings")
    .select("bio_config")
    .eq("tenant_id", MASTER_TENANT_FALLBACK_ID)
    .maybeSingle();

  const currentBioConfig =
    existing?.bio_config && typeof existing.bio_config === "object"
      ? existing.bio_config
      : {};

  const nextBioConfig = {
    ...currentBioConfig,
    official_app_branding: payload,
  };

  const { error } = await supabase
    .from("app_settings")
    .upsert(
      {
        tenant_id: MASTER_TENANT_FALLBACK_ID,
        bio_config: nextBioConfig,
        updated_at: payload.updated_at || new Date().toISOString(),
      },
      { onConflict: "tenant_id" }
    );

  if (error) throw error;
  return payload;
}

let inFlightOfficialBrandingPromise: Promise<OfficialAppBranding> | null = null;

export async function fetchOfficialBranding(): Promise<OfficialAppBranding> {
  if (inFlightOfficialBrandingPromise) {
    return inFlightOfficialBrandingPromise;
  }

  inFlightOfficialBrandingPromise = (async () => {
    try {
      const [tableRes, manifest] = await Promise.all([
        supabase
          .from("official_app_branding")
          .select("*")
          .eq("id", "global")
          .maybeSingle(),
        fetchOfficialBrandingManifest(),
      ]);

      const { data, error } = tableRes;
      // Só consulta app_settings (payload pesado de bio_config) se nem a tabela nem o manifesto trouxeram variantes claras/vídeos
      const needsSettingsFallback =
        Boolean(error || !data) ||
        (!manifest &&
          !(data as any)?.menu_logo_light_url &&
          !(data as any)?.intro_video_mobile_url);

      const fallback = needsSettingsFallback ? await fetchOfficialBrandingFallback() : null;
      const extendedSource = fallback || manifest;

      if (error || !data) {
        if (extendedSource) {
          writeOfficialBrandingCache(extendedSource);
          applyOfficialFaviconToDOM(extendedSource.favicon_url);
          return extendedSource;
        }
        return readOfficialBrandingCache();
      }

      const cached = readOfficialBrandingCache();
      const merged = normalizeBranding({
        ...cached,
        ...(manifest || {}),
        ...(fallback || {}),
        ...data,
        menu_logo_light_url:
          (data as any).menu_logo_light_url ?? fallback?.menu_logo_light_url ?? manifest?.menu_logo_light_url ?? cached.menu_logo_light_url ?? null,
        footer_logo_light_url:
          (data as any).footer_logo_light_url ?? fallback?.footer_logo_light_url ?? manifest?.footer_logo_light_url ?? cached.footer_logo_light_url ?? null,
        intro_logo_light_url:
          (data as any).intro_logo_light_url ?? fallback?.intro_logo_light_url ?? manifest?.intro_logo_light_url ?? cached.intro_logo_light_url ?? null,
        login_top_logo_light_url:
          (data as any).login_top_logo_light_url ?? fallback?.login_top_logo_light_url ?? manifest?.login_top_logo_light_url ?? cached.login_top_logo_light_url ?? null,
        intro_video_mobile_url:
          (data as any).intro_video_mobile_url ?? fallback?.intro_video_mobile_url ?? manifest?.intro_video_mobile_url ?? cached.intro_video_mobile_url ?? null,
        intro_video_desktop_url:
          (data as any).intro_video_desktop_url ?? fallback?.intro_video_desktop_url ?? manifest?.intro_video_desktop_url ?? cached.intro_video_desktop_url ?? null,
      });

      writeOfficialBrandingCache(merged);
      applyOfficialFaviconToDOM(merged.favicon_url);
      return merged;
    } catch {
      return readOfficialBrandingCache();
    } finally {
      inFlightOfficialBrandingPromise = null;
    }
  })();

  return inFlightOfficialBrandingPromise;
}

export async function saveOfficialBranding(
  patch: Partial<Pick<OfficialAppBranding, OfficialBrandingSlot>>,
  updatedByEmail: string
): Promise<OfficialAppBranding> {
  const nowIso = new Date().toISOString();
  const fullPayload: OfficialAppBranding = {
    id: "global",
    menu_logo_url: sanitizeBrandingUrl(patch.menu_logo_url),
    menu_logo_light_url: sanitizeBrandingUrl(patch.menu_logo_light_url),
    footer_logo_url: sanitizeBrandingUrl(patch.footer_logo_url),
    footer_logo_light_url: sanitizeBrandingUrl(patch.footer_logo_light_url),
    favicon_url: sanitizeBrandingUrl(patch.favicon_url),
    intro_logo_url: sanitizeBrandingUrl(patch.intro_logo_url),
    intro_logo_light_url: sanitizeBrandingUrl(patch.intro_logo_light_url),
    login_top_logo_url: sanitizeBrandingUrl(patch.login_top_logo_url),
    login_top_logo_light_url: sanitizeBrandingUrl(patch.login_top_logo_light_url),
    intro_video_mobile_url: sanitizeBrandingUrl(patch.intro_video_mobile_url),
    intro_video_desktop_url: sanitizeBrandingUrl(patch.intro_video_desktop_url),
    updated_by: updatedByEmail,
    updated_at: nowIso,
  };

  const extendedTablePayload = {
    id: "global",
    menu_logo_url: fullPayload.menu_logo_url,
    footer_logo_url: fullPayload.footer_logo_url,
    favicon_url: fullPayload.favicon_url,
    intro_logo_url: fullPayload.intro_logo_url,
    login_top_logo_url: fullPayload.login_top_logo_url,
    intro_video_mobile_url: fullPayload.intro_video_mobile_url,
    intro_video_desktop_url: fullPayload.intro_video_desktop_url,
    updated_by: updatedByEmail,
    updated_at: nowIso,
  };

  // 1. Tenta salvar com colunas de vídeo na tabela official_app_branding; se o schema SQL ainda não tiver as colunas, salva os 5 campos base + updated_at
  let tableError: any = null;
  const extendedRes = await supabase
    .from("official_app_branding")
    .upsert(extendedTablePayload, { onConflict: "id" })
    .select("*")
    .single();

  if (extendedRes.error) {
    if (isMissingColumnError(extendedRes.error)) {
      const baseTablePayload = {
        id: "global",
        menu_logo_url: fullPayload.menu_logo_url,
        footer_logo_url: fullPayload.footer_logo_url,
        favicon_url: fullPayload.favicon_url,
        intro_logo_url: fullPayload.intro_logo_url,
        login_top_logo_url: fullPayload.login_top_logo_url,
        updated_by: updatedByEmail,
        updated_at: nowIso,
      };
      const baseRes = await supabase
        .from("official_app_branding")
        .upsert(baseTablePayload, { onConflict: "id" })
        .select("id, menu_logo_url, footer_logo_url, favicon_url, intro_logo_url, login_top_logo_url, updated_by, updated_at")
        .single();
      tableError = baseRes.error;
    } else {
      tableError = extendedRes.error;
    }
  }

  // 2. Persiste sempre o objeto completo (variantes Claro/Escuro + vídeos de intro) no bio_config global
  let fallbackError: any = null;
  try {
    await saveOfficialBrandingFallback(fullPayload);
  } catch (fbErr) {
    fallbackError = fbErr;
  }

  // 3. Espelho público em JSON no bucket tenant-assets (garante leitura imediata para 100% dos usuários, inclusive antes do login)
  let manifestError: any = null;
  try {
    await saveOfficialBrandingManifest(fullPayload);
  } catch (mErr) {
    manifestError = mErr;
  }

  if (tableError && !isMissingTableError(tableError) && fallbackError && manifestError) {
    throw tableError;
  }

  const normalized = normalizeBranding(fullPayload);
  writeOfficialBrandingCache(normalized);
  applyOfficialFaviconToDOM(normalized.favicon_url);

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(OFFICIAL_BRANDING_EVENT, { detail: normalized })
    );
  }

  return normalized;
}

const ALLOWED_EXTENSIONS = new Set(["svg", "eps", "png", "webp", "ico", "jpg", "jpeg"]);
const ALLOWED_VIDEO_EXTENSIONS = new Set(["mp4", "webm"]);

export interface OfficialBrandingSlotSpec {
  maxWidth: number;
  maxHeight: number;
  idealLabel: string;
  displayLabel: string;
  aspectHint: string;
  preferPng?: boolean;
  isVideo?: boolean;
}

export const OFFICIAL_BRANDING_SLOT_SPECS: Record<
  OfficialBrandingSlot,
  OfficialBrandingSlotSpec
> = {
  menu_logo_url: {
    maxWidth: 480,
    maxHeight: 120,
    idealLabel: "480 × 120 px",
    displayLabel: "Área exibida: até 168 × 28 px (3x Retina)",
    aspectHint: "Horizontal",
  },
  menu_logo_light_url: {
    maxWidth: 480,
    maxHeight: 120,
    idealLabel: "480 × 120 px",
    displayLabel: "Área exibida: até 168 × 28 px (3x Retina)",
    aspectHint: "Horizontal",
  },
  footer_logo_url: {
    maxWidth: 360,
    maxHeight: 72,
    idealLabel: "360 × 72 px",
    displayLabel: "Área exibida: até 120 × 24 px (3x Retina)",
    aspectHint: "Horizontal compacto",
  },
  footer_logo_light_url: {
    maxWidth: 360,
    maxHeight: 72,
    idealLabel: "360 × 72 px",
    displayLabel: "Área exibida: até 120 × 24 px (3x Retina)",
    aspectHint: "Horizontal compacto",
  },
  intro_logo_url: {
    maxWidth: 720,
    maxHeight: 240,
    idealLabel: "720 × 240 px",
    displayLabel: "Área exibida: até 240 × 56 px (3x Retina)",
    aspectHint: "Horizontal ou ícone central",
  },
  intro_logo_light_url: {
    maxWidth: 720,
    maxHeight: 240,
    idealLabel: "720 × 240 px",
    displayLabel: "Área exibida: até 240 × 56 px (3x Retina)",
    aspectHint: "Horizontal ou ícone central",
  },
  login_top_logo_url: {
    maxWidth: 660,
    maxHeight: 132,
    idealLabel: "660 × 132 px",
    displayLabel: "Área exibida: até 220 × 44 px (3x Retina)",
    aspectHint: "Horizontal",
  },
  login_top_logo_light_url: {
    maxWidth: 660,
    maxHeight: 132,
    idealLabel: "660 × 132 px",
    displayLabel: "Área exibida: até 220 × 44 px (3x Retina)",
    aspectHint: "Horizontal",
  },
  favicon_url: {
    maxWidth: 512,
    maxHeight: 512,
    idealLabel: "512 × 512 px",
    displayLabel: "Ícone 1:1 (aba do navegador, atalhos e alertas)",
    aspectHint: "Quadrado 1:1",
    preferPng: true,
  },
  intro_video_mobile_url: {
    maxWidth: 1080,
    maxHeight: 1920,
    idealLabel: "1080 × 1920 px (9:16)",
    displayLabel: "Tela cheia em smartphones com fade suave nos últimos 0,5s",
    aspectHint: "Vertical MP4 H.264",
    isVideo: true,
  },
  intro_video_desktop_url: {
    maxWidth: 1920,
    maxHeight: 1080,
    idealLabel: "1920 × 1080 px (16:9)",
    displayLabel: "Tela cheia em computadores com fade suave nos últimos 0,5s",
    aspectHint: "Horizontal MP4 H.264",
    isVideo: true,
  },
};

export interface OfficialBrandingUploadResult {
  url: string;
  resized: boolean;
  originalWidth?: number;
  originalHeight?: number;
  finalWidth?: number;
  finalHeight?: number;
  spec: OfficialBrandingSlotSpec;
}

function resolveLogoContentType(file: File, ext: string): string {
  if (ext === "mp4") return "video/mp4";
  if (ext === "webm") return "video/webm";
  if (ext === "svg") return "image/svg+xml";
  if (ext === "eps") return "application/postscript";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "ico") return "image/x-icon";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return file.type || "application/octet-stream";
}

function drawProgressiveDownscale(
  img: HTMLImageElement,
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  let curCanvas: HTMLCanvasElement | HTMLImageElement = img;
  let curW = srcW;
  let curH = srcH;

  // Multi-step halving avoids jagged edges when shrinking large high-res logos
  while (curW * 0.5 > targetW && curH * 0.5 > targetH) {
    const nextW = Math.max(targetW, Math.round(curW * 0.5));
    const nextH = Math.max(targetH, Math.round(curH * 0.5));
    const stepCanvas = document.createElement("canvas");
    stepCanvas.width = nextW;
    stepCanvas.height = nextH;
    const stepCtx = stepCanvas.getContext("2d");
    if (!stepCtx) break;
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = "high";
    stepCtx.clearRect(0, 0, nextW, nextH);
    stepCtx.drawImage(curCanvas, 0, 0, nextW, nextH);
    curCanvas = stepCanvas;
    curW = nextW;
    curH = nextH;
  }

  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = targetW;
  finalCanvas.height = targetH;
  const finalCtx = finalCanvas.getContext("2d");
  if (finalCtx) {
    finalCtx.imageSmoothingEnabled = true;
    finalCtx.imageSmoothingQuality = "high";
    finalCtx.clearRect(0, 0, targetW, targetH);
    finalCtx.drawImage(curCanvas, 0, 0, targetW, targetH);
  }
  return finalCanvas;
}

function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Automatically resizes raster logos (WEBP/PNG/JPG) that exceed the target slot's
 * ideal dimensions while preserving aspect ratio, maximum crispness (progressive downscale),
 * and full alpha transparency. SVG, EPS, and ICO files remain untouched.
 */
async function optimizeRasterLogoForSlot(
  file: File,
  ext: string,
  slot: OfficialBrandingSlot
): Promise<{
  file: File;
  ext: string;
  resized: boolean;
  originalWidth?: number;
  originalHeight?: number;
  finalWidth?: number;
  finalHeight?: number;
}> {
  const isRaster = ext === "webp" || ext === "png" || ext === "jpg" || ext === "jpeg";
  if (!isRaster || typeof document === "undefined" || typeof window === "undefined") {
    return { file, ext, resized: false };
  }

  const spec = OFFICIAL_BRANDING_SLOT_SPECS[slot];

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = async () => {
      try {
        const naturalW = img.naturalWidth || img.width;
        const naturalH = img.naturalHeight || img.height;

        if (!naturalW || !naturalH) {
          URL.revokeObjectURL(objectUrl);
          resolve({ file, ext, resized: false });
          return;
        }

        const needsResize = naturalW > spec.maxWidth || naturalH > spec.maxHeight;
        let targetW = naturalW;
        let targetH = naturalH;

        if (needsResize) {
          const scale = Math.min(spec.maxWidth / naturalW, spec.maxHeight / naturalH);
          targetW = Math.max(1, Math.round(naturalW * scale));
          targetH = Math.max(1, Math.round(naturalH * scale));
        }

        const canvas = drawProgressiveDownscale(img, naturalW, naturalH, targetW, targetH);
        const baseName = file.name.replace(/\.[^/.]+$/, "") || "logo";

        // Five Icon prefers PNG for universal browser favicon, iOS apple-touch-icon, and OS push alerts
        const preferredMime = spec.preferPng ? "image/png" : "image/webp";
        const preferredExt = spec.preferPng ? "png" : "webp";

        let blob = await canvasToBlobAsync(
          canvas,
          preferredMime,
          preferredMime === "image/webp" ? 0.95 : undefined
        );
        let outMime = preferredMime;
        let outExt = preferredExt;

        // Fallback to PNG if browser couldn't encode WebP
        if ((!blob || blob.size === 0 || (preferredMime === "image/webp" && blob.type !== "image/webp")) && preferredMime === "image/webp") {
          blob = await canvasToBlobAsync(canvas, "image/png");
          outMime = "image/png";
          outExt = "png";
        }

        URL.revokeObjectURL(objectUrl);

        if (blob && blob.size > 0 && (needsResize || blob.size < file.size)) {
          const optimizedFile = new File([blob], `${baseName}.${outExt}`, {
            type: outMime,
            lastModified: Date.now(),
          });
          resolve({
            file: optimizedFile,
            ext: outExt,
            resized: needsResize,
            originalWidth: naturalW,
            originalHeight: naturalH,
            finalWidth: targetW,
            finalHeight: targetH,
          });
        } else {
          resolve({
            file,
            ext,
            resized: false,
            originalWidth: naturalW,
            originalHeight: naturalH,
            finalWidth: naturalW,
            finalHeight: naturalH,
          });
        }
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({ file, ext, resized: false });
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ file, ext, resized: false });
    };

    img.src = objectUrl;
  });
}

export async function uploadOfficialBrandingAssetWithMeta(
  slot: OfficialBrandingSlot,
  file: File
): Promise<OfficialBrandingUploadResult> {
  const isVideo = isIntroVideoSlot(slot);
  const rawExt = (file.name.split(".").pop() || "").toLowerCase().trim();

  if (isVideo) {
    if (!ALLOWED_VIDEO_EXTENSIONS.has(rawExt)) {
      throw new Error("Formato de vídeo não suportado. Envie um arquivo MP4 (H.264) ou WEBM.");
    }
    if (file.size > 15 * 1024 * 1024) {
      throw new Error("O vídeo ultrapassa o limite máximo de 15 MB.");
    }
  } else {
    if (!ALLOWED_EXTENSIONS.has(rawExt)) {
      throw new Error("Formato não suportado. Envie arquivos SVG, WEBP, PNG, JPG ou EPS.");
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error("O arquivo ultrapassa o limite máximo de 10 MB.");
    }
  }

  const spec = OFFICIAL_BRANDING_SLOT_SPECS[slot];
  const optimized = isVideo
    ? { file, ext: rawExt, resized: false }
    : await optimizeRasterLogoForSlot(file, rawExt, slot);
  const uploadFile = optimized.file;
  const finalExt = optimized.ext;

  const contentType = resolveLogoContentType(uploadFile, finalExt);
  const stamp = Date.now();
  const fileSuffix = isVideo ? `_${OFFICIAL_INTRO_VIDEO_VERSION}_${stamp}` : `_${stamp}`;
  const primaryPath = `official/${slot}${fileSuffix}.${finalExt}`;
  const fallbackPath = `${MASTER_TENANT_FALLBACK_ID}/official-branding/${slot}${fileSuffix}.${finalExt}`;

  // Para vídeos, envia primeiro para 'tenant-assets' (já habilitado para vídeo/mp4 em produção)
  if (isVideo) {
    const tenantUpload = await supabase.storage
      .from("tenant-assets")
      .upload(fallbackPath, uploadFile, {
        upsert: true,
        contentType,
        cacheControl: "31536000",
      });

    if (!tenantUpload.error) {
      const { data } = supabase.storage.from("tenant-assets").getPublicUrl(fallbackPath);
      return {
        url: `${data.publicUrl}?v=${stamp}`,
        resized: false,
        spec,
      };
    }

    const appBrandingUpload = await supabase.storage
      .from("app-branding")
      .upload(primaryPath, uploadFile, {
        upsert: true,
        contentType,
        cacheControl: "31536000",
      });

    if (!appBrandingUpload.error) {
      const { data } = supabase.storage.from("app-branding").getPublicUrl(primaryPath);
      return {
        url: `${data.publicUrl}?v=${stamp}`,
        resized: false,
        spec,
      };
    }

    throw tenantUpload.error || appBrandingUpload.error || new Error("Falha ao enviar vídeo para o Storage.");
  }

  // 1. Tenta enviar imagens para o bucket dedicado 'app-branding'
  const primaryUpload = await supabase.storage
    .from("app-branding")
    .upload(primaryPath, uploadFile, {
      upsert: true,
      contentType,
      cacheControl: "31536000",
    });

  if (!primaryUpload.error) {
    const { data } = supabase.storage.from("app-branding").getPublicUrl(primaryPath);
    return {
      url: `${data.publicUrl}?v=${stamp}`,
      resized: optimized.resized,
      originalWidth: optimized.originalWidth,
      originalHeight: optimized.originalHeight,
      finalWidth: optimized.finalWidth,
      finalHeight: optimized.finalHeight,
      spec,
    };
  }

  // 2. Fallback para o bucket já existente 'tenant-assets' sob a pasta oficial do ADM Master
  const fallbackUpload = await supabase.storage
    .from("tenant-assets")
    .upload(fallbackPath, uploadFile, {
      upsert: true,
      contentType,
      cacheControl: "31536000",
    });

  if (!fallbackUpload.error) {
    const { data } = supabase.storage.from("tenant-assets").getPublicUrl(fallbackPath);
    return {
      url: `${data.publicUrl}?v=${stamp}`,
      resized: optimized.resized,
      originalWidth: optimized.originalWidth,
      originalHeight: optimized.originalHeight,
      finalWidth: optimized.finalWidth,
      finalHeight: optimized.finalHeight,
      spec,
    };
  }

  throw primaryUpload.error || fallbackUpload.error || new Error("Falha ao enviar arquivo para o Storage.");
}

export async function uploadOfficialBrandingAsset(
  slot: OfficialBrandingSlot,
  file: File
): Promise<string> {
  const result = await uploadOfficialBrandingAssetWithMeta(slot, file);
  return result.url;
}

const INTRO_VIDEOS_SYNC_LOCK_KEY = `gm.intro_videos_synced.${OFFICIAL_INTRO_VIDEO_VERSION}`;
let introVideosSyncInFlight = false;

async function fetchLocalIntroVideoFile(url: string, fileName: string): Promise<File | null> {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) return null;
  const blob = await res.blob();
  if (!blob || blob.size < 1024) return null;
  return new File([blob], fileName, {
    type: "video/mp4",
    lastModified: Date.now(),
  });
}

/**
 * Sincroniza automaticamente os vídeos de intro oficiais otimizados (Mobile 1080×1920 e Desktop 1920×1080)
 * com o Storage e Banco de Dados Supabase quando o ADM Master estiver autenticado,
 * garantindo persistência global em nuvem para todos os usuários.
 */
export async function syncDefaultIntroVideosToSupabase(
  currentBranding: OfficialAppBranding,
  adminEmail: string,
  force = false
): Promise<OfficialAppBranding | null> {
  if (typeof window === "undefined" || introVideosSyncInFlight) return null;

  const needsMobileSync = !isCurrentIntroVideoCloudUrl(currentBranding.intro_video_mobile_url);
  const needsDesktopSync = !isCurrentIntroVideoCloudUrl(currentBranding.intro_video_desktop_url);

  if (!needsMobileSync && !needsDesktopSync) {
    return null;
  }

  if (!force) {
    try {
      if (sessionStorage.getItem(INTRO_VIDEOS_SYNC_LOCK_KEY) === "1") return null;
    } catch {}
  }

  introVideosSyncInFlight = true;
  try {
    const [mobileUrl, desktopUrl] = await Promise.all([
      needsMobileSync
        ? fetchLocalIntroVideoFile(DEFAULT_OFFICIAL_MOBILE_INTRO_VIDEO, "intro-mobile-v2.mp4").then(
            async (file) =>
              file ? (await uploadOfficialBrandingAssetWithMeta("intro_video_mobile_url", file)).url : null
          )
        : Promise.resolve(currentBranding.intro_video_mobile_url),
      needsDesktopSync
        ? fetchLocalIntroVideoFile(DEFAULT_OFFICIAL_DESKTOP_INTRO_VIDEO, "intro-desktop-v2.mp4").then(
            async (file) =>
              file ? (await uploadOfficialBrandingAssetWithMeta("intro_video_desktop_url", file)).url : null
          )
        : Promise.resolve(currentBranding.intro_video_desktop_url),
    ]);

    if (!mobileUrl && !desktopUrl) return null;

    const saved = await saveOfficialBranding(
      {
        ...currentBranding,
        intro_video_mobile_url: mobileUrl || currentBranding.intro_video_mobile_url,
        intro_video_desktop_url: desktopUrl || currentBranding.intro_video_desktop_url,
      },
      adminEmail
    );

    try {
      sessionStorage.setItem(INTRO_VIDEOS_SYNC_LOCK_KEY, "1");
    } catch {}

    return saved;
  } catch {
    return null;
  } finally {
    introVideosSyncInFlight = false;
  }
}

export const syncDefaultMobileIntroVideoToSupabase = syncDefaultIntroVideosToSupabase;
