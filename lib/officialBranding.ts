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
  | "login_top_logo_light_url";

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
  updated_by?: string | null;
  updated_at?: string | null;
}

export const OFFICIAL_BRANDING_STORAGE_KEY = "gm.official_branding.v1";
export const OFFICIAL_BRANDING_EVENT = "gm:official-branding-updated";

export const DEFAULT_OFFICIAL_APP_LOGO =
  "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/LOGO%20APP%20oficial.svg";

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

export async function fetchOfficialBranding(): Promise<OfficialAppBranding> {
  try {
    const [tableRes, fallback] = await Promise.all([
      supabase
        .from("official_app_branding")
        .select("id, menu_logo_url, footer_logo_url, favicon_url, intro_logo_url, login_top_logo_url, updated_by, updated_at")
        .eq("id", "global")
        .maybeSingle(),
      fetchOfficialBrandingFallback(),
    ]);

    const { data, error } = tableRes;

    if (error || !data) {
      if (fallback) {
        writeOfficialBrandingCache(fallback);
        applyOfficialFaviconToDOM(fallback.favicon_url);
        return fallback;
      }
      return readOfficialBrandingCache();
    }

    const cached = readOfficialBrandingCache();
    const merged = normalizeBranding({
      ...cached,
      ...(fallback || {}),
      ...data,
      menu_logo_light_url:
        (data as any).menu_logo_light_url ?? fallback?.menu_logo_light_url ?? cached.menu_logo_light_url ?? null,
      footer_logo_light_url:
        (data as any).footer_logo_light_url ?? fallback?.footer_logo_light_url ?? cached.footer_logo_light_url ?? null,
      intro_logo_light_url:
        (data as any).intro_logo_light_url ?? fallback?.intro_logo_light_url ?? cached.intro_logo_light_url ?? null,
      login_top_logo_light_url:
        (data as any).login_top_logo_light_url ?? fallback?.login_top_logo_light_url ?? cached.login_top_logo_light_url ?? null,
    });

    writeOfficialBrandingCache(merged);
    applyOfficialFaviconToDOM(merged.favicon_url);
    return merged;
  } catch {
    return readOfficialBrandingCache();
  }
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
    updated_by: updatedByEmail,
    updated_at: nowIso,
  };

  // Salva os 5 campos base na tabela official_app_branding (mantendo compatibilidade total com o schema SQL)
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

  const { error } = await supabase
    .from("official_app_branding")
    .upsert(baseTablePayload, { onConflict: "id" })
    .select("id, menu_logo_url, footer_logo_url, favicon_url, intro_logo_url, login_top_logo_url, updated_by, updated_at")
    .single();

  // Persiste sempre o objeto completo (incluindo variantes Modo Claro & Modo Escuro) no bio_config global
  let fallbackError: any = null;
  try {
    await saveOfficialBrandingFallback(fullPayload);
  } catch (fbErr) {
    fallbackError = fbErr;
  }

  if (error && !isMissingTableError(error) && fallbackError) {
    throw error;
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

const ALLOWED_EXTENSIONS = new Set(["svg", "eps", "png", "webp", "ico"]);

function resolveLogoContentType(file: File, ext: string): string {
  if (ext === "svg") return "image/svg+xml";
  if (ext === "eps") return "application/postscript";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "ico") return "image/x-icon";
  return file.type || "application/octet-stream";
}

/**
 * Optimizes raster logos (WEBP/PNG) while preserving maximum sharpness (up to 2048px)
 * and full alpha transparency, using high-quality WebP compression only when it shrinks file size.
 * SVG and EPS vector files are always kept 100% untouched.
 */
async function optimizeRasterLogoHighRes(
  file: File,
  ext: string
): Promise<{ file: File; ext: string }> {
  if (ext !== "webp" && ext !== "png") {
    return { file, ext };
  }
  if (typeof document === "undefined" || typeof window === "undefined") {
    return { file, ext };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        const MAX_DIM = 2048;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (!width || !height) {
          URL.revokeObjectURL(objectUrl);
          resolve({ file, ext });
          return;
        }

        if (width > MAX_DIM || height > MAX_DIM) {
          const ratio = width / height;
          if (width >= height) {
            width = MAX_DIM;
            height = Math.max(1, Math.round(MAX_DIM / ratio));
          } else {
            height = MAX_DIM;
            width = Math.max(1, Math.round(MAX_DIM * ratio));
          }
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({ file, ext });
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (blob && blob.size > 0 && blob.size < file.size) {
              const baseName = file.name.replace(/\.[^/.]+$/, "") || "logo";
              const optimizedFile = new File([blob], `${baseName}.webp`, {
                type: "image/webp",
                lastModified: Date.now(),
              });
              resolve({ file: optimizedFile, ext: "webp" });
            } else {
              resolve({ file, ext });
            }
          },
          "image/webp",
          0.94
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({ file, ext });
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ file, ext });
    };

    img.src = objectUrl;
  });
}

export async function uploadOfficialBrandingAsset(
  slot: OfficialBrandingSlot,
  file: File
): Promise<string> {
  const rawExt = (file.name.split(".").pop() || "").toLowerCase().trim();
  if (!ALLOWED_EXTENSIONS.has(rawExt)) {
    throw new Error("Formato não suportado. Envie arquivos SVG, WEBP, PNG ou EPS.");
  }

  if (file.size > 10 * 1024 * 1024) {
    throw new Error("O arquivo ultrapassa o limite máximo de 10 MB.");
  }

  const optimized = await optimizeRasterLogoHighRes(file, rawExt);
  const uploadFile = optimized.file;
  const finalExt = optimized.ext;

  const contentType = resolveLogoContentType(uploadFile, finalExt);
  const stamp = Date.now();
  const primaryPath = `official/${slot}_${stamp}.${finalExt}`;

  // 1. Tenta enviar para o bucket dedicado 'app-branding'
  const primaryUpload = await supabase.storage
    .from("app-branding")
    .upload(primaryPath, uploadFile, {
      upsert: true,
      contentType,
      cacheControl: "31536000",
    });

  if (!primaryUpload.error) {
    const { data } = supabase.storage.from("app-branding").getPublicUrl(primaryPath);
    return `${data.publicUrl}?v=${stamp}`;
  }

  // 2. Fallback para o bucket já existente 'tenant-assets' sob a pasta oficial do ADM Master
  const fallbackPath = `6f4ee596-eb5e-415f-9189-d571ad85ed95/official-branding/${slot}_${stamp}.${finalExt}`;
  const fallbackUpload = await supabase.storage
    .from("tenant-assets")
    .upload(fallbackPath, uploadFile, {
      upsert: true,
      contentType,
      cacheControl: "31536000",
    });

  if (!fallbackUpload.error) {
    const { data } = supabase.storage.from("tenant-assets").getPublicUrl(fallbackPath);
    return `${data.publicUrl}?v=${stamp}`;
  }

  throw primaryUpload.error || fallbackUpload.error || new Error("Falha ao enviar arquivo para o Storage.");
}
