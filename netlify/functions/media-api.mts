/**
 * Netlify Functions v2 — Motor de Download Serverless (Vídeo, Áudio e Imagem)
 * Roteado via netlify.toml: /api/media-* e /api/health -> /.netlify/functions/media-api
 *
 * Usa Web Request/Response nativo com streaming direto (evita limite de buffer de 6MB)
 * e extratores 100% JavaScript/HTTP (sem depender de processos persistentes em disco).
 */
import crypto from "node:crypto";
import { Ytdl, Client } from "@distube/ytdl-core";
import {
  extractSocialMediaCore,
  type SocialEngineMode,
  type SocialPlatform,
} from "../../server/socialMediaCore.ts";

const MEDIA_USER_CACHE = new Map<string, { id: string; email: string; exp: number }>();

async function verifySupabaseMediaCaller(req: Request): Promise<{ id: string; email: string } | null> {
  const authHeader = (req.headers.get("authorization") || "").trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const token = match ? match[1].trim() : "";
  if (!token || token.length < 20) return null;

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const cached = MEDIA_USER_CACHE.get(tokenHash);
  if (cached && cached.exp > Date.now()) {
    return { id: cached.id, email: cached.email };
  }

  const PUBLIC_FALLBACK_SUPABASE_URL = "https://hbvqfpqnuzvzcvhnickt.supabase.co";
  const PUBLIC_FALLBACK_SUPABASE_ANON_KEY =
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhidnFmcHFudXp2emN2aG5pY2t0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk5OTMxMTYsImV4cCI6MjA4NTU2OTExNn0.xftLYM7LyvJcLfN56G394hqdWJXF7-wCvc10yWVO8D8";

  const supabaseUrl = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || PUBLIC_FALLBACK_SUPABASE_URL
  )
    .trim()
    .replace(/\/+$/, "");
  const apiKey = String(
    process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      PUBLIC_FALLBACK_SUPABASE_ANON_KEY
  ).trim();
  if (!supabaseUrl || !apiKey) return null;

  try {
    const res = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${token}`,
      },
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    const id = String(data?.id || "").trim();
    const email = String(data?.email || "").trim().toLowerCase();
    if (!id) return null;

    if (MEDIA_USER_CACHE.size > 500) {
      const now = Date.now();
      for (const [k, v] of MEDIA_USER_CACHE.entries()) {
        if (v.exp <= now) MEDIA_USER_CACHE.delete(k);
      }
    }
    MEDIA_USER_CACHE.set(tokenHash, { id, email, exp: Date.now() + 60_000 });
    return { id, email };
  } catch {
    return null;
  }
}

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

interface ExtractedFormat {
  id: string;
  type: "video" | "audio" | "image";
  quality: string;
  resolution?: string;
  bitrate?: string;
  extension: "mp4" | "webm" | "mp3" | "m4a" | "jpg" | "png";
  label: string;
  badge: string;
  filesizeApprox?: string;
  directUrl: string;
  isPopular?: boolean;
}

interface MediaCarouselItem {
  index: number;
  type: "image" | "video";
  title: string;
  thumbnail: string;
  directUrl: string;
  imageUrl?: string;
  extension: "jpg" | "png" | "mp4";
  width?: number;
  height?: number;
}

interface ExtractedResponse {
  success: boolean;
  url: string;
  title: string;
  author: string;
  thumbnail: string;
  duration?: string;
  platform: string;
  platformLabel: string;
  detectedMediaKind?: "video" | "audio" | "image";
  isCarousel?: boolean;
  carouselItems?: MediaCarouselItem[];
  formats: ExtractedFormat[];
  error?: string;
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range, Authorization",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Content-Type, Content-Disposition",
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host || !host.includes(".")) return false;
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host === "::" ||
      host === "metadata.google.internal" ||
      host === "metadata" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".localhost") ||
      /^0\./.test(host) ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[0-1]\d|12[0-7])\./.test(host) ||
      /^(fc|fd)[0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host) ||
      /^::ffff:/i.test(host) ||
      /^\d+$/.test(host) ||
      /^0x[0-9a-f]+$/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function detectPlatform(url: string): { platform: string; platformLabel: string } {
  const u = url.toLowerCase();
  if (/\.(jpg|jpeg|png|webp|gif|avif|bmp|svg)(\?|$)/i.test(u)) {
    return { platform: "image", platformLabel: "Imagem Web" };
  }
  if (u.includes("youtube.com") || u.includes("youtu.be")) {
    return {
      platform: "youtube",
      platformLabel: u.includes("/shorts/") ? "YouTube Shorts" : "YouTube",
    };
  }
  if (u.includes("tiktok.com")) {
    return { platform: "tiktok", platformLabel: "TikTok (Sem Marca)" };
  }
  if (u.includes("kwai.com") || u.includes("kw.ai") || u.includes("kuaishou.com")) {
    return { platform: "kwai", platformLabel: "Kwai Vídeo" };
  }
  if (u.includes("instagram.com")) {
    return {
      platform: "instagram",
      platformLabel: u.includes("/stories/")
        ? "Instagram Stories"
        : u.includes("/reel")
        ? "Instagram Reels"
        : "Instagram",
    };
  }
  if (u.includes("twitter.com") || u.includes("x.com")) {
    return { platform: "twitter", platformLabel: "X (Twitter)" };
  }
  if (u.includes("facebook.com") || u.includes("fb.watch") || u.includes("fb.com")) {
    return {
      platform: "facebook",
      platformLabel: u.includes("/reel") ? "Facebook Reels" : u.includes("/photo") ? "Facebook · Foto" : "Facebook",
    };
  }
  if (u.includes("vimeo.com")) {
    return { platform: "vimeo", platformLabel: "Vimeo HD" };
  }
  if (u.includes("pinterest.com") || u.includes("pin.it")) {
    return { platform: "pinterest", platformLabel: "Pinterest" };
  }
  if (
    /(?:pornhub|xvideos\d*|xnxx\d*|xhamster\d*|redtube|youporn|spankbang|eporner|tube8|txxx|beeg|tnaflix|drtuber|hqporner|porntrex|motherless|erome|bunkr|rule34video|youjizz|porn\.com|sunporno|vporn|xtube|thumbzilla|gotporn|4tube|pornone|faphouse|hclips|upornia|voyeurhit|nuvid|empflix|keezmovies|extremetube|slutload|xfreehd|thisvid|sxyprn|daftsex)\./i.test(
      u
    )
  ) {
    if (u.includes("pornhub")) return { platform: "adult", platformLabel: "Pornhub HD" };
    if (u.includes("xvideos")) return { platform: "adult", platformLabel: "XVideos HD" };
    if (u.includes("xnxx")) return { platform: "adult", platformLabel: "XNXX HD" };
    if (u.includes("xhamster")) return { platform: "adult", platformLabel: "xHamster HD" };
    if (u.includes("redtube")) return { platform: "adult", platformLabel: "RedTube HD" };
    if (u.includes("youporn")) return { platform: "adult", platformLabel: "YouPorn HD" };
    if (u.includes("spankbang")) return { platform: "adult", platformLabel: "SpankBang HD" };
    if (u.includes("eporner")) return { platform: "adult", platformLabel: "Eporner 4K" };
    return { platform: "adult", platformLabel: "Mídia Web HD" };
  }
  return { platform: "generic", platformLabel: "Mídia Web" };
}

function extractYouTubeId(url: string): string | null {
  const match = url.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/|live\/))([\w-]{11})/i
  );
  return match ? match[1] : null;
}

function formatDuration(sec?: number | string): string | undefined {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const h = Math.floor(n / 3600);
  const m = Math.floor((n % 3600) / 60);
  const s = Math.floor(n % 60);
  const pad = (v: number) => String(v).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function formatSizeMb(bytes?: number | string): string | undefined {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\\u0026/g, "&")
    .replace(/\\\//g, "/");
}

function sanitizeHeaderFilename(name: string): string {
  const clean = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._ -]/g, "")
    .trim();
  return clean || "media-download";
}

function buildRefererForUrl(targetUrl: string): string | undefined {
  try {
    const host = new URL(targetUrl).hostname.toLowerCase();
    if (host.includes("yt-dl.click") || host.includes("cnv.cx")) {
      return "https://mp3youtube.cc/";
    }
    if (host.includes("rapidcdn")) {
      return "https://snapsave.app/";
    }
    if (host.includes("instagram") || host.includes("cdninstagram")) {
      return "https://www.instagram.com/";
    }
    if (host.includes("fbcdn") || host.includes("facebook")) {
      return "https://www.facebook.com/";
    }
    if (host.includes("tiktok") || host.includes("tikwm")) {
      return "https://www.tiktok.com/";
    }
    if (host.includes("twimg") || host.includes("twitter") || host.includes("x.com")) {
      return "https://x.com/";
    }
    if (host.includes("pinimg") || host.includes("pinterest")) {
      return "https://www.pinterest.com/";
    }
    if (host.includes("vimeo") || host.includes("vimeocdn")) {
      return "https://vimeo.com/";
    }
    if (host.includes("xvideos")) return "https://www.xvideos.com/";
    if (host.includes("xnxx")) return "https://www.xnxx.com/";
    if (host.includes("pornhub") || host.includes("phncdn")) return "https://www.pornhub.com/";
    if (host.includes("xhamster") || host.includes("xhcdn")) return "https://xhamster.com/";
    if (host.includes("redtube") || host.includes("rdtcdn")) return "https://www.redtube.com/";
    if (host.includes("youporn") || host.includes("ypncdn")) return "https://www.youporn.com/";
    if (host.includes("spankbang") || host.includes("sb-cd")) return "https://spankbang.com/";
    if (host.includes("eporner")) return "https://www.eporner.com/";
    return `${new URL(targetUrl).origin}/`;
  } catch {
    return undefined;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 9000,
  maxRedirects = 5
): Promise<Response> {
  let currentUrl = url;
  const wantFollow = init.redirect !== "manual";

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isSafeExternalUrl(currentUrl)) {
      throw new Error("Blocked unsafe target URL");
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(currentUrl, {
        ...init,
        redirect: "manual",
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (wantFollow && res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc) return res;
      const nextUrl = new URL(loc, currentUrl).toString();
      if (!isSafeExternalUrl(nextUrl)) {
        throw new Error("Blocked unsafe redirect target");
      }
      currentUrl = nextUrl;
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        if (init.method && init.method.toUpperCase() === "POST") {
          init = { ...init, method: "GET", body: undefined };
        }
      }
      continue;
    }

    return res;
  }
  throw new Error("Too many redirects");
}

/* ==================== EXTRATORES ESPECÍFICOS ==================== */

async function extractYouTube(cleanUrl: string): Promise<ExtractedResponse | null> {
  const ytId = extractYouTubeId(cleanUrl);
  if (!ytId) return null;
  const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;

  try {
    const ytdl = new Ytdl({
      cookie: (process.env.YT_COOKIES || "").trim() || undefined,
      clients: [Client.Tv, Client.Mweb, Client.WebEmbedded, Client.VisionOS],
      timeoutMs: 10000,
    });
    const info: any = await ytdl.getInfo(watchUrl);
    const details = info?.videoDetails || {};
    const allFormats: any[] = Array.isArray(info?.formats) ? info.formats : [];

    const formats: ExtractedFormat[] = [];

    // 1. Progressive MP4 streams (video + audio muxed — zero FFmpeg needed!)
    const progressiveVideos = allFormats
      .filter((f) => f?.url && f.hasVideo && f.hasAudio && /mp4/i.test(String(f.container || f.mimeType || "")))
      .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));

    const seenHeights = new Set<number>();
    for (const f of progressiveVideos) {
      const h = Number(f.height) || 720;
      if (seenHeights.has(h)) continue;
      seenHeights.add(h);
      formats.push({
        id: `v_${h}`,
        type: "video",
        quality: `${h}p`,
        resolution: `${h}p HD`,
        extension: "mp4",
        label: `MP4 · ${h}p`,
        badge: h >= 1080 ? "FULL HD" : h >= 720 ? "HD 720P" : `${h}P`,
        filesizeApprox: formatSizeMb(f.contentLength),
        directUrl: f.url,
        isPopular: formats.length === 0,
      });
    }

    // Also offer standard HD/Full HD muxed choices resolved via cnv.cx/cnvmp3 on download (never video-only silent adaptive streams!)
    const ensureMuxedVideoOption = (h: number, badge: string) => {
      if (seenHeights.has(h)) return;
      seenHeights.add(h);
      formats.push({
        id: `v_${h}`,
        type: "video",
        quality: `${h}p`,
        resolution: `${h}p HD`,
        extension: "mp4",
        label: `MP4 · ${h}p`,
        badge,
        directUrl: watchUrl,
        isPopular: formats.length === 0,
      });
    };
    ensureMuxedVideoOption(1080, "FULL HD");
    ensureMuxedVideoOption(720, "HD 720P");
    ensureMuxedVideoOption(480, "480P");

    // Always include MP3 audio options resolved cleanly via cnv.cx / cnvmp3
    formats.push(
      {
        id: "a_mp3_320",
        type: "audio",
        quality: "320k",
        bitrate: "320 kbps",
        extension: "mp3",
        label: "MP3 · 320 kbps",
        badge: "ÁUDIO HQ",
        directUrl: watchUrl,
      },
      {
        id: "a_mp3_192",
        type: "audio",
        quality: "192k",
        bitrate: "192 kbps",
        extension: "mp3",
        label: "MP3 · 192 kbps",
        badge: "PADRÃO",
        directUrl: watchUrl,
      }
    );

    // 2. Native audio streams (M4A / WebM — instant direct download, no FFmpeg transcoding!)
    const audioStreams = allFormats
      .filter((f) => f?.url && !f.hasVideo && f.hasAudio)
      .sort((a, b) => {
        const aM4a = /mp4|m4a/i.test(String(a.container || a.mimeType || "")) ? 1 : 0;
        const bM4a = /mp4|m4a/i.test(String(b.container || b.mimeType || "")) ? 1 : 0;
        if (aM4a !== bM4a) return bM4a - aM4a;
        return (Number(b.audioBitrate) || 0) - (Number(a.audioBitrate) || 0);
      });

    const seenAudio = new Set<string>();
    for (const af of audioStreams) {
      const br = Number(af.audioBitrate) || 128;
      const isM4a = /mp4|m4a/i.test(String(af.container || af.mimeType || ""));
      const ext: "m4a" | "webm" = isM4a ? "m4a" : "webm";
      const key = `${ext}_${br}`;
      if (seenAudio.has(key) || seenAudio.size >= 3) continue;
      seenAudio.add(key);
      formats.push({
        id: `a_${ext}_${br}`,
        type: "audio",
        quality: `${br}k`,
        bitrate: `${br} kbps`,
        extension: ext,
        label: `${ext.toUpperCase()} · ${br} kbps`,
        badge: br >= 160 ? "ÁUDIO HQ" : "ÁUDIO",
        filesizeApprox: formatSizeMb(af.contentLength),
        directUrl: af.url,
      });
    }

    const thumb =
      details?.thumbnails?.slice(-1)?.[0]?.url ||
      `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;

    // Thumbnail image option
    formats.push({
      id: "i_thumb",
      type: "image",
      quality: "hd",
      resolution: "Thumbnail HD",
      extension: "jpg",
      label: "JPG · Capa HD",
      badge: "CAPA HD",
      directUrl: `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`,
    });

    if (formats.length > 0) {
      return {
        success: true,
        url: watchUrl,
        title: details.title || "Vídeo do YouTube",
        author: details.author?.name || details.ownerChannelName || "YouTube",
        thumbnail: thumb,
        duration: formatDuration(details.lengthSeconds),
        platform: "youtube",
        platformLabel: "YouTube",
        detectedMediaKind: "video",
        formats,
      };
    }
  } catch (err) {
    console.warn("[Netlify MediaEngine] ytdl-core warning:", (err as Error)?.message);
  }

  // Fallback via Cobalt (if configured in Netlify env) or oEmbed metadata
  const cobalt = await tryCobaltExtract(watchUrl, "youtube", "YouTube");
  if (cobalt) return cobalt;

  try {
    const oembedRes = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
      { headers: { "User-Agent": USER_AGENT } },
      5000
    );
    if (oembedRes.ok) {
      const oe: any = await oembedRes.json();
      return {
        success: true,
        url: watchUrl,
        title: oe.title || "Vídeo do YouTube",
        author: oe.author_name || "YouTube",
        thumbnail: oe.thumbnail_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
        platform: "youtube",
        platformLabel: "YouTube",
        detectedMediaKind: "video",
        formats: [
          {
            id: "v_720",
            type: "video",
            quality: "720p",
            resolution: "720p HD",
            extension: "mp4",
            label: "MP4 · 720p HD",
            badge: "HD",
            directUrl: watchUrl,
            isPopular: true,
          },
          {
            id: "a_m4a",
            type: "audio",
            quality: "192k",
            bitrate: "192 kbps",
            extension: "m4a",
            label: "M4A · Áudio Original",
            badge: "ÁUDIO HQ",
            directUrl: watchUrl,
          },
          {
            id: "i_thumb",
            type: "image",
            quality: "hd",
            resolution: "Capa HD",
            extension: "jpg",
            label: "JPG · Capa do Vídeo",
            badge: "IMAGEM",
            directUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
          },
        ],
      };
    }
  } catch {}

  return null;
}

async function extractTikTok(cleanUrl: string): Promise<ExtractedResponse | null> {
  try {
    const res = await fetchWithTimeout(
      `https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}&hd=1`,
      { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } },
      8000
    );
    if (res.ok) {
      const json: any = await res.json();
      const d = json?.data;
      if (d && (d.hdplay || d.play || d.music || Array.isArray(d.images))) {
        const formats: ExtractedFormat[] = [];
        if (d.hdplay) {
          formats.push({
            id: "v_hd",
            type: "video",
            quality: "1080p",
            resolution: "HD Sem Marca",
            extension: "mp4",
            label: "MP4 · HD Sem Marca",
            badge: "HD SEM MARCA",
            filesizeApprox: formatSizeMb(d.hd_size),
            directUrl: d.hdplay,
            isPopular: true,
          });
        }
        if (d.play && d.play !== d.hdplay) {
          formats.push({
            id: "v_sd",
            type: "video",
            quality: "720p",
            resolution: "Padrão Sem Marca",
            extension: "mp4",
            label: "MP4 · Padrão Sem Marca",
            badge: "SEM MARCA",
            filesizeApprox: formatSizeMb(d.size),
            directUrl: d.play,
            isPopular: formats.length === 0,
          });
        }
        if (d.music) {
          formats.push({
            id: "a_mp3",
            type: "audio",
            quality: "192k",
            bitrate: "192 kbps",
            extension: "mp3",
            label: "MP3 · Áudio Original",
            badge: "ÁUDIO",
            directUrl: d.music,
          });
        }
        if (Array.isArray(d.images) && d.images.length > 0) {
          d.images.slice(0, 6).forEach((imgUrl: string, idx: number) => {
            formats.push({
              id: `i_slide_${idx + 1}`,
              type: "image",
              quality: "original",
              resolution: `Foto ${idx + 1}`,
              extension: "jpg",
              label: `JPG · Foto ${idx + 1} Original`,
              badge: "ORIGINAL",
              directUrl: imgUrl,
              isPopular: formats.length === 0 && idx === 0,
            });
          });
        } else if (d.cover || d.origin_cover) {
          formats.push({
            id: "i_cover",
            type: "image",
            quality: "hd",
            resolution: "Capa Original",
            extension: "jpg",
            label: "JPG · Capa Original",
            badge: "CAPA",
            directUrl: d.origin_cover || d.cover,
          });
        }

        if (formats.length > 0) {
          return {
            success: true,
            url: cleanUrl,
            title: (d.title || "Vídeo TikTok").slice(0, 120),
            author: d.author?.nickname || d.author?.unique_id || "TikTok",
            thumbnail: d.origin_cover || d.cover || "",
            duration: formatDuration(d.duration),
            platform: "tiktok",
            platformLabel: "TikTok (Sem Marca)",
            detectedMediaKind: Array.isArray(d.images) && d.images.length > 0 && !d.play ? "image" : "video",
            formats,
          };
        }
      }
    }
  } catch (err) {
    console.warn("[Netlify MediaEngine] TikWM warning:", (err as Error)?.message);
  }
  return null;
}

async function extractTwitter(cleanUrl: string): Promise<ExtractedResponse | null> {
  try {
    const match = cleanUrl.match(/(?:twitter\.com|x\.com)\/([^/]+)\/status\/(\d+)/i);
    if (!match) return null;
    const [, handle, statusId] = match;
    const res = await fetchWithTimeout(
      `https://api.fxtwitter.com/${handle}/status/${statusId}`,
      { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } },
      7000
    );
    if (!res.ok) return null;
    const json: any = await res.json();
    const tweet = json?.tweet;
    if (!tweet) return null;

    const formats: ExtractedFormat[] = [];
    const videos: any[] = tweet?.media?.videos || [];
    const photos: any[] = tweet?.media?.photos || [];

    for (const v of videos) {
      const variants: any[] = Array.isArray(v.variants)
        ? v.variants.filter((x: any) => x?.url && /mp4/i.test(String(x.content_type || x.url)))
        : [];
      variants.sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
      if (variants.length > 0) {
        variants.slice(0, 3).forEach((vr, idx) => {
          const labelQ = idx === 0 ? "1080p" : idx === 1 ? "720p" : "480p";
          formats.push({
            id: `v_tw_${idx}`,
            type: "video",
            quality: labelQ,
            resolution: idx === 0 ? "HD Original" : labelQ,
            extension: "mp4",
            label: `MP4 · ${idx === 0 ? "HD Original" : labelQ}`,
            badge: idx === 0 ? "HD ORIGINAL" : labelQ.toUpperCase(),
            directUrl: vr.url,
            isPopular: idx === 0,
          });
        });
      } else if (v.url) {
        formats.push({
          id: "v_tw_0",
          type: "video",
          quality: "hd",
          resolution: "HD Original",
          extension: "mp4",
          label: "MP4 · HD Original",
          badge: "HD",
          directUrl: v.url,
          isPopular: true,
        });
      }
    }

    const carouselItems: MediaCarouselItem[] = [];
    photos.forEach((p, idx) => {
      if (!p?.url) return;
      const hiRes = p.url.includes("?") ? `${p.url}&name=orig` : `${p.url}?name=orig`;
      if (!isSafeExternalUrl(hiRes)) return;
      formats.push({
        id: `i_tw_${idx}`,
        type: "image",
        quality: "original",
        resolution: "Original 4K",
        extension: "jpg",
        label: `JPG · Foto ${idx + 1} Original`,
        badge: "ORIGINAL",
        directUrl: hiRes,
        isPopular: formats.length === 0 && idx === 0,
      });
      carouselItems.push({
        index: carouselItems.length + 1,
        type: "image",
        title: `${(tweet.text || `Post de @${handle}`).slice(0, 90)} · Imagem ${String(carouselItems.length + 1).padStart(2, "0")}`,
        thumbnail: hiRes,
        directUrl: hiRes,
        imageUrl: hiRes,
        extension: "jpg",
        width: p.width,
        height: p.height,
      });
    });

    if (formats.length > 0) {
      const isCarousel = carouselItems.length > 1;
      return {
        success: true,
        url: cleanUrl,
        title: (tweet.text || `Post de @${handle}`).slice(0, 110),
        author: tweet.author?.name || `@${handle}`,
        thumbnail: videos[0]?.thumbnail_url || photos[0]?.url || tweet.author?.avatar_url || "",
        duration: formatDuration(videos[0]?.duration),
        platform: "twitter",
        platformLabel: isCarousel ? `X · Galeria (${carouselItems.length})` : "X (Twitter)",
        detectedMediaKind: videos.length > 0 ? "video" : "image",
        isCarousel,
        carouselItems: isCarousel ? carouselItems : undefined,
        formats,
      };
    }
  } catch {}
  return null;
}

async function extractInstagram(cleanUrl: string): Promise<ExtractedResponse | null> {
  if (/instagram\.com\/stories\//i.test(cleanUrl)) {
    return await extractViaCliptoServerless(cleanUrl, "instagram", "Instagram Stories");
  }
  const match = cleanUrl.match(
    /instagram\.com\/(?:[^\/?#]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i
  );
  if (!match) return null;
  const pathKind = match[1].toLowerCase();
  const shortcode = match[2];
  const embedPaths = pathKind.startsWith("reel")
    ? [
        `https://www.instagram.com/reel/${shortcode}/embed/captioned/`,
        `https://www.instagram.com/p/${shortcode}/embed/captioned/`,
      ]
    : [`https://www.instagram.com/p/${shortcode}/embed/captioned/`];

  for (const embedUrl of embedPaths) {
    for (const ua of [
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "WhatsApp/2.23.20.0",
      USER_AGENT,
    ]) {
      try {
        const res = await fetchWithTimeout(
          embedUrl,
          {
            headers: {
              "User-Agent": ua,
              "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
              Referer: "https://www.instagram.com/",
            },
            redirect: "follow",
          },
          8000
        );
        if (!res.ok) continue;
      const html = await res.text();
      const ctxMatch = html.match(/"contextJSON":"((?:[^"\\]|\\.)*)"/);
      if (!ctxMatch?.[1]) continue;
      const parsed = JSON.parse(JSON.parse(`"${ctxMatch[1]}"`));
      const media = parsed?.gql_data?.shortcode_media;
      if (!media) continue;

      const pickImg = (node: any): string => {
        const list: any[] = Array.isArray(node?.display_resources) ? node.display_resources : [];
        const best = [...list]
          .filter((r) => typeof r?.src === "string" && isSafeExternalUrl(r.src))
          .sort(
            (a, b) =>
              Number(b.config_width || 0) * Number(b.config_height || 0) -
              Number(a.config_width || 0) * Number(a.config_height || 0)
          )[0];
        if (best?.src) return best.src;
        return typeof node?.display_url === "string" && isSafeExternalUrl(node.display_url)
          ? node.display_url
          : "";
      };

      const owner = media?.owner?.username ? `@${media.owner.username}` : "Instagram";
      const rawCap = media?.edge_media_to_caption?.edges?.[0]?.node?.text || "";
      const caption =
        String(rawCap)
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)[0]
          ?.slice(0, 100) || "";

      const edges: any[] = Array.isArray(media?.edge_sidecar_to_children?.edges)
        ? media.edge_sidecar_to_children.edges
        : [];
      const carouselItems: MediaCarouselItem[] = [];
      for (const edge of edges) {
        const node = edge?.node;
        if (!node) continue;
        const imgUrl = pickImg(node);
        const vidUrl =
          node.is_video && typeof node.video_url === "string" && isSafeExternalUrl(node.video_url)
            ? node.video_url
            : "";
        if (!imgUrl && !vidUrl) continue;
        const idx = carouselItems.length + 1;
        carouselItems.push({
          index: idx,
          type: vidUrl ? "video" : "image",
          title: `${caption || `Post ${owner}`} · Imagem ${String(idx).padStart(2, "0")}`,
          thumbnail: imgUrl || vidUrl,
          directUrl: vidUrl || imgUrl,
          imageUrl: imgUrl || undefined,
          extension: vidUrl ? "mp4" : "jpg",
          width: Number(node?.dimensions?.width) || undefined,
          height: Number(node?.dimensions?.height) || undefined,
        });
      }

      const coverImg = carouselItems[0]?.imageUrl || carouselItems[0]?.thumbnail || pickImg(media);
      const videoUrl =
        (media.is_video && typeof media.video_url === "string" && isSafeExternalUrl(media.video_url)
          ? media.video_url
          : "") ||
        carouselItems.find((c) => c.type === "video")?.directUrl ||
        "";
      const formats: ExtractedFormat[] = [];
      if (videoUrl) {
        formats.push({
          id: "v_ig_hd",
          type: "video",
          quality: "1080p",
          resolution: "Full HD",
          extension: "mp4",
          label: "MP4 · Full HD",
          badge: "FULL HD",
          directUrl: videoUrl,
          isPopular: true,
        });
        formats.push({
          id: "a_ig_audio",
          type: "audio",
          quality: "192k",
          bitrate: "Original",
          extension: "m4a",
          label: "M4A · Áudio do Reel",
          badge: "ÁUDIO",
          directUrl: videoUrl,
        });
      }
      if (coverImg) {
        formats.push({
          id: "i_ig_orig",
          type: "image",
          quality: "8k",
          resolution: "Original HQ",
          extension: "jpg",
          label: "JPG · Original HQ",
          badge: "ORIGINAL",
          directUrl: coverImg,
          isPopular: formats.length === 0,
        });
      }
      if (formats.length === 0) continue;

      const isCarousel = carouselItems.length > 1;
      if (!videoUrl && pathKind.startsWith("reel") && !isCarousel) {
        const cliptoReel = await extractViaCliptoServerless(cleanUrl, "instagram", "Instagram Reels");
        if (cliptoReel && cliptoReel.formats.some((f) => f.type === "video")) {
          return {
            ...cliptoReel,
            title: caption || cliptoReel.title,
            author: owner !== "Instagram" ? owner : cliptoReel.author,
            thumbnail: coverImg || cliptoReel.thumbnail,
          };
        }
      }
      return {
        success: true,
        url: cleanUrl,
        title: caption || (isCarousel ? `Carrossel de ${owner} (${carouselItems.length})` : `Post de ${owner}`),
        author: owner,
        thumbnail: coverImg,
        platform: "instagram",
        platformLabel: isCarousel
          ? `Instagram · Carrossel (${carouselItems.length})`
          : videoUrl || pathKind.startsWith("reel")
          ? "Instagram Reels"
          : "Instagram · Foto",
        detectedMediaKind: videoUrl && !isCarousel ? "video" : "image",
        isCarousel,
        carouselItems: isCarousel ? carouselItems : undefined,
        formats,
      };
      } catch {}
    }
  }
  return await extractViaCliptoServerless(cleanUrl, "instagram", pathKind.startsWith("reel") ? "Instagram Reels" : "Instagram");
}

async function extractFacebookServerless(cleanUrl: string, platformLabel: string): Promise<ExtractedResponse | null> {
  const clipto = await extractViaCliptoServerless(cleanUrl, "facebook", platformLabel);
  if (clipto && clipto.formats.length > 0) return clipto;

  const candidateUrls = [cleanUrl];
  if (/facebook\.com\/(watch|reel|share|.*\/videos)/i.test(cleanUrl) || /fb\.watch/i.test(cleanUrl)) {
    candidateUrls.push(`https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(cleanUrl)}&show_text=0`);
  }

  for (const target of candidateUrls) {
    try {
      const res = await fetchWithTimeout(
        target,
        {
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
            "Sec-Fetch-Dest": "document",
            "Sec-Fetch-Mode": "navigate",
          },
        },
        8500
      );
      if (!res.ok) continue;
      const html = await res.text();
      const formats: ExtractedFormat[] = [];
      const seen = new Set<string>();
      const pushVid = (raw: string, quality: string, label: string, badge: string) => {
        const u = decodeHtmlEntities(raw).replace(/\\u0025/g, "%");
        if (!u || seen.has(u) || !isSafeExternalUrl(u)) return;
        seen.add(u);
        formats.push({
          id: `v_fb_${formats.length + 1}`,
          type: "video",
          quality,
          resolution: label,
          extension: "mp4",
          label: `MP4 · ${label}`,
          badge,
          directUrl: u,
          isPopular: formats.length === 0,
        });
      };

      const hdPatterns = [
        /"browser_native_hd_url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
        /"playable_url_quality_hd"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
        /"hd_src(?:_no_ratelimit)?"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
      ];
      for (const rx of hdPatterns) {
        for (const m of html.matchAll(rx)) {
          pushVid(m[1], "1080p", "HD Original", "HD ORIGINAL");
        }
      }

      const sdPatterns = [
        /"browser_native_sd_url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
        /"playable_url"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
        /"sd_src(?:_no_ratelimit)?"\s*:\s*"(https?:\\?\/\\?\/[^"]+)"/gi,
      ];
      for (const rx of sdPatterns) {
        for (const m of html.matchAll(rx)) {
          pushVid(m[1], "720p", "Padrão", "SD");
        }
      }

      const ogImg =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1] ||
        "";
      const cleanImg = ogImg ? decodeHtmlEntities(ogImg) : "";

      if (formats.length > 0) {
        formats.push({
          id: "a_fb_audio",
          type: "audio",
          quality: "192k",
          bitrate: "Original",
          extension: "m4a",
          label: "M4A · Áudio Original",
          badge: "ÁUDIO",
          directUrl: formats[0].directUrl,
        });
      }
      if (cleanImg && isSafeExternalUrl(cleanImg)) {
        formats.push({
          id: "i_fb_orig",
          type: "image",
          quality: "original",
          resolution: "Original HD",
          extension: "jpg",
          label: "JPG · Imagem Original",
          badge: "IMAGEM HD",
          directUrl: cleanImg,
          isPopular: formats.length === 0,
        });
      }

      if (formats.length > 0) {
        const ogTitle =
          html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
          html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
          "Vídeo do Facebook";
        const hasVideo = formats.some((f) => f.type === "video");
        return {
          success: true,
          url: cleanUrl,
          title: decodeHtmlEntities(ogTitle).slice(0, 120),
          author: "Facebook",
          thumbnail: cleanImg,
          platform: "facebook",
          platformLabel: hasVideo ? platformLabel : "Facebook · Foto",
          detectedMediaKind: hasVideo ? "video" : "image",
          formats,
        };
      }
    } catch {}
  }
  return null;
}

async function extractAdultSiteServerless(cleanUrl: string, platformLabel: string): Promise<ExtractedResponse | null> {
  const lower = cleanUrl.toLowerCase();
  const formats: ExtractedFormat[] = [];
  const seen = new Set<string>();
  const addMp4 = (rawUrl: string, qualityLabel: string, badge: string) => {
    const u = decodeHtmlEntities(rawUrl).trim();
    if (!u || seen.has(u) || !isSafeExternalUrl(u) || /\.m3u8(\?|$)/i.test(u)) return;
    seen.add(u);
    formats.push({
      id: `v_ad_${formats.length + 1}`,
      type: "video",
      quality: qualityLabel.toLowerCase(),
      resolution: qualityLabel,
      extension: "mp4",
      label: `MP4 · ${qualityLabel}`,
      badge,
      directUrl: u,
      isPopular: formats.length === 0,
    });
  };

  try {
    const res = await fetchWithTimeout(
      cleanUrl,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9,pt-BR;q=0.8",
          Cookie: "age_verified=1; accessAgeDisclaimerPH=1; platform=pc",
        },
      },
      9000
    );
    if (res.ok) {
      const html = await res.text();
      const titleTag =
        html.match(/html5player\.setVideoTitle\(['"]([^'"]+)['"]\)/i)?.[1] ||
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] ||
        platformLabel;
      const thumb =
        html.match(/html5player\.setThumbUrl169\(['"]([^'"]+)['"]\)/i)?.[1] ||
        html.match(/html5player\.setThumbUrl\(['"]([^'"]+)['"]\)/i)?.[1] ||
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        "";

      // 1. XVideos / XNXX direct MP4 extractor
      if (lower.includes("xvideos") || lower.includes("xnxx")) {
        const hi = html.match(/html5player\.setVideoUrlHigh\(['"](https?:[^'"]+)['"]\)/i)?.[1];
        const lo = html.match(/html5player\.setVideoUrlLow\(['"](https?:[^'"]+)['"]\)/i)?.[1];
        if (hi) addMp4(hi, "HD Original", "HD");
        if (lo) addMp4(lo, "SD Padrão", "SD");
      }

      // 2. Pornhub / RedTube / YouPorn mediaDefinitions extractor
      if (lower.includes("pornhub") || lower.includes("redtube") || lower.includes("youporn")) {
        const medMatch = html.match(/"mediaDefinitions"\s*:\s*(\[[\s\S]*?\])\s*,\s*"/);
        if (medMatch?.[1]) {
          try {
            const defs: any[] = JSON.parse(medMatch[1]);
            for (const def of defs) {
              const vUrl = typeof def?.videoUrl === "string" ? decodeHtmlEntities(def.videoUrl) : "";
              if (!vUrl || !isSafeExternalUrl(vUrl)) continue;
              if (String(def?.format || "").toLowerCase() === "mp4") {
                if (/\.mp4(\?|$)/i.test(vUrl)) {
                  const q = Array.isArray(def.quality) ? String(def.quality[0] || "720") : String(def.quality || "720");
                  addMp4(vUrl, `${q}p`, Number(q) >= 1080 ? "FULL HD" : "HD");
                } else {
                  // Pornhub returns a JSON endpoint listing MP4 resolutions
                  try {
                    const mRes = await fetchWithTimeout(
                      vUrl,
                      { headers: { "User-Agent": USER_AGENT, Referer: cleanUrl, Accept: "application/json" } },
                      6000
                    );
                    if (mRes.ok) {
                      const list: any = await mRes.json().catch(() => null);
                      if (Array.isArray(list)) {
                        list
                          .filter((x) => typeof x?.videoUrl === "string" && isSafeExternalUrl(x.videoUrl))
                          .sort((a, b) => (Number(b.quality) || 0) - (Number(a.quality) || 0))
                          .forEach((x) => {
                            const q = String(x.quality || "720");
                            addMp4(x.videoUrl, `${q}p`, Number(q) >= 1080 ? "FULL HD" : "HD");
                          });
                      }
                    }
                  } catch {}
                }
              }
            }
          } catch {}
        }
      }

      // 3. xHamster MP4 sources extractor
      if (lower.includes("xhamster")) {
        const mp4Block = html.match(/"mp4"\s*:\s*(\{[^}]+\})/i)?.[1];
        if (mp4Block) {
          for (const m of mp4Block.matchAll(/"(\d+p|max)"\s*:\s*"(https?:[^"]+)"/gi)) {
            addMp4(m[2], m[1].toUpperCase(), m[1].includes("1080") ? "FULL HD" : "HD");
          }
        }
      }

      // 4. SpankBang stream_data extractor
      if (lower.includes("spankbang")) {
        const sdMatch = html.match(/var\s+stream_data\s*=\s*(\{[\s\S]*?\});/i)?.[1];
        if (sdMatch) {
          for (const qKey of ["4k", "1080p", "720p", "480p", "320p"]) {
            const qm = sdMatch.match(new RegExp(`['"]${qKey}['"]\\s*:\\s*\\[\\s*['"](https?:[^'"]+)['"]`, "i"));
            if (qm?.[1]) addMp4(qm[1], qKey.toUpperCase(), qKey === "4k" ? "4K" : qKey === "1080p" ? "FULL HD" : "HD");
          }
        }
      }

      // 5. Generic direct MP4 regex fallback inside adult page HTML
      if (formats.length === 0) {
        for (const m of html.matchAll(/(https?:\\?\/\\?\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?)/gi)) {
          if (formats.length >= 4) break;
          addMp4(m[1], formats.length === 0 ? "HD Original" : "Padrão", formats.length === 0 ? "HD" : "MP4");
        }
      }

      if (formats.length > 0) {
        const cleanThumb = thumb ? decodeHtmlEntities(thumb) : "";
        if (cleanThumb && isSafeExternalUrl(cleanThumb)) {
          formats.push({
            id: "i_ad_thumb",
            type: "image",
            quality: "original",
            resolution: "Capa HD",
            extension: "jpg",
            label: "JPG · Capa Original",
            badge: "IMAGEM",
            directUrl: cleanThumb,
          });
        }
        return {
          success: true,
          url: cleanUrl,
          title: decodeHtmlEntities(titleTag).trim().slice(0, 120),
          author: platformLabel,
          thumbnail: cleanThumb,
          platform: "adult",
          platformLabel,
          detectedMediaKind: "video",
          formats,
        };
      }
    }
  } catch {}

  return await extractViaCliptoServerless(cleanUrl, "adult", platformLabel);
}

async function extractVimeo(cleanUrl: string): Promise<ExtractedResponse | null> {
  try {
    const match = cleanUrl.match(/vimeo\.com\/(?:video\/|manage\/videos\/)?(\d+)/i);
    if (!match) return null;
    const videoId = match[1];
    const res = await fetchWithTimeout(
      `https://player.vimeo.com/video/${videoId}/config`,
      { headers: { "User-Agent": USER_AGENT, Referer: "https://vimeo.com/" } },
      7000
    );
    if (!res.ok) return null;
    const cfg: any = await res.json();
    const progressive: any[] = cfg?.request?.files?.progressive || [];
    progressive.sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));

    const formats: ExtractedFormat[] = progressive.map((p, idx) => ({
      id: `v_vm_${p.height || idx}`,
      type: "video",
      quality: p.quality || `${p.height || 720}p`,
      resolution: p.quality || `${p.height || 720}p`,
      extension: "mp4",
      label: `MP4 · ${p.quality || `${p.height || 720}p`}`,
      badge: Number(p.height) >= 1080 ? "FULL HD" : "HD",
      directUrl: p.url,
      isPopular: idx === 0,
    }));

    if (formats.length > 0) {
      return {
        success: true,
        url: cleanUrl,
        title: cfg?.video?.title || "Vídeo Vimeo",
        author: cfg?.video?.owner?.name || "Vimeo",
        thumbnail: cfg?.video?.thumbs?.["1280"] || cfg?.video?.thumbs?.base || "",
        duration: formatDuration(cfg?.video?.duration),
        platform: "vimeo",
        platformLabel: "Vimeo HD",
        detectedMediaKind: "video",
        formats,
      };
    }
  } catch {}
  return null;
}

async function tryCobaltExtract(
  cleanUrl: string,
  platform: string,
  platformLabel: string
): Promise<ExtractedResponse | null> {
  const cobaltBase = (process.env.COBALT_API_URL || "").trim().replace(/\/+$/, "");
  if (!cobaltBase) return null;
  try {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    };
    if (process.env.COBALT_API_KEY) {
      headers.Authorization = `Api-Key ${process.env.COBALT_API_KEY}`;
    }
    const res = await fetchWithTimeout(
      `${cobaltBase}/`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ url: cleanUrl, videoQuality: "1080" }),
      },
      8000
    );
    if (!res.ok) return null;
    const data: any = await res.json();
    if ((data?.status === "tunnel" || data?.status === "redirect") && data.url) {
      return {
        success: true,
        url: cleanUrl,
        title: data.filename ? String(data.filename).replace(/\.[^.]+$/, "") : `Mídia ${platformLabel}`,
        author: platformLabel,
        thumbnail: "",
        platform,
        platformLabel,
        detectedMediaKind: "video",
        formats: [
          {
            id: "v_cobalt_hd",
            type: "video",
            quality: "1080p",
            resolution: "Full HD",
            extension: "mp4",
            label: "MP4 · Full HD",
            badge: "FULL HD",
            directUrl: data.url,
            isPopular: true,
          },
        ],
      };
    }
  } catch {}
  return null;
}

async function extractViaCliptoServerless(
  cleanUrl: string,
  platform: string,
  platformLabel: string
): Promise<ExtractedResponse | null> {
  if (!isSafeExternalUrl(cleanUrl)) return null;
  try {
    const res = await fetchWithTimeout(
      "https://www.clipto.com/api/youtube",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": USER_AGENT,
          Origin: "https://www.clipto.com",
          Referer: "https://www.clipto.com/",
        },
        body: JSON.stringify({ url: cleanUrl }),
      },
      10000
    );
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => null);
    const medias: any[] = Array.isArray(data?.medias) ? data.medias : [];
    if (!data?.success || medias.length === 0) return null;

    const formats: ExtractedFormat[] = [];
    const carouselItems: MediaCarouselItem[] = [];
    const seen = new Set<string>();

    const videoMedias = medias
      .filter((m) => {
        const u = typeof m?.url === "string" ? m.url : "";
        return (
          u &&
          isSafeExternalUrl(u) &&
          !u.includes("googlevideo.com") &&
          !/\.m3u8(\?|$)/i.test(u) &&
          (String(m?.type || "").toLowerCase() === "video" || /\.(mp4|webm|mov)(\?|$)/i.test(u))
        );
      })
      .sort((a, b) => {
        const rank = (m: any) => {
          const q = String(m?.quality || "").toLowerCase();
          if (q.includes("2160") || q.includes("4k")) return 2160;
          if (q.includes("1080")) return 1080;
          if (q.includes("720") || q === "hd" || q.includes("high")) return 720;
          if (q.includes("480") || q === "sd") return 480;
          return Number(m?.height) || 360;
        };
        return rank(b) - rank(a);
      });

    for (const vm of videoMedias.slice(0, 4)) {
      if (seen.has(vm.url)) continue;
      seen.add(vm.url);
      const q = String(vm.quality || "hd").toUpperCase();
      formats.push({
        id: `v_clip_${formats.length + 1}`,
        type: "video",
        quality: String(vm.quality || "hd").toLowerCase(),
        resolution: q,
        extension: /\.webm(\?|$)/i.test(vm.url) ? "webm" : "mp4",
        label: `MP4 · ${q}`,
        badge: formats.length === 0 ? "HD ORIGINAL" : q,
        directUrl: vm.url,
        isPopular: formats.length === 0,
      });
    }

    for (const am of medias) {
      const u = typeof am?.url === "string" ? am.url : "";
      if (!u || seen.has(u) || !isSafeExternalUrl(u) || u.includes("googlevideo.com")) continue;
      if (String(am?.type || "").toLowerCase() === "audio" || /\.(mp3|m4a|ogg)(\?|$)/i.test(u)) {
        seen.add(u);
        const ext = /\.m4a(\?|$)/i.test(u) ? "m4a" : "mp3";
        formats.push({
          id: `a_clip_${formats.length + 1}`,
          type: "audio",
          quality: "192k",
          bitrate: "Original",
          extension: ext,
          label: `${ext.toUpperCase()} · Áudio Original`,
          badge: "ÁUDIO HQ",
          directUrl: u,
        });
      }
    }

    for (const im of medias) {
      const u = typeof im?.url === "string" ? im.url : "";
      if (!u || seen.has(u) || !isSafeExternalUrl(u)) continue;
      if (String(im?.type || "").toLowerCase() === "image" || /\.(jpg|jpeg|png|webp)(\?|$)/i.test(u)) {
        seen.add(u);
        const idx = carouselItems.length + 1;
        carouselItems.push({
          index: idx,
          type: "image",
          title: `${String(data.title || platformLabel).slice(0, 80)} · Imagem ${String(idx).padStart(2, "0")}`,
          thumbnail: u,
          directUrl: u,
          imageUrl: u,
          extension: /\.png(\?|$)/i.test(u) ? "png" : "jpg",
        });
        if (formats.filter((f) => f.type === "image").length < 3) {
          formats.push({
            id: `i_clip_${idx}`,
            type: "image",
            quality: "original",
            resolution: "Original HQ",
            extension: /\.png(\?|$)/i.test(u) ? "png" : "jpg",
            label: `JPG · Imagem ${idx} Original`,
            badge: "ORIGINAL",
            directUrl: u,
            isPopular: formats.length === 0,
          });
        }
      }
    }

    const thumb = typeof data.thumbnail === "string" && isSafeExternalUrl(data.thumbnail) ? data.thumbnail : carouselItems[0]?.thumbnail || "";
    if (thumb && !formats.some((f) => f.type === "image")) {
      formats.push({
        id: "i_clip_thumb",
        type: "image",
        quality: "original",
        resolution: "Capa HD",
        extension: "jpg",
        label: "JPG · Capa Original",
        badge: "IMAGEM HD",
        directUrl: thumb,
        isPopular: formats.length === 0,
      });
    }

    if (formats.length === 0) return null;
    const isCarousel = carouselItems.length > 1;
    return {
      success: true,
      url: cleanUrl,
      title: String(data.title || platformLabel).slice(0, 120),
      author: String(data.author || platformLabel),
      thumbnail: thumb,
      duration: formatDuration(data.duration),
      platform,
      platformLabel: isCarousel ? `${platformLabel} · Carrossel (${carouselItems.length})` : platformLabel,
      detectedMediaKind: formats.some((f) => f.type === "video") ? "video" : "image",
      isCarousel,
      carouselItems: isCarousel ? carouselItems : undefined,
      formats,
    };
  } catch {
    return null;
  }
}

async function extractGenericWebOrDirect(cleanUrl: string): Promise<ExtractedResponse | null> {
  const { platform, platformLabel } = detectPlatform(cleanUrl);

  // 1. Check direct media URL by extension or HEAD content-type
  if (/\.(jpg|jpeg|png|webp|gif|avif|bmp|svg)(\?|$)/i.test(cleanUrl)) {
    const extMatch = cleanUrl.match(/\.([a-z0-9]+)(\?|$)/i);
    const ext = extMatch?.[1]?.toLowerCase() === "png" ? "png" : "jpg";
    const filenamePart = cleanUrl.split("/").pop()?.split("?")[0] || "Imagem Original";
    return {
      success: true,
      url: cleanUrl,
      title: decodeURIComponent(filenamePart).replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "),
      author: new URL(cleanUrl).hostname.replace(/^www\./, ""),
      thumbnail: cleanUrl,
      platform: "image",
      platformLabel: "Imagem Web",
      detectedMediaKind: "image",
      formats: [
        {
          id: "i_orig",
          type: "image",
          quality: "original",
          resolution: "Resolução Original",
          extension: ext,
          label: `${ext.toUpperCase()} · Resolução Original`,
          badge: "ORIGINAL",
          directUrl: cleanUrl,
          isPopular: true,
        },
      ],
    };
  }

  if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(cleanUrl)) {
    const ext = /\.webm(\?|$)/i.test(cleanUrl) ? "webm" : "mp4";
    return {
      success: true,
      url: cleanUrl,
      title: decodeURIComponent(cleanUrl.split("/").pop()?.split("?")[0] || "Vídeo Direto").replace(/\.[^.]+$/, ""),
      author: new URL(cleanUrl).hostname.replace(/^www\./, ""),
      thumbnail: "",
      platform,
      platformLabel,
      detectedMediaKind: "video",
      formats: [
        {
          id: "v_direct",
          type: "video",
          quality: "original",
          resolution: "Stream Original",
          extension: ext,
          label: `${ext.toUpperCase()} · Original`,
          badge: "ORIGINAL",
          directUrl: cleanUrl,
          isPopular: true,
        },
      ],
    };
  }

  if (/\.(mp3|m4a|ogg|wav)(\?|$)/i.test(cleanUrl)) {
    const ext = /\.m4a(\?|$)/i.test(cleanUrl) ? "m4a" : "mp3";
    return {
      success: true,
      url: cleanUrl,
      title: decodeURIComponent(cleanUrl.split("/").pop()?.split("?")[0] || "Áudio Direto").replace(/\.[^.]+$/, ""),
      author: new URL(cleanUrl).hostname.replace(/^www\./, ""),
      thumbnail: "",
      platform,
      platformLabel,
      detectedMediaKind: "audio",
      formats: [
        {
          id: "a_direct",
          type: "audio",
          quality: "original",
          bitrate: "Original",
          extension: ext,
          label: `${ext.toUpperCase()} · Áudio Original`,
          badge: "ORIGINAL",
          directUrl: cleanUrl,
          isPopular: true,
        },
      ],
    };
  }

  // 2. Fetch page and inspect Content-Type or scrape OpenGraph / JSON-LD / video / image tags
  const res = await fetchWithTimeout(
    cleanUrl,
    {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
      },
      redirect: "follow",
    },
    8000
  );

  if (!res.ok) return null;
  const ct = (res.headers.get("content-type") || "").toLowerCase();

  if (ct.startsWith("image/")) {
    const ext = ct.includes("png") ? "png" : "jpg";
    return {
      success: true,
      url: res.url || cleanUrl,
      title: "Imagem Original",
      author: new URL(res.url || cleanUrl).hostname.replace(/^www\./, ""),
      thumbnail: res.url || cleanUrl,
      platform: "image",
      platformLabel: "Imagem Web",
      detectedMediaKind: "image",
      formats: [
        {
          id: "i_orig",
          type: "image",
          quality: "original",
          resolution: "Original",
          extension: ext,
          label: `${ext.toUpperCase()} · Original`,
          badge: "ORIGINAL",
          directUrl: res.url || cleanUrl,
          isPopular: true,
        },
      ],
    };
  }

  if (ct.startsWith("video/") || ct.startsWith("audio/")) {
    const isAudio = ct.startsWith("audio/");
    return {
      success: true,
      url: res.url || cleanUrl,
      title: isAudio ? "Áudio Direto" : "Vídeo Direto",
      author: new URL(res.url || cleanUrl).hostname.replace(/^www\./, ""),
      thumbnail: "",
      platform,
      platformLabel,
      detectedMediaKind: isAudio ? "audio" : "video",
      formats: [
        {
          id: isAudio ? "a_direct" : "v_direct",
          type: isAudio ? "audio" : "video",
          quality: "original",
          extension: isAudio ? "mp3" : "mp4",
          label: isAudio ? "MP3 · Áudio Original" : "MP4 · Vídeo Original",
          badge: "ORIGINAL",
          directUrl: res.url || cleanUrl,
          isPopular: true,
        },
      ],
    };
  }

  const html = await res.text();
  const getMeta = (prop: string): string => {
    const r1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i");
    const r2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, "i");
    const m = html.match(r1) || html.match(r2);
    return m ? decodeHtmlEntities(m[1]).trim() : "";
  };

  const titleTag = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || "";
  const title = getMeta("og:title") || getMeta("twitter:title") || decodeHtmlEntities(titleTag) || platformLabel;
  let ogImage = getMeta("og:image") || getMeta("twitter:image") || "";
  const ogVideo =
    getMeta("og:video:secure_url") ||
    getMeta("og:video") ||
    getMeta("twitter:player:stream") ||
    "";

  // Upgrade Pinterest image URLs to /originals/
  if (ogImage && ogImage.includes("i.pinimg.com/")) {
    ogImage = ogImage.replace(/\/\d+x\//, "/originals/");
  }

  const formats: ExtractedFormat[] = [];
  const seenUrls = new Set<string>();
  const addVideo = (u: string, label: string, badge: string) => {
    const clean = decodeHtmlEntities(u);
    if (!clean || !isSafeExternalUrl(clean) || seenUrls.has(clean)) return;
    seenUrls.add(clean);
    formats.push({
      id: `v_${formats.length + 1}`,
      type: "video",
      quality: "hd",
      resolution: "HD Original",
      extension: /\.webm/i.test(clean) ? "webm" : "mp4",
      label,
      badge,
      directUrl: clean,
      isPopular: formats.length === 0,
    });
  };

  if (ogVideo && /\.(mp4|webm|m4v)(\?|$)|video|cdn/i.test(ogVideo)) {
    addVideo(ogVideo, "MP4 · Vídeo Original", "HD ORIGINAL");
  }

  // Scan JSON embedded video URLs (Instagram, Facebook, Pinterest, Kwai, generic)
  const jsonVideoMatches = html.matchAll(
    /"(?:video_url|playable_url_quality_hd|playable_url|contentUrl|hd_src|sd_src|src)"\s*:\s*"(https?:\\?\/\\?\/[^"]+\.mp4[^"]*)"/gi
  );
  for (const m of jsonVideoMatches) {
    if (formats.length >= 3) break;
    addVideo(m[1], formats.length === 0 ? "MP4 · HD Original" : "MP4 · Padrão", formats.length === 0 ? "HD" : "MP4");
  }

  // Scan <video> / <source> tags
  const sourceMatches = html.matchAll(/<(?:video|source)[^>]+src=["'](https?:\/\/[^"']+\.(?:mp4|webm)[^"']*)["']/gi);
  for (const m of sourceMatches) {
    if (formats.length >= 4) break;
    addVideo(m[1], "MP4 · Stream Web", "MP4");
  }

  // Scan audio tags
  const audioMatches = html.matchAll(/<(?:audio|source)[^>]+src=["'](https?:\/\/[^"']+\.(?:mp3|m4a|ogg)[^"']*)["']/gi);
  for (const m of audioMatches) {
    const clean = decodeHtmlEntities(m[1]);
    if (seenUrls.has(clean)) continue;
    seenUrls.add(clean);
    const ext = /\.m4a/i.test(clean) ? "m4a" : "mp3";
    formats.push({
      id: `a_${formats.length + 1}`,
      type: "audio",
      quality: "original",
      extension: ext,
      label: `${ext.toUpperCase()} · Áudio Original`,
      badge: "ÁUDIO",
      directUrl: clean,
    });
  }

  // High-res image fallback / option
  if (ogImage && isSafeExternalUrl(ogImage)) {
    formats.push({
      id: "i_og",
      type: "image",
      quality: "original",
      resolution: "Imagem Original",
      extension: /\.png(\?|$)/i.test(ogImage) ? "png" : "jpg",
      label: /\.png(\?|$)/i.test(ogImage) ? "PNG · Imagem Original" : "JPG · Imagem Original",
      badge: "IMAGEM HD",
      directUrl: ogImage,
      isPopular: formats.length === 0,
    });
  }

  if (formats.length > 0) {
    const hasVideo = formats.some((f) => f.type === "video");
    const hasAudio = formats.some((f) => f.type === "audio");
    return {
      success: true,
      url: res.url || cleanUrl,
      title: title.slice(0, 120),
      author: new URL(res.url || cleanUrl).hostname.replace(/^www\./, ""),
      thumbnail: ogImage,
      platform,
      platformLabel,
      detectedMediaKind: hasVideo ? "video" : hasAudio ? "audio" : "image",
      formats,
    };
  }

  return null;
}

async function runExtract(rawUrl: string): Promise<ExtractedResponse> {
  const cleanUrl = String(rawUrl || "").trim();
  if (!cleanUrl || !isSafeExternalUrl(cleanUrl)) {
    return {
      success: false,
      url: cleanUrl,
      title: "",
      author: "",
      thumbnail: "",
      platform: "generic",
      platformLabel: "Mídia Web",
      formats: [],
      error: "Informe um link público válido começando com http:// ou https://",
    };
  }

  const { platform, platformLabel } = detectPlatform(cleanUrl);

  let result: ExtractedResponse | null = null;
  if (platform === "youtube") {
    result = await extractYouTube(cleanUrl);
  } else if (platform === "tiktok") {
    result = await extractTikTok(cleanUrl);
  } else if (platform === "twitter") {
    result = await extractTwitter(cleanUrl);
  } else if (platform === "instagram") {
    result = await extractInstagram(cleanUrl);
  } else if (platform === "facebook") {
    result = await extractFacebookServerless(cleanUrl, platformLabel);
  } else if (platform === "adult") {
    result = await extractAdultSiteServerless(cleanUrl, platformLabel);
  } else if (platform === "vimeo") {
    result = await extractVimeo(cleanUrl);
  }

  if (!result) {
    result = await tryCobaltExtract(cleanUrl, platform, platformLabel);
  }

  if (!result) {
    result = await extractGenericWebOrDirect(cleanUrl);
  }

  if (!result || result.formats.length === 0) {
    return {
      success: false,
      url: cleanUrl,
      title: "",
      author: "",
      thumbnail: "",
      platform,
      platformLabel,
      formats: [],
      error:
        "Não foi possível extrair mídia direta deste link (conteúdo privado, protegido ou exige autenticação).",
    };
  }

  return result;
}

/* ==================== FALLBACK YOUTUBE CNV.CX + CNVMP3 SERVERLESS ==================== */

async function resolveYouTubeViaCnvCx(
  ytId: string,
  watchUrl: string,
  type: string,
  quality: string
): Promise<{ streamUrl: string; contentType?: string; extraHeaders?: Record<string, string> } | null> {
  const isAudio = type === "audio";
  const baseHeaders: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept: "application/json, text/plain, */*",
    Origin: "https://mp3youtube.cc",
    Referer: "https://mp3youtube.cc/",
  };

  try {
    const keyRes = await fetchWithTimeout(
      `https://cnv.cx/v2/sanity/key?id=${encodeURIComponent(ytId)}`,
      { headers: baseHeaders },
      7000
    );
    if (!keyRes.ok) return null;
    const keyData: any = await keyRes.json().catch(() => null);
    const key = typeof keyData?.key === "string" ? keyData.key : "";
    if (!key) return null;

    const audioBitrate = quality.includes("128")
      ? "128"
      : quality.includes("192")
      ? "192"
      : quality.includes("256")
      ? "256"
      : "320";

    const videoCandidates = quality.includes("480")
      ? ["480", "720", "360"]
      : quality.includes("720")
      ? ["720", "480", "360", "1080"]
      : ["1080", "720", "480", "360"];

    const attempts = isAudio
      ? [{ format: "mp3", audioBitrate, videoQuality: "720", vCodec: "h264" }]
      : videoCandidates.map((vq) => ({ format: "mp4", audioBitrate: "128", videoQuality: vq, vCodec: "h264" }));

    for (const cfg of attempts) {
      const params = new URLSearchParams({
        link: watchUrl,
        format: cfg.format,
        audioBitrate: cfg.audioBitrate,
        videoQuality: cfg.videoQuality,
        filenameStyle: "pretty",
        vCodec: cfg.vCodec,
      });

      const convRes = await fetchWithTimeout(
        "https://cnv.cx/v2/converter",
        {
          method: "POST",
          headers: {
            ...baseHeaders,
            "Content-Type": "application/x-www-form-urlencoded",
            key,
          },
          body: params.toString(),
        },
        18000
      );
      if (!convRes.ok) continue;
      const convJson: any = await convRes.json().catch(() => null);
      const tunnelUrl = typeof convJson?.url === "string" ? convJson.url : "";
      if (tunnelUrl && isSafeExternalUrl(tunnelUrl)) {
        return {
          streamUrl: tunnelUrl,
          contentType: isAudio ? "audio/mpeg" : "video/mp4",
          extraHeaders: {
            "User-Agent": USER_AGENT,
            Origin: "https://mp3youtube.cc",
            Referer: "https://mp3youtube.cc/",
          },
        };
      }
    }
  } catch {}
  return null;
}

async function resolveYouTubeViaCnvmp3(
  ytId: string,
  watchUrl: string,
  type: string,
  quality: string
): Promise<{ streamUrl: string; contentType?: string } | null> {
  const cnvUa = "Mozilla/5.0";
  const isAudio = type === "audio";
  const formatValue = isAudio ? 1 : 0;
  const qCandidates = isAudio
    ? quality.includes("128")
      ? [4, 1, 0]
      : quality.includes("256")
      ? [1, 0, 4]
      : [0, 1, 4]
    : quality.includes("480")
    ? [480, 720, 360]
    : quality.includes("720")
    ? [720, 1080, 480, 360]
    : [1080, 720, 480, 360];

  try {
    const baseHeaders: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": cnvUa,
      Origin: "https://cnvmp3.com",
      Referer: "https://cnvmp3.com/v55",
    };

    for (const qVal of qCandidates) {
      let downloadLink = "";
      try {
        const dbRes = await fetchWithTimeout(
          "https://cnvmp3.com/check_database.php",
          {
            method: "POST",
            headers: baseHeaders,
            body: JSON.stringify({ youtube_id: ytId, quality: qVal, formatValue }),
          },
          6000
        );
        const dbJson: any = await dbRes.json().catch(() => null);
        if (dbJson?.success && dbJson?.data?.server_path) {
          downloadLink = String(dbJson.data.server_path);
        }
      } catch {}

      if (!downloadLink) {
        try {
          const dlRes = await fetchWithTimeout(
            "https://cnvmp3.com/download_video_ucep.php",
            {
              method: "POST",
              headers: baseHeaders,
              body: JSON.stringify({
                url: watchUrl,
                quality: qVal,
                title: `YouTube_${ytId}`,
                formatValue,
              }),
            },
            18000
          );
          const dlJson: any = await dlRes.json().catch(() => null);
          if (dlJson?.success && dlJson?.download_link) {
            downloadLink = String(dlJson.download_link);
          }
        } catch {}
      }

      if (downloadLink) {
        const normalized = downloadLink.replace(/ /g, "%20");
        if (isSafeExternalUrl(normalized)) {
          return {
            streamUrl: normalized,
            contentType: isAudio ? "audio/mpeg" : "video/mp4",
          };
        }
      }
    }
  } catch {}
  return null;
}

/* ==================== STREAM DOWNLOAD RESOLVER ==================== */

async function resolveStreamUrl(
  rawUrl: string,
  pageUrl: string,
  type: string,
  quality: string
): Promise<{ streamUrl: string; contentType?: string; extraHeaders?: Record<string, string> }> {
  const candidate = rawUrl || pageUrl;

  // 1. YouTube watch/shorts/youtu.be page -> resolve fresh video/audio/thumbnail stream
  if (/youtube\.com|youtu\.be/i.test(candidate) && !candidate.includes("googlevideo.com")) {
    const ytId = extractYouTubeId(candidate);
    if (ytId) {
      if (type === "image") {
        const maxRes = `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`;
        try {
          const head = await fetchWithTimeout(maxRes, { method: "HEAD" }, 3000);
          if (head.ok) return { streamUrl: maxRes, contentType: "image/jpeg" };
        } catch {}
        return { streamUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, contentType: "image/jpeg" };
      }

      const watchUrl = `https://www.youtube.com/watch?v=${ytId}`;
      try {
        const ytdl = new Ytdl({
          cookie: (process.env.YT_COOKIES || "").trim() || undefined,
          clients: [Client.Tv, Client.Mweb, Client.WebEmbedded, Client.VisionOS],
          timeoutMs: 10000,
        });
        const info: any = await ytdl.getInfo(watchUrl);
        const allFormats: any[] = Array.isArray(info?.formats) ? info.formats : [];
        if (type === "audio") {
          const audio = allFormats
            .filter((f) => f?.url && !f.hasVideo && f.hasAudio)
            .sort((a, b) => (Number(b.audioBitrate) || 0) - (Number(a.audioBitrate) || 0))[0];
          if (audio?.url) {
            return {
              streamUrl: audio.url,
              contentType: audio.mimeType?.split(";")[0] || "audio/mp4",
            };
          }
        } else {
          const targetH = parseInt(quality, 10) || 1080;
          const prog = allFormats
            .filter((f) => f?.url && f.hasVideo && f.hasAudio)
            .sort((a, b) => {
              const diffA = Math.abs((Number(a.height) || 720) - targetH);
              const diffB = Math.abs((Number(b.height) || 720) - targetH);
              return diffA - diffB;
            })[0];
          if (prog?.url) {
            return {
              streamUrl: prog.url,
              contentType: prog.mimeType?.split(";")[0] || "video/mp4",
            };
          }
        }
      } catch {}

      // Fallback primário via cnv.cx (YouTube & Shorts MP4 1080p/720p/480p e MP3 320k)
      const cnvCx = await resolveYouTubeViaCnvCx(ytId, watchUrl, type, quality);
      if (cnvCx) {
        return cnvCx;
      }

      // Fallback secundário via cnvmp3 (MP4/MP3)
      const cnv = await resolveYouTubeViaCnvmp3(ytId, watchUrl, type, quality);
      if (cnv) {
        return {
          ...cnv,
          extraHeaders: { "User-Agent": "Mozilla/5.0", Referer: "https://cnvmp3.com/" },
        };
      }
    }
  }

  // 2. Se o cliente enviou uma página web (ex.: clique rápido em Baixar antes da prévia), extrai o stream direto agora!
  const isExplicitExtractedStream =
    Boolean(candidate) &&
    candidate !== pageUrl &&
    !/^https?:\/\/(?:www\.|m\.|mbasic\.|web\.)?(?:youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.watch|tiktok\.com)\//i.test(
      candidate
    );
  const looksDirectMedia =
    /\.(mp4|webm|mov|m4v|mp3|m4a|ogg|wav|jpg|jpeg|png|webp|gif|avif)(\?|$)/i.test(candidate) ||
    candidate.includes("googlevideo.com") ||
    candidate.includes("yt-dl.click") ||
    candidate.includes("i.ytimg.com") ||
    candidate.includes("tikwm.com") ||
    candidate.includes("tiktokcdn") ||
    candidate.includes("video.twimg.com") ||
    candidate.includes("pbs.twimg.com") ||
    candidate.includes("i.pinimg.com") ||
    candidate.includes("v1.pinimg.com") ||
    candidate.includes("scontent") ||
    candidate.includes("fbcdn.net") ||
    candidate.includes("cdninstagram.com") ||
    candidate.includes("rapidcdn.app") ||
    candidate.includes("snapcdn.") ||
    candidate.includes("snapsave.") ||
    candidate.includes("xvideos-cdn.com") ||
    candidate.includes("xnxx-cdn.com") ||
    candidate.includes("phncdn.com") ||
    candidate.includes("xhcdn.com") ||
    candidate.includes("rdtcdn.com") ||
    candidate.includes("ypncdn.com") ||
    candidate.includes("sb-cd.com") ||
    candidate.includes("vimeocdn.com") ||
    isExplicitExtractedStream;

  if (!looksDirectMedia) {
    const extracted = await runExtract(pageUrl || candidate);
    if (extracted.success && extracted.formats.length > 0) {
      const targetFormat =
        extracted.formats.find((f) => f.type === type && f.directUrl && f.directUrl !== pageUrl) ||
        (type === "audio"
          ? extracted.formats.find((f) => f.type === "video" && f.directUrl && f.directUrl !== pageUrl)
          : undefined) ||
        (type === "image" && extracted.thumbnail ? { directUrl: extracted.thumbnail } : undefined) ||
        extracted.formats.find((f) => f.directUrl && f.directUrl !== pageUrl);

      if (targetFormat?.directUrl) {
        return { streamUrl: targetFormat.directUrl };
      }
    }
  }

  return { streamUrl: candidate };
}

/* ==================== NETLIFY FUNCTION V2 HANDLER ==================== */

export default async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(req.url);
  const pathname = reqUrl.pathname;

  try {
    if (pathname.endsWith("/api/health")) {
      return jsonResponse({ ok: true, mediaEngine: true, runtime: "netlify-functions" });
    }

    if (pathname.endsWith("/api/media-auth-status")) {
      const caller = await verifySupabaseMediaCaller(req);
      if (!caller) {
        return jsonResponse({ error: "Autenticação obrigatória." }, 401);
      }
      return jsonResponse({
        authenticated: Boolean(process.env.YT_COOKIES),
        runtime: "netlify-functions",
      });
    }

    if (pathname.endsWith("/api/media-auth-cookies")) {
      const caller = await verifySupabaseMediaCaller(req);
      if (!caller) {
        return jsonResponse({ success: false, error: "Autenticação obrigatória." }, 401);
      }
      return jsonResponse({
        success: false,
        error: "No Netlify, configure a variável de ambiente YT_COOKIES nas configurações do site.",
      }, 400);
    }

    if (pathname.endsWith("/api/media-extract")) {
      if (req.method !== "POST") {
        return jsonResponse({ success: false, error: "Method Not Allowed" }, 405);
      }
      const caller = await verifySupabaseMediaCaller(req);
      if (!caller) {
        return jsonResponse(
          { success: false, error: "Faça login na sua conta para usar o Motor de Download." },
          401
        );
      }
      const rawBody = await req.text().catch(() => "");
      if (rawBody.length > 65536) {
        return jsonResponse({ success: false, error: "Payload muito grande." }, 413);
      }
      const body: any = (() => {
        try {
          return JSON.parse(rawBody || "{}");
        } catch {
          return {};
        }
      })();
      const result = await runExtract(body?.url || "");
      return jsonResponse(result, result.success ? 200 : 422);
    }

    if (pathname.endsWith("/api/media-social")) {
      if (req.method !== "POST") {
        return jsonResponse({ success: false, error: "Method Not Allowed" }, 405);
      }
      const caller = await verifySupabaseMediaCaller(req);
      if (!caller) {
        return jsonResponse(
          { success: false, error: "Faça login na sua conta para usar o Motor de Redes Sociais." },
          401
        );
      }
      const rawBody = await req.text().catch(() => "");
      if (rawBody.length > 32768) {
        return jsonResponse({ success: false, error: "Payload muito grande." }, 413);
      }
      const body: any = (() => {
        try {
          return JSON.parse(rawBody || "{}");
        } catch {
          return {};
        }
      })();
      const platform = body?.platform as SocialPlatform;
      const mode = (body?.mode || "all") as SocialEngineMode;
      const input = String(body?.input || body?.url || "").trim();

      if (!["youtube", "instagram", "facebook", "tiktok"].includes(platform)) {
        return jsonResponse({ success: false, error: "Plataforma inválida." }, 400);
      }

      const result = await extractSocialMediaCore(
        { platform, mode, input },
        {
          extractBase: runExtract,
          isSafeUrl: isSafeExternalUrl,
        }
      );
      return jsonResponse(result, result.success ? 200 : 422);
    }

    if (pathname.endsWith("/api/media-proxy")) {
      const targetUrl = reqUrl.searchParams.get("url") || "";
      if (!isSafeExternalUrl(targetUrl)) {
        return new Response("Invalid URL", { status: 400, headers: CORS_HEADERS });
      }
      const referer = buildRefererForUrl(targetUrl);
      const upstream = await fetchWithTimeout(
        targetUrl,
        {
          headers: {
            "User-Agent": USER_AGENT,
            ...(referer ? { Referer: referer } : {}),
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          },
          redirect: "follow",
        },
        8000
      );
      if (!upstream.ok || !upstream.body) {
        return new Response("Upstream image unavailable", { status: upstream.status || 502, headers: CORS_HEADERS });
      }
      return new Response(upstream.body, {
        status: 200,
        headers: {
          "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
          "Cache-Control": "public, max-age=3600",
          ...CORS_HEADERS,
        },
      });
    }

    if (pathname.endsWith("/api/media-job-pause")) {
      const caller = await verifySupabaseMediaCaller(req);
      if (!caller) {
        return jsonResponse({ success: false, error: "Autenticação obrigatória." }, 401);
      }
      return jsonResponse({ success: true });
    }

    if (pathname.endsWith("/api/media-job")) {
      if (req.method !== "POST") {
        return jsonResponse({ success: false, error: "Method Not Allowed" }, 405);
      }
      const caller = await verifySupabaseMediaCaller(req);
      if (!caller) {
        return jsonResponse(
          { success: false, error: "Faça login na sua conta para usar o Motor de Download." },
          401
        );
      }
      const rawBody = await req.text().catch(() => "");
      if (rawBody.length > 65536) {
        return jsonResponse({ success: false, error: "Payload muito grande." }, 413);
      }
      const body: any = (() => {
        try {
          return JSON.parse(rawBody || "{}");
        } catch {
          return {};
        }
      })();
      const targetUrl = String(body?.url || body?.pageUrl || "").trim();
      const pageUrl = String(body?.pageUrl || targetUrl).trim();
      const type = String(body?.type || "video");
      const quality = String(body?.quality || "best");
      const filename = sanitizeHeaderFilename(String(body?.filename || "media.mp4"));

      if (!isSafeExternalUrl(targetUrl)) {
        return jsonResponse({ success: false, error: "URL de mídia inválida." }, 400);
      }

      const params = new URLSearchParams({
        url: targetUrl,
        pageUrl,
        type,
        quality,
        filename,
      });

      return jsonResponse({
        success: true,
        mode: "direct-stream",
        jobId: `nf_${Date.now().toString(36)}`,
        downloadUrl: `/api/media-download?${params.toString()}`,
      });
    }

    if (pathname.endsWith("/api/media-download")) {
      const caller = await verifySupabaseMediaCaller(req);
      if (!caller) {
        return jsonResponse({ success: false, error: "Faça login na sua conta para baixar mídias." }, 401);
      }
      const rawUrl = reqUrl.searchParams.get("url") || "";
      const pageUrl = reqUrl.searchParams.get("pageUrl") || rawUrl;
      const type = reqUrl.searchParams.get("type") || "video";
      const quality = reqUrl.searchParams.get("quality") || "best";
      const filename = sanitizeHeaderFilename(reqUrl.searchParams.get("filename") || "media-download");

      if (!isSafeExternalUrl(rawUrl || pageUrl)) {
        return jsonResponse({ success: false, error: "URL inválida para download." }, 400);
      }

      const { streamUrl, contentType: resolvedCt, extraHeaders } = await resolveStreamUrl(
        rawUrl,
        pageUrl,
        type,
        quality
      );
      if (!isSafeExternalUrl(streamUrl)) {
        return jsonResponse({ success: false, error: "Stream de mídia indisponível." }, 400);
      }

      const headers: Record<string, string> = {
        "User-Agent": USER_AGENT,
      };
      const referer = buildRefererForUrl(streamUrl);
      if (referer) headers.Referer = referer;
      if (extraHeaders) Object.assign(headers, extraHeaders);
      const rangeHeader = req.headers.get("range");
      if (rangeHeader) headers.Range = rangeHeader;

      let upstream = await fetchWithTimeout(
        streamUrl,
        {
          method: req.method === "HEAD" ? "HEAD" : "GET",
          headers,
          redirect: "follow",
        },
        24000
      );

      if ((upstream.status === 403 || upstream.status === 401) && headers.Referer) {
        const noRef = { ...headers };
        delete noRef.Referer;
        upstream = await fetchWithTimeout(
          streamUrl,
          {
            method: req.method === "HEAD" ? "HEAD" : "GET",
            headers: noRef,
            redirect: "follow",
          },
          24000
        );
      }

      if (!upstream.ok && upstream.status !== 206) {
        return jsonResponse(
          { success: false, error: `Falha ao baixar stream original (${upstream.status}).` },
          502
        );
      }

      const upstreamCt = (upstream.headers.get("content-type") || "").toLowerCase();
      if (upstreamCt.includes("text/html") || upstreamCt.includes("application/json")) {
        return jsonResponse(
          {
            success: false,
            error: "O link informado retornou uma página web em vez de mídia direta (conteúdo privado ou protegido).",
          },
          422
        );
      }

      const fallbackMime =
        type === "image"
          ? filename.endsWith(".png")
            ? "image/png"
            : "image/jpeg"
          : type === "audio"
          ? filename.endsWith(".m4a")
            ? "audio/mp4"
            : "audio/mpeg"
          : "video/mp4";

      const respHeaders: Record<string, string> = {
        "Content-Type": upstream.headers.get("content-type") || resolvedCt || fallbackMime,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        ...CORS_HEADERS,
      };

      const contentLength = upstream.headers.get("content-length");
      if (contentLength) respHeaders["Content-Length"] = contentLength;
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) respHeaders["Content-Range"] = contentRange;
      const acceptRanges = upstream.headers.get("accept-ranges");
      if (acceptRanges) respHeaders["Accept-Ranges"] = acceptRanges;

      return new Response(req.method === "HEAD" ? null : upstream.body, {
        status: upstream.status,
        headers: respHeaders,
      });
    }

    return jsonResponse({ success: false, error: "Endpoint não encontrado" }, 404);
  } catch (err: any) {
    console.error("[Netlify MediaEngine] Error:", err?.message || err);
    return jsonResponse(
      { success: false, error: err?.message || "Erro interno no motor de download." },
      500
    );
  }
}
