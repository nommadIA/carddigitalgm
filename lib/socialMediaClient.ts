/**
 * Cliente Frontend — Motor Dedicado de Redes Sociais (/api/media-social)
 * Autenticado via Supabase JWT do usuário logado, com fallback automático para Netlify Functions.
 */
import { supabase } from "./supabase";
import type { MediaCarouselItem, MediaFormatOption } from "./mediaExtractor";

export type SocialPlatform = "youtube" | "instagram" | "facebook" | "tiktok";

export type SocialEngineMode =
  | "video"
  | "audio"
  | "thumbnail"
  | "story"
  | "avatar"
  | "carousel"
  | "all"
  | "photo";

export interface SocialThumbnailVariant {
  id: string;
  label: string;
  resolution: string;
  width: number;
  height: number;
  url: string;
  extension: "jpg" | "png";
}

export interface SocialStoryItem {
  id: string;
  index: number;
  type: "image" | "video";
  title: string;
  thumbnail: string;
  directUrl: string;
  extension: "jpg" | "mp4";
  takenAt?: string;
  duration?: string;
  width?: number;
  height?: number;
}

export interface SocialProfileInfo {
  username: string;
  fullName: string;
  biography?: string;
  isPrivate?: boolean;
  isVerified?: boolean;
  followersCount?: number;
  avatarUrl: string;
  avatarHdUrl: string;
}

export interface SocialExtractResult {
  success: boolean;
  platform: SocialPlatform;
  mode: SocialEngineMode;
  sourceUrl: string;
  title: string;
  author: string;
  thumbnail: string;
  duration?: string;
  platformLabel: string;
  formats: MediaFormatOption[];
  thumbnails?: SocialThumbnailVariant[];
  carouselItems?: MediaCarouselItem[];
  stories?: SocialStoryItem[];
  profile?: SocialProfileInfo;
  note?: string;
  error?: string;
}

const MEDIA_API_BASE = (() => {
  try {
    return String((import.meta as any)?.env?.VITE_MEDIA_API_BASE || "")
      .trim()
      .replace(/\/+$/, "");
  } catch {
    return "";
  }
})();

export function detectSocialPlatformFromInput(raw: string): SocialPlatform | null {
  const v = String(raw || "").trim().toLowerCase();
  if (!v) return null;
  if (v.includes("youtube.com") || v.includes("youtu.be")) return "youtube";
  if (
    v.includes("instagram.com") ||
    v.includes("instagr.am") ||
    v.includes("threads.net") ||
    v.includes("threads.com")
  ) {
    return "instagram";
  }
  if (
    v.includes("facebook.com") ||
    v.includes("fb.watch") ||
    v.includes("fb.com") ||
    v.includes("fb.gg")
  ) {
    return "facebook";
  }
  if (v.includes("tiktok.com")) return "tiktok";
  return null;
}

export async function extractSocialMedia(params: {
  platform: SocialPlatform;
  mode: SocialEngineMode;
  input: string;
}): Promise<SocialExtractResult> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };

  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {}

  const payload = JSON.stringify({
    platform: params.platform,
    mode: params.mode,
    input: params.input.trim(),
  });

  const primaryUrl = `${MEDIA_API_BASE}/api/media-social`;
  let res: Response;
  try {
    res = await fetch(primaryUrl, { method: "POST", headers, body: payload });
  } catch {
    throw new Error("Não foi possível conectar ao Motor de Redes Sociais no servidor.");
  }

  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (!MEDIA_API_BASE && (res.status === 404 || res.status === 405 || ct.includes("text/html"))) {
    try {
      const fb = await fetch("/.netlify/functions/media-api/api/media-social", {
        method: "POST",
        headers,
        body: payload,
      });
      const fbCt = (fb.headers.get("content-type") || "").toLowerCase();
      if (!fbCt.includes("text/html")) {
        res = fb;
      }
    } catch {}
  }

  const data = (await res.json().catch(() => null)) as SocialExtractResult | null;
  if (!data) {
    throw new Error("Resposta inválida do Motor de Redes Sociais.");
  }
  if (!data.success) {
    throw new Error(data.error || "Não foi possível extrair mídia desta solicitação.");
  }
  return data;
}
