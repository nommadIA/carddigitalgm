/**
 * Núcleo Puro HTTP do Motor de Redes Sociais — CardDigital GM
 * Compartilhado entre Vite Dev, Node server.ts e Netlify Functions v2 (zero dependências nativas).
 */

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

export interface SocialFormatItem {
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

export interface SocialCarouselItem {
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

export interface SocialExtractResponse {
  success: boolean;
  platform: SocialPlatform;
  mode: SocialEngineMode;
  sourceUrl: string;
  title: string;
  author: string;
  thumbnail: string;
  duration?: string;
  platformLabel: string;
  formats: SocialFormatItem[];
  thumbnails?: SocialThumbnailVariant[];
  carouselItems?: SocialCarouselItem[];
  stories?: SocialStoryItem[];
  profile?: SocialProfileInfo;
  note?: string;
  error?: string;
}

export interface BaseExtractorResult {
  success: boolean;
  url?: string;
  title?: string;
  author?: string;
  thumbnail?: string;
  duration?: string;
  platformLabel?: string;
  detectedMediaKind?: "video" | "audio" | "image";
  isCarousel?: boolean;
  carouselItems?: SocialCarouselItem[];
  formats: SocialFormatItem[];
  error?: string;
}

export interface SocialCoreDeps {
  extractBase: (url: string) => Promise<BaseExtractorResult>;
  isSafeUrl: (rawUrl: string) => boolean;
}

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

const FB_CRAWLER_UA =
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";

const IG_APP_ID = "936619743392459";

const ALLOWED_SOCIAL_HOSTS: Record<SocialPlatform, RegExp> = {
  youtube: /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i,
  instagram: /(^|\.)(instagram\.com|instagr\.am|threads\.net|threads\.com)$/i,
  facebook: /(^|\.)(facebook\.com|fb\.watch|fb\.com|fb\.gg)$/i,
  tiktok: /(^|\.)(tiktok\.com)$/i,
};

function decodeHtmlEntitiesFull(raw: string): string {
  return String(raw || "")
    .replace(/\\u0026/g, "&")
    .replace(/\\\//g, "/")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;|&#xa0;|&#160;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
      try {
        return String.fromCodePoint(code);
      } catch {
        return "";
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "";
      try {
        return String.fromCodePoint(code);
      } catch {
        return "";
      }
    });
}

function normalizeSocialUrl(rawInput: string): string {
  let s = String(rawInput || "").trim();
  // Remove aspas ou delimitadores comuns ao copiar links
  s = s.replace(/^[<"'\s]+|[>"'\s]+$/g, "");
  if (!s) return "";
  if (/^https?:\/\//i.test(s)) return s;
  if (
    /^(?:www\.|m\.|mbasic\.|web\.|music\.|vm\.|vt\.)?(?:youtube\.com|youtu\.be|instagram\.com|instagr\.am|threads\.net|threads\.com|facebook\.com|fb\.watch|fb\.com|fb\.gg|tiktok\.com)(?:\/|\?|$)/i.test(
      s
    )
  ) {
    return `https://${s}`;
  }
  return s;
}

function isAllowedHostForPlatform(
  rawUrl: string,
  platform: SocialPlatform,
  isSafeUrl: (u: string) => boolean
): boolean {
  const normalized = normalizeSocialUrl(rawUrl);
  if (!normalized || !isSafeUrl(normalized)) return false;
  try {
    const parsed = new URL(normalized);
    return ALLOWED_SOCIAL_HOSTS[platform].test(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function normalizeInstagramUsername(
  rawInput: string,
  isSafeUrl: (u: string) => boolean
): string | null {
  const trimmed = String(rawInput || "").trim().replace(/^[<"'\s]+|[>"'\s]+$/g, "");
  if (!trimmed) return null;

  const looksLikeUrl =
    /^https?:\/\//i.test(trimmed) ||
    /(?:instagram\.com|instagr\.am|threads\.net|threads\.com)/i.test(trimmed);

  if (looksLikeUrl) {
    const withProto = normalizeSocialUrl(trimmed);
    if (!isAllowedHostForPlatform(withProto, "instagram", isSafeUrl)) return null;
    try {
      const parsed = new URL(withProto);
      const parts = parsed.pathname.split("/").filter(Boolean);
      if (parts.length === 0) return null;
      if (parts[0].toLowerCase() === "stories" && parts[1]) {
        const candidate = parts[1].replace(/^@+/, "").trim();
        return /^[a-zA-Z0-9._]{1,30}$/.test(candidate) ? candidate : null;
      }
      const reserved = new Set([
        "p",
        "reel",
        "reels",
        "tv",
        "explore",
        "accounts",
        "direct",
        "stories",
        "about",
        "developer",
        "share",
      ]);
      const first = parts[0].replace(/^@+/, "").trim();
      if (!reserved.has(first.toLowerCase())) {
        return /^[a-zA-Z0-9._]{1,30}$/.test(first) ? first : null;
      }
      return null;
    } catch {
      return null;
    }
  }

  const clean = trimmed
    .replace(/^@+/, "")
    .replace(/[/?#].*$/, "")
    .trim();
  return /^[a-zA-Z0-9._]{1,30}$/.test(clean) ? clean : null;
}

function extractYouTubeId(url: string): string | null {
  const match = url.match(
    /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/|live\/))([\w-]{11})/i
  );
  return match ? match[1] : null;
}

function formatDurationSecs(rawSeconds?: number | string | null): string | undefined {
  const n = Number(rawSeconds);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const total = Math.round(n);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatRelativeTime(timestampSeconds?: number): string | undefined {
  if (!timestampSeconds || !Number.isFinite(timestampSeconds)) return undefined;
  const diffMs = Math.max(0, Date.now() - timestampSeconds * 1000);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "agora";
  if (mins < 60) return `há ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `há ${hrs}h`;
  return `há ${Math.floor(hrs / 24)}d`;
}

function parseLocalizedCount(text?: string): number | undefined {
  if (!text) return undefined;
  const m = text.match(
    /(\d+(?:[.,]\d+)?)\s*(mi|milh(?:ões|oes)|mil|m|k|b)?\s*(?:seguidores|followers)/i
  );
  if (!m) return undefined;
  const rawNum = m[1];
  const unit = (m[2] || "").toLowerCase();
  const normalizedNum =
    unit === ""
      ? Number(rawNum.replace(/[.,]/g, ""))
      : Number(rawNum.replace(",", "."));
  if (!Number.isFinite(normalizedNum) || normalizedNum <= 0) return undefined;
  if (unit === "b") return Math.round(normalizedNum * 1_000_000_000);
  if (unit === "mi" || unit === "m" || unit.startsWith("milh")) {
    return Math.round(normalizedNum * 1_000_000);
  }
  if (unit === "mil" || unit === "k") {
    return Math.round(normalizedNum * 1_000);
  }
  return Math.round(normalizedNum);
}

/* ==================== EXTRATOR ALGORÍTMICO SNAPSAVE (SEM EVAL) ==================== */

interface SnapSaveParsedItem {
  type: "video" | "image";
  directUrl: string;
  thumbnail: string;
  quality: string;
  label: string;
}

interface SnapSaveResult {
  title?: string;
  thumbnail?: string;
  items: SnapSaveParsedItem[];
  tableVideos: SnapSaveParsedItem[];
}

function decodeSnapSavePayload(jsBody: string): string | null {
  const match = jsBody.match(
    /eval\(function\(h,u,n,t,e,r\)\{[\s\S]*?\}\("([^"]+)",(\d+),"([^"]+)",(\d+),(\d+),(\d+)\)\)/
  );
  if (!match) return null;

  const h = match[1];
  const n = match[3];
  const t = Number(match[4]);
  const e = Number(match[5]);
  if (!h || !n || !Number.isFinite(t) || !Number.isFinite(e) || e <= 1 || e >= n.length) {
    return null;
  }

  const alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ+/";
  const convertBase = (input: string, fromBase: number, toBase: number): number => {
    const src = alphabet.slice(0, fromBase);
    let val = 0;
    const rev = input.split("").reverse();
    for (let idx = 0; idx < rev.length; idx++) {
      const pos = src.indexOf(rev[idx]);
      if (pos !== -1) val += pos * Math.pow(fromBase, idx);
    }
    if (toBase === 10) return val;
    return val;
  };

  let out = "";
  const delimiter = n[e];
  for (let i = 0; i < h.length; i++) {
    let segment = "";
    while (i < h.length && h[i] !== delimiter) {
      segment += h[i];
      i++;
    }
    for (let j = 0; j < n.length; j++) {
      segment = segment.split(n[j]).join(String(j));
    }
    const charCode = convertBase(segment, e, 10) - t;
    if (charCode >= 0 && charCode <= 0xffff) {
      out += String.fromCharCode(charCode);
    }
  }

  try {
    return decodeURIComponent(escape(out));
  } catch {
    return out;
  }
}

function unwrapRapidCdnInnerUrl(
  rawUrl: string,
  isSafeUrl: (u: string) => boolean
): { url: string; filename?: string } {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.hostname.toLowerCase().includes("rapidcdn")) {
      return { url: rawUrl };
    }
    const token = parsed.searchParams.get("token") || "";
    const parts = token.split(".");
    if (parts.length < 2) return { url: rawUrl };
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64.length % 4 ? "=".repeat(4 - (b64.length % 4)) : "";
    const jsonStr =
      typeof Buffer !== "undefined"
        ? Buffer.from(b64 + pad, "base64").toString("utf8")
        : atob(b64 + pad);
    const payload = JSON.parse(jsonStr) as { url?: unknown; filename?: unknown };
    const inner = typeof payload?.url === "string" ? payload.url.trim() : "";
    const filename = typeof payload?.filename === "string" ? payload.filename.trim() : undefined;
    if (inner && isSafeUrl(inner)) {
      return { url: inner, filename };
    }
    return { url: rawUrl, filename };
  } catch {
    return { url: rawUrl };
  }
}

async function fetchSnapSaveMedia(
  targetUrl: string,
  isSafeUrl: (u: string) => boolean
): Promise<SnapSaveResult | null> {
  if (!isSafeUrl(targetUrl)) return null;
  try {
    const res = await fetch("https://snapsave.app/action.php?lang=en", {
      method: "POST",
      headers: {
        "User-Agent": DESKTOP_UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://snapsave.app",
        Referer: "https://snapsave.app/",
        Accept: "*/*",
      },
      body: `url=${encodeURIComponent(targetUrl)}`,
      signal: AbortSignal.timeout(11000),
    });
    if (!res.ok) return null;
    const raw = await res.text();
    const decoded = decodeSnapSavePayload(raw);
    if (!decoded) return null;

    if (
      /document\.querySelector\(["']#alert["']\)\.innerHTML/i.test(decoded) &&
      !/download-section/i.test(decoded)
    ) {
      return null;
    }

    const htmlMatch = decoded.match(/innerHTML\s*=\s*"([\s\S]*?)";/);
    const html = htmlMatch
      ? htmlMatch[1].replace(/\\"/g, '"').replace(/\\\//g, "/").replace(/\\n/g, "")
      : decoded;

    const items: SnapSaveParsedItem[] = [];
    const seenUrls = new Set<string>();

    // 1. Formato em grade de cards (Instagram Stories, Reels, Carrossel, Perfil)
    const blocks = html.split(/<div class="download-items">/i).slice(1);
    for (const block of blocks) {
      const thumbRaw = block.match(/<img[^>]+src="([^"]+)"/i)?.[1] || "";
      const hrefRaw = block.match(/<a[^>]+href="(https?:\/\/[^"]+)"/i)?.[1] || "";
      const decodedHref = decodeHtmlEntitiesFull(hrefRaw).trim();
      const decodedThumb = decodeHtmlEntitiesFull(thumbRaw).trim();
      if (!decodedHref || !isSafeUrl(decodedHref)) continue;

      // Extrai a URL CDN nativa (scontent/cdninstagram/fbcdn) de dentro do token RapidCDN para
      // entregar video/mp4 real com suporte a Range e miniaturas na proporção real original
      const unwrappedMedia = unwrapRapidCdnInnerUrl(decodedHref, isSafeUrl);
      const unwrappedThumb = decodedThumb
        ? unwrapRapidCdnInnerUrl(decodedThumb, isSafeUrl)
        : { url: "" };

      const directUrl = unwrappedMedia.url;
      const thumbUrl = unwrappedThumb.url || decodedThumb;
      if (!directUrl || !isSafeUrl(directUrl) || seenUrls.has(directUrl)) continue;
      seenUrls.add(directUrl);

      const isVideo =
        /icon-dlvideo|Download\s+Video/i.test(block) ||
        /\.mp4(\?|$)/i.test(directUrl) ||
        /\.mp4$/i.test(unwrappedMedia.filename || "");
      items.push({
        type: isVideo ? "video" : "image",
        directUrl,
        thumbnail: thumbUrl && isSafeUrl(thumbUrl) ? thumbUrl : isVideo ? "" : directUrl,
        quality: isVideo ? "1080p" : "original",
        label: isVideo ? "Vídeo HD Original" : "Foto HD Original",
      });
    }

    // 2. Formato em tabela de qualidades (Facebook Vídeos / Watch / Reels)
    const tableVideos: SnapSaveParsedItem[] = [];
    const mediaTitle = decodeHtmlEntitiesFull(
      html.match(/<div class="content">[\s\S]*?<strong>([^<]+)<\/strong>/i)?.[1] ||
        html.match(/<span class="video-des">([^<]+)<\/span>/i)?.[1] ||
        ""
    ).trim();
    const mediaThumbRaw =
      html.match(/<figure class="media-left">[\s\S]*?<img[^>]+src="([^"]+)"/i)?.[1] || "";
    const mediaThumbDecoded = decodeHtmlEntitiesFull(mediaThumbRaw).trim();
    const mediaThumb = mediaThumbDecoded
      ? unwrapRapidCdnInnerUrl(mediaThumbDecoded, isSafeUrl).url
      : "";
    const safeMediaThumb = mediaThumb && isSafeUrl(mediaThumb) ? mediaThumb : "";

    for (const rowMatch of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const row = rowMatch[1];
      const qualityText = decodeHtmlEntitiesFull(
        row.match(/<td[^>]*class="[^"]*video-quality[^"]*"[^>]*>([\s\S]*?)<\/td>/i)?.[1] || ""
      )
        .replace(/<[^>]+>/g, "")
        .trim();
      const hrefRaw = row.match(/<a[^>]+href="(https?:\/\/[^"]+)"/i)?.[1] || "";
      const decodedHref = decodeHtmlEntitiesFull(hrefRaw).trim();
      if (!decodedHref || !isSafeUrl(decodedHref)) continue;
      const directUrl = unwrapRapidCdnInnerUrl(decodedHref, isSafeUrl).url;
      if (!directUrl || !isSafeUrl(directUrl) || seenUrls.has(directUrl)) continue;
      seenUrls.add(directUrl);

      const qNum = qualityText.match(/(\d{3,4}p)/i)?.[1] || (qualityText.toLowerCase().includes("hd") ? "1080p" : "720p");
      tableVideos.push({
        type: "video",
        directUrl,
        thumbnail: safeMediaThumb,
        quality: qNum.toLowerCase(),
        label: qualityText || `MP4 · ${qNum}`,
      });
    }

    // Ordena vídeos de tabela da maior resolução para a menor
    tableVideos.sort((a, b) => {
      const an = parseInt(a.quality, 10) || 0;
      const bn = parseInt(b.quality, 10) || 0;
      return bn - an;
    });

    if (items.length === 0 && tableVideos.length === 0) return null;

    return {
      title: mediaTitle || undefined,
      thumbnail: safeMediaThumb || items[0]?.thumbnail || undefined,
      items,
      tableVideos,
    };
  } catch {
    return null;
  }
}

/* ==================== YOUTUBE ==================== */

async function handleYouTube(
  rawInput: string,
  mode: SocialEngineMode,
  deps: SocialCoreDeps
): Promise<SocialExtractResponse> {
  const cleanUrl = normalizeSocialUrl(rawInput);
  if (!isAllowedHostForPlatform(cleanUrl, "youtube", deps.isSafeUrl)) {
    return {
      success: false,
      platform: "youtube",
      mode,
      sourceUrl: cleanUrl,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "YouTube",
      formats: [],
      error: "Informe um link válido do YouTube (vídeo, Shorts ou live).",
    };
  }

  const ytId = extractYouTubeId(cleanUrl);
  if (!ytId) {
    return {
      success: false,
      platform: "youtube",
      mode,
      sourceUrl: cleanUrl,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "YouTube",
      formats: [],
      error: "Não foi possível identificar o ID deste vídeo do YouTube.",
    };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${ytId}`;

  const thumbCandidates: SocialThumbnailVariant[] = [
    {
      id: "yt_maxres",
      label: "Full HD Original (MaxRes)",
      resolution: "1280 × 720 px",
      width: 1280,
      height: 720,
      url: `https://i.ytimg.com/vi/${ytId}/maxresdefault.jpg`,
      extension: "jpg",
    },
    {
      id: "yt_sd",
      label: "Alta Definição (SD)",
      resolution: "640 × 480 px",
      width: 640,
      height: 480,
      url: `https://i.ytimg.com/vi/${ytId}/sddefault.jpg`,
      extension: "jpg",
    },
    {
      id: "yt_hq",
      label: "Padrão HQ",
      resolution: "480 × 360 px",
      width: 480,
      height: 360,
      url: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      extension: "jpg",
    },
    {
      id: "yt_mq",
      label: "Média (MQ)",
      resolution: "320 × 180 px",
      width: 320,
      height: 180,
      url: `https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`,
      extension: "jpg",
    },
  ];

  const probeThumbsPromise = Promise.all(
    thumbCandidates.map(async (item) => {
      try {
        const res = await fetch(item.url, {
          method: "HEAD",
          signal: AbortSignal.timeout(4000),
        });
        if (res.ok) {
          const len = Number(res.headers.get("content-length") || "0");
          if (len === 0 || len > 2500) return item;
        }
      } catch {}
      return null;
    })
  ).then((arr) => arr.filter(Boolean) as SocialThumbnailVariant[]);

  const fetchOembed = async () => {
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (oembedRes.ok) {
        return (await oembedRes.json().catch(() => null)) as any;
      }
    } catch {}
    return null;
  };

  if (mode === "thumbnail") {
    const [oembed, validThumbs] = await Promise.all([fetchOembed(), probeThumbsPromise]);
    const finalThumbs = validThumbs.length > 0 ? validThumbs : [thumbCandidates[2]];
    const bestThumb = finalThumbs[0];
    return {
      success: true,
      platform: "youtube",
      mode,
      sourceUrl: canonicalUrl,
      title: oembed?.title ? String(oembed.title) : "Thumbnail do YouTube",
      author: oembed?.author_name ? String(oembed.author_name) : "YouTube",
      thumbnail: bestThumb.url,
      platformLabel: "YouTube · Thumbnail HD",
      thumbnails: finalThumbs,
      formats: finalThumbs.map((t, i) => ({
        id: t.id,
        type: "image",
        quality: i === 0 ? "4k" : "1080p",
        resolution: t.resolution,
        extension: "jpg",
        label: `JPG · ${t.label} (${t.resolution})`,
        badge: i === 0 ? "MÁXIMA HD" : t.resolution,
        directUrl: t.url,
        isPopular: i === 0,
      })),
    };
  }

  const [extracted, validThumbs] = await Promise.all([
    deps.extractBase(canonicalUrl),
    probeThumbsPromise,
  ]);
  const finalThumbs = validThumbs.length > 0 ? validThumbs : [thumbCandidates[2]];
  const bestThumb = finalThumbs[0]?.url || extracted.thumbnail || thumbCandidates[2].url;

  if (extracted.success && extracted.formats.length > 0) {
    return {
      success: true,
      platform: "youtube",
      mode,
      sourceUrl: canonicalUrl,
      title: extracted.title || "Vídeo do YouTube",
      author: extracted.author || "YouTube",
      thumbnail: bestThumb,
      duration: extracted.duration,
      platformLabel: extracted.platformLabel || "YouTube HD",
      formats: extracted.formats,
      thumbnails: finalThumbs,
    };
  }

  const oembed = await fetchOembed();
  return {
    success: true,
    platform: "youtube",
    mode,
    sourceUrl: canonicalUrl,
    title: oembed?.title ? String(oembed.title) : "Vídeo do YouTube",
    author: oembed?.author_name ? String(oembed.author_name) : "YouTube",
    thumbnail: bestThumb,
    platformLabel: "YouTube HD",
    thumbnails: finalThumbs,
    formats: [
      {
        id: "v_best",
        type: "video",
        quality: "best",
        resolution: "Máxima Resolução Disponível (4K/1080p)",
        extension: "mp4",
        label: "MP4 · Máxima Qualidade",
        badge: "MAX HD",
        directUrl: canonicalUrl,
        isPopular: true,
      },
      {
        id: "v_1080",
        type: "video",
        quality: "1080p",
        resolution: "1920 × 1080 Full HD",
        extension: "mp4",
        label: "MP4 · 1080p Full HD",
        badge: "1080P",
        directUrl: canonicalUrl,
      },
      {
        id: "v_720",
        type: "video",
        quality: "720p",
        resolution: "1280 × 720 HD",
        extension: "mp4",
        label: "MP4 · 720p HD",
        badge: "720P",
        directUrl: canonicalUrl,
      },
      {
        id: "a_320",
        type: "audio",
        quality: "320k",
        bitrate: "320 kbps",
        extension: "mp3",
        label: "MP3 · 320 kbps Estúdio",
        badge: "320 KBPS",
        directUrl: canonicalUrl,
        isPopular: mode === "audio",
      },
      {
        id: "a_192",
        type: "audio",
        quality: "192k",
        bitrate: "192 kbps",
        extension: "mp3",
        label: "MP3 · 192 kbps Alta",
        badge: "192 KBPS",
        directUrl: canonicalUrl,
      },
      {
        id: "i_thumb_hd",
        type: "image",
        quality: "4k",
        resolution: finalThumbs[0]?.resolution || "1280 × 720 px",
        extension: "jpg",
        label: "JPG · Thumbnail Original HD",
        badge: "THUMB HD",
        directUrl: bestThumb,
      },
    ],
  };
}

/* ==================== INSTAGRAM (PERFIL HD, STORIES PÚBLICOS, REELS E CARROSSEL) ==================== */

async function fetchProfileViaThreads(
  username: string,
  isSafeUrl: (u: string) => boolean
): Promise<SocialProfileInfo | null> {
  for (const base of ["https://www.threads.net", "https://www.threads.com"]) {
    try {
      const res = await fetch(`${base}/@${encodeURIComponent(username)}`, {
        headers: {
          "User-Agent": FB_CRAWLER_UA,
          "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const html = await res.text();

      const ogImgRaw =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i)?.[1] ||
        html.match(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        "";
      const ogImg = decodeHtmlEntitiesFull(ogImgRaw).trim();

      if (
        !ogImg ||
        !isSafeUrl(ogImg) ||
        ogImg.includes("static.cdninstagram.com/rsrc") ||
        ogImg.includes("threads_logo")
      ) {
        continue;
      }

      const ogTitleRaw =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        "";
      const ogDescRaw =
        html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)?.[1] ||
        "";

      const decodedTitle = decodeHtmlEntitiesFull(ogTitleRaw);
      const cleanName = decodedTitle
        .replace(/\s*\(@[^)]+\)[\s\S]*$/i, "")
        .replace(/\s*[•·-]\s*Threads[\s\S]*$/i, "")
        .trim();

      const decodedDesc = decodeHtmlEntitiesFull(ogDescRaw);
      const followersCount = parseLocalizedCount(decodedDesc);
      // Limpa prefixo "92 seguidores • 4 threads • " para manter a bio limpa
      const cleanBio = decodedDesc
        .replace(
          /^[^•·]*?(?:seguidores|followers)\s*[•·]\s*(?:[^•·]*?threads\s*[•·]\s*)?/i,
          ""
        )
        .replace(/\.\s*Veja as conversas mais recentes[\s\S]*$/i, "")
        .replace(/\.\s*See the latest conversations[\s\S]*$/i, "")
        .trim()
        .slice(0, 220);

      const isVerified = /"is_verified"\s*:\s*true/i.test(html);

      return {
        username,
        fullName: cleanName || `@${username}`,
        biography: cleanBio || undefined,
        isPrivate: false,
        isVerified,
        followersCount,
        avatarUrl: ogImg,
        avatarHdUrl: ogImg,
      };
    } catch {}
  }
  return null;
}

async function fetchProfileViaInstagramDirect(
  username: string,
  isSafeUrl: (u: string) => boolean
): Promise<{ profile: SocialProfileInfo | null; userId?: string }> {
  for (const host of ["i.instagram.com", "www.instagram.com"]) {
    try {
      const res = await fetch(
        `https://${host}/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`,
        {
          headers: {
            "User-Agent": DESKTOP_UA,
            "X-IG-App-ID": IG_APP_ID,
            Accept: "application/json",
            "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
            Referer: `https://www.instagram.com/${username}/`,
          },
          signal: AbortSignal.timeout(6500),
        }
      );
      if (!res.ok) continue;
      const json: any = await res.json().catch(() => null);
      const user = json?.data?.user;
      if (user && (user.profile_pic_url_hd || user.profile_pic_url)) {
        const hdUrl = String(user.profile_pic_url_hd || user.profile_pic_url);
        const stdUrl = String(user.profile_pic_url || hdUrl);
        if (isSafeUrl(hdUrl)) {
          return {
            userId: user.id ? String(user.id) : undefined,
            profile: {
              username: String(user.username || username),
              fullName: String(user.full_name || `@${username}`),
              biography:
                typeof user.biography === "string" ? user.biography.slice(0, 220) : undefined,
              isPrivate: Boolean(user.is_private),
              isVerified: Boolean(user.is_verified),
              followersCount:
                typeof user.edge_followed_by?.count === "number"
                  ? user.edge_followed_by.count
                  : undefined,
              avatarUrl: stdUrl,
              avatarHdUrl: hdUrl,
            },
          };
        }
      }
    } catch {}
  }
  return { profile: null };
}

function unwrapJwtProxyMediaUrl(
  rawUrl: string,
  isSafeUrl: (u: string) => boolean
): string {
  try {
    const parsed = new URL(rawUrl);
    const token = parsed.searchParams.get("token");
    if (!token) return rawUrl;
    const parts = token.split(".");
    if (parts.length < 2) return rawUrl;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
    const innerUrl = typeof payload?.url === "string" ? payload.url.trim() : "";
    if (innerUrl && isSafeUrl(innerUrl)) {
      return innerUrl;
    }
  } catch {}
  return rawUrl;
}

async function fetchLiveAvatarViaInstaSave(
  username: string,
  isSafeUrl: (u: string) => boolean
): Promise<string | null> {
  try {
    const res = await fetch("https://api.instasave.website/dp", {
      method: "POST",
      headers: {
        "User-Agent": DESKTOP_UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://instasave.website",
        Referer: "https://instasave.website/",
      },
      body: new URLSearchParams({ url: username }).toString(),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const raw = await res.text();
    const unescaped = raw
      .replace(/\\x20/g, " ")
      .replace(/\\x22/g, '"')
      .replace(/\\x27/g, "'")
      .replace(/\\\//g, "/");
    const urls = [
      ...new Set(
        [...unescaped.matchAll(/https:\/\/cdn\.instasave\.website\/\?token=[A-Za-z0-9_.-]+/g)].map(
          (m) => m[0]
        )
      ),
    ];
    for (const proxyUrl of urls) {
      const direct = unwrapJwtProxyMediaUrl(proxyUrl, isSafeUrl);
      if (direct && isSafeUrl(direct) && !direct.includes("static.cdninstagram.com/rsrc")) {
        return direct;
      }
    }
  } catch {}
  return null;
}

async function fetchLiveStoriesViaInstaSave(
  username: string,
  isSafeUrl: (u: string) => boolean
): Promise<Array<{ type: "image" | "video"; directUrl: string; thumbnail?: string }>> {
  try {
    const res = await fetch("https://api.instasave.website/story", {
      method: "POST",
      headers: {
        "User-Agent": DESKTOP_UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Origin: "https://instasave.website",
        Referer: "https://instasave.website/",
      },
      body: new URLSearchParams({ url: username }).toString(),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const raw = await res.text();
    const unescaped = raw
      .replace(/\\x20/g, " ")
      .replace(/\\x22/g, '"')
      .replace(/\\x27/g, "'")
      .replace(/\\\//g, "/");

    const items: Array<{ type: "image" | "video"; directUrl: string; thumbnail?: string }> = [];
    const seen = new Set<string>();
    const cardParts = unescaped.split(/class="download-items"/i).slice(1);
    for (const part of cardParts) {
      const imgProxy = part.match(/<img[^>]+src="(https:\/\/cdn\.instasave\.website\/\?token=[^"]+)"/i)?.[1];
      const hrefProxy = part.match(/<a[^>]+href="(https:\/\/cdn\.instasave\.website\/\?token=[^"]+)"/i)?.[1];
      const direct = hrefProxy
        ? unwrapJwtProxyMediaUrl(hrefProxy, isSafeUrl)
        : imgProxy
        ? unwrapJwtProxyMediaUrl(imgProxy, isSafeUrl)
        : "";
      const thumb = imgProxy ? unwrapJwtProxyMediaUrl(imgProxy, isSafeUrl) : "";
      if (!direct || !isSafeUrl(direct) || seen.has(direct)) continue;
      seen.add(direct);
      const isVideo =
        /Download\s+Video/i.test(part) ||
        /\.mp4(?:\?|$)/i.test(direct) ||
        /\/o1\/v\//i.test(direct);
      items.push({
        type: isVideo ? "video" : "image",
        directUrl: direct,
        thumbnail: thumb && isSafeUrl(thumb) ? thumb : isVideo ? undefined : direct,
      });
    }
    return items;
  } catch {
    return [];
  }
}

interface InSnoopProfileResult {
  username: string;
  fullName: string;
  userId?: string;
  isPrivate: boolean;
  isVerified: boolean;
  avatarUrl?: string;
  storyRequestID?: string;
}

async function fetchLiveProfileViaInSnoop(
  username: string,
  isSafeUrl: (u: string) => boolean
): Promise<InSnoopProfileResult | null> {
  try {
    const res = await fetch(
      `https://insnoop.com/api/info/${encodeURIComponent(username)}`,
      {
        headers: {
          "User-Agent": DESKTOP_UA,
          Accept: "application/json",
          Referer: "https://insnoop.com/",
        },
        signal: AbortSignal.timeout(7000),
      }
    );
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    const info = json?.info;
    if (!info || typeof info !== "object" || !info.username) return null;
    const pic =
      typeof info.profile_pic_url === "string" && isSafeUrl(info.profile_pic_url)
        ? info.profile_pic_url
        : undefined;
    return {
      username: String(info.username || username),
      fullName: String(info.full_name || `@${username}`),
      userId: info.pk ? String(info.pk) : undefined,
      isPrivate: Boolean(info.is_private),
      isVerified: Boolean(info.is_verified),
      avatarUrl: pic,
      storyRequestID:
        typeof info.storyRequestID === "string" ? info.storyRequestID : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchInstagramPublicProfile(
  username: string,
  isSafeUrl: (u: string) => boolean
): Promise<{ profile: SocialProfileInfo | null; userId?: string; storyRequestID?: string }> {
  // Consulta APENAS fontes EM TEMPO REAL do Instagram em paralelo:
  // 1) API oficial web_profile_info (traz foto HD + bio + seguidores reais quando liberado)
  // 2) InstaSave DP (traz foto de perfil ORIGINAL 1080x1080 Full HD atualizada direto da CDN do Instagram)
  // 3) InSnoop Live Info (traz nome completo, status público/privado, verificado e userId reais em tempo real)
  const [directRes, liveHdAvatar, inSnoop] = await Promise.all([
    fetchProfileViaInstagramDirect(username, isSafeUrl),
    fetchLiveAvatarViaInstaSave(username, isSafeUrl),
    fetchLiveProfileViaInSnoop(username, isSafeUrl),
  ]);

  if (directRes.profile) {
    const bestAvatar = liveHdAvatar || directRes.profile.avatarHdUrl || directRes.profile.avatarUrl;
    return {
      userId: directRes.userId || inSnoop?.userId,
      storyRequestID: inSnoop?.storyRequestID,
      profile: {
        ...directRes.profile,
        avatarUrl: bestAvatar,
        avatarHdUrl: bestAvatar,
      },
    };
  }

  if (liveHdAvatar || inSnoop) {
    const bestAvatar = liveHdAvatar || inSnoop?.avatarUrl || "";
    return {
      userId: inSnoop?.userId,
      storyRequestID: inSnoop?.storyRequestID,
      profile: {
        username: inSnoop?.username || username,
        fullName: inSnoop?.fullName || `@${username}`,
        isPrivate: inSnoop?.isPrivate ?? false,
        isVerified: inSnoop?.isVerified ?? false,
        avatarUrl: bestAvatar,
        avatarHdUrl: bestAvatar,
      },
    };
  }

  // Fallback HTML da página pública do Instagram (sem misturar cache desatualizado de terceiros)
  try {
    const htmlRes = await fetch(`https://www.instagram.com/${encodeURIComponent(username)}/`, {
      headers: {
        "User-Agent": FB_CRAWLER_UA,
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(7000),
    });
    if (htmlRes.ok) {
      const html = await htmlRes.text();
      const hdMatch =
        html.match(/"profile_pic_url_hd"\s*:\s*"([^"]+)"/) ||
        html.match(/"hd_profile_pic_url_info"\s*:\s*\{[^}]*"url"\s*:\s*"([^"]+)"/);
      const ogImageMatch = html.match(
        /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
      );
      const ogTitleMatch = html.match(
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
      );
      const ogDescMatch = html.match(
        /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
      );
      const idMatch = html.match(/"profilePage_(\d+)"/) || html.match(/"user_id"\s*:\s*"(\d+)"/);
      const privateMatch = html.match(/"is_private"\s*:\s*(true|false)/);

      const rawPic = decodeHtmlEntitiesFull(hdMatch?.[1] || ogImageMatch?.[1] || "").trim();
      if (rawPic && isSafeUrl(rawPic) && !rawPic.includes("static.cdninstagram.com/rsrc")) {
        const cleanTitle = decodeHtmlEntitiesFull(ogTitleMatch?.[1] || `@${username}`)
          .replace(/\s*\(@[^)]+\).*$/i, "")
          .trim();
        return {
          userId: idMatch?.[1],
          profile: {
            username,
            fullName: cleanTitle || `@${username}`,
            biography: ogDescMatch?.[1]
              ? decodeHtmlEntitiesFull(ogDescMatch[1]).slice(0, 220)
              : undefined,
            isPrivate: privateMatch ? privateMatch[1] === "true" : undefined,
            avatarUrl: rawPic,
            avatarHdUrl: rawPic,
          },
        };
      }
    }
  } catch {}

  // Último fallback de emergência apenas se TODAS as fontes diretas do Instagram falharem
  const threadsFallback = await fetchProfileViaThreads(username, isSafeUrl);
  if (threadsFallback) {
    return { profile: threadsFallback };
  }

  return { profile: null };
}

async function fetchInstagramPublicStoriesList(
  username: string,
  deps: SocialCoreDeps,
  userId?: string,
  directStoryUrl?: string,
  storyRequestID?: string
): Promise<SocialStoryItem[]> {
  const stories: SocialStoryItem[] = [];
  const seenUrls = new Set<string>();

  const pushStoryItem = (raw: {
    type: "image" | "video";
    directUrl: string;
    thumbnail?: string;
    takenAt?: number;
    duration?: number;
    width?: number;
    height?: number;
    id?: string;
  }) => {
    if (!raw.directUrl || !deps.isSafeUrl(raw.directUrl)) return;
    const dedupeKey = raw.directUrl;
    if (seenUrls.has(dedupeKey)) return;
    seenUrls.add(dedupeKey);

    const idx = stories.length + 1;
    const thumb =
      raw.thumbnail && deps.isSafeUrl(raw.thumbnail)
        ? raw.thumbnail
        : raw.type === "image"
        ? raw.directUrl
        : "";
    stories.push({
      id: raw.id || `story_${username}_${idx}`,
      index: idx,
      type: raw.type,
      title: `Story ${String(idx).padStart(2, "0")} · @${username}`,
      thumbnail: thumb,
      directUrl: raw.directUrl,
      extension: raw.type === "video" ? "mp4" : "jpg",
      takenAt: formatRelativeTime(raw.takenAt),
      duration: raw.type === "video" ? formatDurationSecs(raw.duration) : undefined,
      width: raw.width,
      height: raw.height,
    });
  };

  // 1. Fontes primárias ao vivo em paralelo: InstaSave Story + SnapSave Stories (links diretos da CDN do Instagram)
  const snapTarget =
    directStoryUrl || `https://www.instagram.com/stories/${encodeURIComponent(username)}/`;

  const [instaSaveStories, snapPrimary] = await Promise.all([
    fetchLiveStoriesViaInstaSave(username, deps.isSafeUrl),
    fetchSnapSaveMedia(snapTarget, deps.isSafeUrl),
  ]);

  if (instaSaveStories.length > 0) {
    for (const item of instaSaveStories) {
      pushStoryItem({
        type: item.type,
        directUrl: item.directUrl,
        thumbnail: item.thumbnail,
      });
    }
  }

  if (stories.length === 0 && snapPrimary && snapPrimary.items.length > 0) {
    for (const item of snapPrimary.items) {
      pushStoryItem({
        type: item.type,
        directUrl: item.directUrl,
        thumbnail: item.thumbnail,
      });
    }
  }

  if (stories.length === 0 && directStoryUrl) {
    const snapProfileStories = await fetchSnapSaveMedia(
      `https://www.instagram.com/stories/${encodeURIComponent(username)}/`,
      deps.isSafeUrl
    );
    if (snapProfileStories && snapProfileStories.items.length > 0) {
      for (const item of snapProfileStories.items) {
        pushStoryItem({
          type: item.type,
          directUrl: item.directUrl,
          thumbnail: item.thumbnail,
        });
      }
    }
  }

  // 2. Fallback ao vivo InSnoop Stories quando userId + storyRequestID estão disponíveis
  if (stories.length === 0 && userId && storyRequestID) {
    try {
      const sRes = await fetch(
        `https://insnoop.com/api/stories/${encodeURIComponent(username)}`,
        {
          method: "POST",
          headers: {
            "User-Agent": DESKTOP_UA,
            "Content-Type": "application/json",
            Origin: "https://insnoop.com",
            Referer: "https://insnoop.com/",
          },
          body: JSON.stringify({ token: "", pk: userId, storyRequestID }),
          signal: AbortSignal.timeout(7000),
        }
      );
      if (sRes.ok) {
        const sJson: any = await sRes.json().catch(() => null);
        const list: any[] = Array.isArray(sJson?.data) ? sJson.data : [];
        for (const item of list) {
          const isVideo = Number(item?.media_type) === 2 || Boolean(item?.video_url);
          const direct = String(
            isVideo
              ? item?.download_video_url || item?.video_url || ""
              : item?.cover_url || ""
          );
          if (!direct) continue;
          pushStoryItem({
            type: isVideo ? "video" : "image",
            directUrl: direct,
            thumbnail: typeof item?.cover_url === "string" ? item.cover_url : undefined,
            takenAt:
              typeof item?.taken_at === "number"
                ? Math.floor(item.taken_at / 1000)
                : undefined,
          });
        }
      }
    } catch {}
  }

  // 3. Fallback oficial i.instagram.com quando userId foi resolvido
  if (stories.length === 0 && userId) {
    try {
      const res = await fetch(
        `https://i.instagram.com/api/v1/feed/reels_media/?reel_ids=${encodeURIComponent(userId)}`,
        {
          headers: {
            "User-Agent": DESKTOP_UA,
            Accept: "application/json",
            "X-IG-App-ID": IG_APP_ID,
          },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (res.ok) {
        const json: any = await res.json().catch(() => null);
        const nodes: any[] =
          json?.reels_media?.[0]?.items ||
          json?.reels?.[userId]?.items ||
          [];
        for (const item of nodes) {
          if (!item || typeof item !== "object") continue;
          const vList = Array.isArray(item.video_versions) ? item.video_versions : [];
          const bestVid = vList
            .slice()
            .sort((a: any, b: any) => (Number(b?.width) || 0) - (Number(a?.width) || 0))[0];
          const iList = Array.isArray(item.image_versions2?.candidates)
            ? item.image_versions2.candidates
            : [];
          const bestImg = iList
            .slice()
            .sort((a: any, b: any) => (Number(b?.width) || 0) - (Number(a?.width) || 0))[0];
          const isVideo = Boolean(bestVid?.url && deps.isSafeUrl(bestVid.url));
          const directUrl = isVideo ? String(bestVid.url) : String(bestImg?.url || "");
          if (!directUrl) continue;
          pushStoryItem({
            id: item.pk ? String(item.pk) : undefined,
            type: isVideo ? "video" : "image",
            directUrl,
            thumbnail: bestImg?.url,
            takenAt: Number(item.taken_at || 0) || undefined,
            duration: Number(item.video_duration || 0) || undefined,
            width: Number(bestVid?.width || bestImg?.width || 0) || undefined,
            height: Number(bestVid?.height || bestImg?.height || 0) || undefined,
          });
        }
      }
    } catch {}
  }

  // 4. Fallback motor base para links diretos de story
  if (stories.length === 0) {
    try {
      const fallbackUrl =
        directStoryUrl || `https://www.instagram.com/stories/${encodeURIComponent(username)}/`;
      const fallback = await deps.extractBase(fallbackUrl);
      if (fallback.success) {
        if (Array.isArray(fallback.carouselItems) && fallback.carouselItems.length > 0) {
          for (const item of fallback.carouselItems) {
            pushStoryItem({
              type: item.type,
              directUrl: item.directUrl,
              thumbnail: item.thumbnail,
              width: item.width,
              height: item.height,
            });
          }
        } else {
          const vidFmt = fallback.formats.find((f) => f.type === "video");
          const imgFmt = fallback.formats.find((f) => f.type === "image");
          if (vidFmt?.directUrl) {
            pushStoryItem({
              type: "video",
              directUrl: vidFmt.directUrl,
              thumbnail: fallback.thumbnail || imgFmt?.directUrl,
            });
          } else if (imgFmt?.directUrl) {
            pushStoryItem({
              type: "image",
              directUrl: imgFmt.directUrl,
              thumbnail: imgFmt.directUrl,
            });
          }
        }
      }
    } catch {}
  }

  return stories;
}

async function handleInstagram(
  rawInput: string,
  mode: SocialEngineMode,
  deps: SocialCoreDeps
): Promise<SocialExtractResponse> {
  const trimmed = rawInput.trim();
  const normalizedUrl = normalizeSocialUrl(trimmed);

  // MODO 1: FOTO DE PERFIL EM FULL HD ORIGINAL
  if (mode === "avatar") {
    const username = normalizeInstagramUsername(trimmed, deps.isSafeUrl);
    if (!username) {
      return {
        success: false,
        platform: "instagram",
        mode,
        sourceUrl: trimmed,
        title: "",
        author: "",
        thumbnail: "",
        platformLabel: "Instagram · Foto de Perfil HD",
        formats: [],
        error:
          "Informe o @usuario ou o link do perfil do Instagram (ex: @gmedificacao ou instagram.com/gmedificacao).",
      };
    }

    const { profile } = await fetchInstagramPublicProfile(username, deps.isSafeUrl);
    if (!profile || !profile.avatarHdUrl) {
      return {
        success: false,
        platform: "instagram",
        mode,
        sourceUrl: `https://www.instagram.com/${username}/`,
        title: `@${username}`,
        author: `@${username}`,
        thumbnail: "",
        platformLabel: "Instagram · Foto de Perfil HD",
        formats: [],
        error: `Não foi possível obter a foto de perfil em Full HD de @${username}. Verifique se o @usuario está escrito corretamente e se o perfil é público.`,
      };
    }

    return {
      success: true,
      platform: "instagram",
      mode,
      sourceUrl: `https://www.instagram.com/${profile.username}/`,
      title: `Foto de Perfil HD · @${profile.username}`,
      author: profile.fullName || `@${profile.username}`,
      thumbnail: profile.avatarHdUrl,
      platformLabel: "Instagram · Foto de Perfil Full HD",
      profile,
      formats: [
        {
          id: "ig_avatar_hd",
          type: "image",
          quality: "4k",
          resolution: "Full HD · Tamanho Original",
          extension: "jpg",
          label: "JPG · Foto de Perfil Original (Full HD)",
          badge: "FULL HD ORIGINAL",
          directUrl: profile.avatarHdUrl,
          isPopular: true,
        },
      ],
    };
  }

  // MODO 2: STORIES PÚBLICOS (LISTA COMPLETA DE FOTOS E VÍDEOS DO USUÁRIO PÚBLICO)
  if (mode === "story") {
    const username = normalizeInstagramUsername(trimmed, deps.isSafeUrl);
    const isDirectStoryUrl = /^https?:\/\/[^/]*instagram\.com\/stories\/[^/]+\/\d+/i.test(
      normalizedUrl
    );

    if (!username && !isDirectStoryUrl) {
      return {
        success: false,
        platform: "instagram",
        mode,
        sourceUrl: trimmed,
        title: "",
        author: "",
        thumbnail: "",
        platformLabel: "Instagram · Stories Públicos",
        formats: [],
        error:
          "Informe o @usuario público ou cole o link de um Story (ex: @gmedificacao ou instagram.com/stories/gmedificacao/).",
      };
    }

    // Executa lookup de perfil e busca de stories EM PARALELO para resposta ultra-rápida!
    const [profileLookup, initialStories] = await Promise.all([
      username
        ? fetchInstagramPublicProfile(username, deps.isSafeUrl)
        : Promise.resolve({ profile: null, userId: undefined, storyRequestID: undefined }),
      username
        ? fetchInstagramPublicStoriesList(
            username,
            deps,
            undefined,
            isDirectStoryUrl ? normalizedUrl : undefined
          )
        : Promise.resolve([]),
    ]);

    const profile = profileLookup.profile;
    let stories = initialStories;

    if (profile?.isPrivate && stories.length === 0) {
      return {
        success: false,
        platform: "instagram",
        mode,
        sourceUrl: `https://www.instagram.com/${username}/`,
        title: `Stories de @${username}`,
        author: profile.fullName || `@${username}`,
        thumbnail: profile.avatarHdUrl || "",
        platformLabel: "Instagram · Conta Privada",
        profile,
        formats: [],
        error: `A conta @${username} é privada. Só é possível listar e baixar Stories de perfis públicos.`,
      };
    }

    // Se ainda vazio e temos userId ou storyRequestID, tenta uma segunda passagem ao vivo
    if (stories.length === 0 && username && (profileLookup.userId || profileLookup.storyRequestID)) {
      stories = await fetchInstagramPublicStoriesList(
        username,
        deps,
        profileLookup.userId,
        isDirectStoryUrl ? normalizedUrl : undefined,
        profileLookup.storyRequestID
      );
    }

    const displayHandle = username ? `@${username}` : "Instagram";
    if (stories.length === 0) {
      // Se o perfil público existe, retorna sucesso com o perfil + aviso limpo em vez de erro falso
      if (profile) {
        return {
          success: true,
          platform: "instagram",
          mode,
          sourceUrl: `https://www.instagram.com/${username}/`,
          title: `Stories Públicos de ${displayHandle}`,
          author: profile.fullName || displayHandle,
          thumbnail: profile.avatarHdUrl || "",
          platformLabel: "Instagram · Perfil Público",
          profile,
          stories: [],
          formats: [],
          note: `O perfil público ${displayHandle} foi localizado, mas não possui Stories ativos nas últimas 24 horas. Você pode baixar a foto de perfil em Full HD abaixo.`,
        };
      }

      return {
        success: false,
        platform: "instagram",
        mode,
        sourceUrl: username ? `https://www.instagram.com/stories/${username}/` : normalizedUrl,
        title: `Stories de ${displayHandle}`,
        author: displayHandle,
        thumbnail: "",
        platformLabel: "Instagram · Stories Públicos",
        formats: [],
        error: `Nenhum Story público ativo foi encontrado para ${displayHandle} nas últimas 24 horas. Confirme se o @usuario está correto e possui Stories publicados hoje.`,
      };
    }

    return {
      success: true,
      platform: "instagram",
      mode,
      sourceUrl: username ? `https://www.instagram.com/stories/${username}/` : normalizedUrl,
      title: `Stories Públicos de ${displayHandle} (${stories.length})`,
      author: profile?.fullName || displayHandle,
      thumbnail: profile?.avatarHdUrl || stories[0]?.thumbnail || "",
      platformLabel: `Instagram · ${stories.length} ${stories.length === 1 ? "Story HD" : "Stories HD"}`,
      profile: profile || undefined,
      stories,
      formats: stories.map((s) => ({
        id: s.id,
        type: s.type === "video" ? "video" : "image",
        quality: "best",
        resolution: s.type === "video" ? "Vídeo HD Original" : "Foto HD Original",
        extension: s.extension,
        label: `${s.extension.toUpperCase()} · ${s.title}`,
        badge: s.type === "video" ? "VÍDEO HD" : "FOTO HD",
        directUrl: s.directUrl,
      })),
    };
  }

  // MODO 3: VÍDEOS, REELS, CARROSSEL COMPLETO (OU PERFIL PÚBLICO COM POSTS!)
  const isPostOrReelUrl =
    isAllowedHostForPlatform(normalizedUrl, "instagram", deps.isSafeUrl) &&
    /instagram\.com\/(?:[^/]+\/)?(p|reel|reels|tv)\//i.test(normalizedUrl);

  const profileHandle = !isPostOrReelUrl
    ? normalizeInstagramUsername(trimmed, deps.isSafeUrl)
    : null;

  // Se o usuário digitou um @usuario ou link de perfil nas abas Vídeo/Carrossel, extrai a galeria pública do perfil!
  if (profileHandle) {
    const [profileLookup, snapProfile] = await Promise.all([
      fetchInstagramPublicProfile(profileHandle, deps.isSafeUrl),
      fetchSnapSaveMedia(`https://www.instagram.com/${profileHandle}`, deps.isSafeUrl),
    ]);

    if (snapProfile && snapProfile.items.length > 0) {
      // Na aba Vídeo / Reels, prioriza os vídeos no topo sem esconder as demais mídias do perfil
      const orderedItems =
        mode === "video"
          ? [
              ...snapProfile.items.filter((i) => i.type === "video"),
              ...snapProfile.items.filter((i) => i.type !== "video"),
            ]
          : snapProfile.items;
      const capped = orderedItems.slice(0, 60);
      const carouselItems: SocialCarouselItem[] = capped.map((item, idx) => ({
        index: idx + 1,
        type: item.type,
        title: `@${profileHandle} · ${item.type === "video" ? "Vídeo" : "Foto"} ${String(idx + 1).padStart(2, "0")}`,
        thumbnail: item.thumbnail,
        directUrl: item.directUrl,
        imageUrl: item.type === "image" ? item.directUrl : item.thumbnail,
        extension: item.type === "video" ? "mp4" : "jpg",
      }));

      const videoCount = carouselItems.filter((c) => c.type === "video").length;
      return {
        success: true,
        platform: "instagram",
        mode,
        sourceUrl: `https://www.instagram.com/${profileHandle}/`,
        title: `Publicações Públicas de @${profileHandle} (${carouselItems.length})`,
        author: profileLookup.profile?.fullName || `@${profileHandle}`,
        thumbnail: profileLookup.profile?.avatarHdUrl || carouselItems[0]?.thumbnail || "",
        platformLabel:
          videoCount > 0
            ? `Instagram · Perfil Público (${videoCount} ${videoCount === 1 ? "vídeo" : "vídeos"} · ${carouselItems.length} mídias)`
            : `Instagram · Perfil Público (${carouselItems.length} mídias HD)`,
        profile: profileLookup.profile || undefined,
        carouselItems,
        formats: [],
      };
    }

    return {
      success: false,
      platform: "instagram",
      mode,
      sourceUrl: `https://www.instagram.com/${profileHandle}/`,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "Instagram",
      formats: [],
      error:
        mode === "carousel"
          ? "Não foi possível carregar os posts deste perfil. Cole o link direto do post carrossel (instagram.com/p/...) ou verifique se o perfil é público."
          : "Não foi possível carregar os vídeos deste perfil. Cole o link direto do Reel/Vídeo (instagram.com/reel/...) ou use a aba Stories Públicos.",
    };
  }

  if (!isAllowedHostForPlatform(normalizedUrl, "instagram", deps.isSafeUrl)) {
    return {
      success: false,
      platform: "instagram",
      mode,
      sourceUrl: trimmed,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "Instagram",
      formats: [],
      error:
        mode === "carousel"
          ? "Cole o link de um post/carrossel do Instagram (ex: instagram.com/p/...) ou informe o @usuario público."
          : "Cole o link de um Reel ou vídeo do Instagram (ex: instagram.com/reel/...) ou informe o @usuario público.",
    };
  }

  // Extrai via motor base + SnapSave como fallback de alta confiabilidade para Reels e Carrosséis completos
  const extracted = await deps.extractBase(normalizedUrl);
  const needSnapFallback =
    !extracted.success ||
    extracted.formats.length === 0 ||
    (mode === "carousel" && (!extracted.carouselItems || extracted.carouselItems.length <= 1)) ||
    (mode === "video" && !extracted.formats.some((f) => f.type === "video"));

  let snapData: SnapSaveResult | null = null;
  if (needSnapFallback) {
    snapData = await fetchSnapSaveMedia(normalizedUrl, deps.isSafeUrl);
  }

  if (!extracted.success && !snapData) {
    return {
      success: false,
      platform: "instagram",
      mode,
      sourceUrl: normalizedUrl,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "Instagram",
      formats: [],
      error:
        extracted.error ||
        "Não foi possível extrair esta publicação do Instagram (verifique se o link está correto e a conta é pública).",
    };
  }

  // Mescla resultados priorizando carrossel/vídeo em HD do SnapSave quando o motor base não trouxe tudo
  let slides: SocialCarouselItem[] | undefined = extracted.carouselItems;
  let formats: SocialFormatItem[] = extracted.success ? [...extracted.formats] : [];

  if (snapData && snapData.items.length > 0) {
    if (!slides || snapData.items.length > slides.length) {
      slides = snapData.items.map((item, idx) => ({
        index: idx + 1,
        type: item.type,
        title: `${extracted.title || "Instagram"} · Item ${String(idx + 1).padStart(2, "0")}`,
        thumbnail: item.thumbnail,
        directUrl: item.directUrl,
        imageUrl: item.type === "image" ? item.directUrl : item.thumbnail,
        extension: item.type === "video" ? "mp4" : "jpg",
      }));
    }

    const firstSnapVid = snapData.items.find((i) => i.type === "video");
    const firstSnapImg = snapData.items.find((i) => i.type === "image");
    if (firstSnapVid && !formats.some((f) => f.type === "video")) {
      formats.unshift({
        id: "v_ig_snap_hd",
        type: "video",
        quality: "1080p",
        resolution: "Full HD Original",
        extension: "mp4",
        label: "MP4 · Vídeo Full HD Original",
        badge: "FULL HD",
        directUrl: firstSnapVid.directUrl,
        isPopular: true,
      });
    }
    if (firstSnapImg && !formats.some((f) => f.type === "image")) {
      formats.push({
        id: "i_ig_snap_hd",
        type: "image",
        quality: "original",
        resolution: "Original HD",
        extension: "jpg",
        label: "JPG · Foto Original HD",
        badge: "ORIGINAL HD",
        directUrl: firstSnapImg.directUrl,
        isPopular: formats.length === 0,
      });
    }
  }

  if ((!slides || slides.length === 0) && (mode === "carousel" || extracted.detectedMediaKind === "image")) {
    const vid = formats.find((f) => f.type === "video");
    const img = formats.find((f) => f.type === "image");
    if (vid?.directUrl || img?.directUrl) {
      slides = [
        {
          index: 1,
          type: vid?.directUrl ? "video" : "image",
          title: `${extracted.title || "Mídia Instagram"} · Item 01`,
          thumbnail: extracted.thumbnail || img?.directUrl || "",
          directUrl: vid?.directUrl || img!.directUrl,
          imageUrl: img?.directUrl || extracted.thumbnail,
          extension: vid?.directUrl ? "mp4" : "jpg",
        },
      ];
    }
  }

  return {
    success: true,
    platform: "instagram",
    mode,
    sourceUrl: normalizedUrl,
    title: decodeHtmlEntitiesFull(extracted.title || snapData?.title || "Publicação do Instagram"),
    author: decodeHtmlEntitiesFull(extracted.author || "Instagram"),
    thumbnail: extracted.thumbnail || snapData?.thumbnail || slides?.[0]?.thumbnail || "",
    duration: extracted.duration,
    platformLabel:
      slides && slides.length > 1
        ? `Instagram · Carrossel (${slides.length} itens HD)`
        : extracted.platformLabel || "Instagram HD",
    formats,
    carouselItems: slides,
  };
}

/* ==================== FACEBOOK (VÍDEOS HD, REELS, WATCH, FOTOS E ÁUDIO) ==================== */

async function handleFacebook(
  rawInput: string,
  mode: SocialEngineMode,
  deps: SocialCoreDeps
): Promise<SocialExtractResponse> {
  const cleanUrl = normalizeSocialUrl(rawInput);
  if (!isAllowedHostForPlatform(cleanUrl, "facebook", deps.isSafeUrl)) {
    return {
      success: false,
      platform: "facebook",
      mode,
      sourceUrl: cleanUrl,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "Facebook",
      formats: [],
      error: "Cole um link válido do Facebook (Vídeo, Reels, Watch, Foto ou link fb.watch).",
    };
  }

  // Consulta motor base; se falhar ou não trouxer vídeo HD, aciona SnapSave automaticamente
  const extracted = await deps.extractBase(cleanUrl);
  const needSnap =
    !extracted.success ||
    extracted.formats.length === 0 ||
    ((mode === "all" || mode === "video" || mode === "audio") &&
      !extracted.formats.some((f) => f.type === "video"));

  let snapData: SnapSaveResult | null = null;
  if (needSnap) {
    snapData = await fetchSnapSaveMedia(cleanUrl, deps.isSafeUrl);
  }

  if (!extracted.success && !snapData) {
    return {
      success: false,
      platform: "facebook",
      mode,
      sourceUrl: cleanUrl,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "Facebook",
      formats: [],
      error:
        extracted.error ||
        "Não foi possível extrair esta mídia do Facebook (verifique se a publicação é pública).",
    };
  }

  const formats: SocialFormatItem[] = extracted.success ? [...extracted.formats] : [];
  const seenUrls = new Set(formats.map((f) => f.directUrl));

  if (snapData) {
    const snapVideos =
      snapData.tableVideos.length > 0
        ? snapData.tableVideos
        : snapData.items.filter((i) => i.type === "video");

    snapVideos.forEach((sv, idx) => {
      if (seenUrls.has(sv.directUrl)) return;
      seenUrls.add(sv.directUrl);
      formats.push({
        id: `v_fb_snap_${idx + 1}`,
        type: "video",
        quality: sv.quality || (idx === 0 ? "1080p" : "720p"),
        resolution: sv.label || (idx === 0 ? "Full HD Original" : "HD"),
        extension: "mp4",
        label: `MP4 · ${sv.label || (idx === 0 ? "HD Original" : "Padrão")}`,
        badge: idx === 0 ? "HD ORIGINAL" : sv.quality.toUpperCase(),
        directUrl: sv.directUrl,
        isPopular: idx === 0 && !formats.some((f) => f.isPopular),
      });
    });

    const snapPhotos = snapData.items.filter((i) => i.type === "image");
    snapPhotos.forEach((sp, idx) => {
      if (seenUrls.has(sp.directUrl)) return;
      seenUrls.add(sp.directUrl);
      formats.push({
        id: `i_fb_snap_${idx + 1}`,
        type: "image",
        quality: "original",
        resolution: "Foto Original HD",
        extension: "jpg",
        label: `JPG · Foto ${idx + 1} Original HD`,
        badge: "FOTO HD",
        directUrl: sp.directUrl,
        isPopular: formats.length === 0 && idx === 0,
      });
    });
  }

  // Garante opção de extração de áudio quando há vídeo disponível
  const bestVideo = formats.find((f) => f.type === "video");
  if (bestVideo && !formats.some((f) => f.type === "audio")) {
    formats.push({
      id: "a_fb_audio_hq",
      type: "audio",
      quality: "192k",
      bitrate: "192 kbps",
      extension: "mp3",
      label: "MP3 · Áudio Original do Vídeo",
      badge: "ÁUDIO",
      directUrl: bestVideo.directUrl,
    });
  }

  const carouselItems: SocialCarouselItem[] | undefined =
    extracted.carouselItems && extracted.carouselItems.length > 1
      ? extracted.carouselItems
      : snapData && snapData.items.length > 1
      ? snapData.items.map((item, idx) => ({
          index: idx + 1,
          type: item.type,
          title: `${extracted.title || snapData?.title || "Facebook"} · Item ${String(idx + 1).padStart(2, "0")}`,
          thumbnail: item.thumbnail,
          directUrl: item.directUrl,
          imageUrl: item.type === "image" ? item.directUrl : item.thumbnail,
          extension: item.type === "video" ? "mp4" : "jpg",
        }))
      : undefined;

  return {
    success: true,
    platform: "facebook",
    mode,
    sourceUrl: extracted.url || cleanUrl,
    title: decodeHtmlEntitiesFull(extracted.title || snapData?.title || "Mídia do Facebook"),
    author: decodeHtmlEntitiesFull(extracted.author || "Facebook"),
    thumbnail: extracted.thumbnail || snapData?.thumbnail || "",
    duration: extracted.duration,
    platformLabel: extracted.platformLabel || "Facebook HD",
    formats,
    carouselItems,
  };
}

/* ==================== TIKTOK (SEM MARCA HD, ÁUDIO ORIGINAL E SLIDES) ==================== */

async function handleTikTok(
  rawInput: string,
  mode: SocialEngineMode,
  deps: SocialCoreDeps
): Promise<SocialExtractResponse> {
  const cleanUrl = normalizeSocialUrl(rawInput);
  if (!isAllowedHostForPlatform(cleanUrl, "tiktok", deps.isSafeUrl)) {
    return {
      success: false,
      platform: "tiktok",
      mode,
      sourceUrl: cleanUrl,
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: "TikTok",
      formats: [],
      error: "Cole um link válido do TikTok (vídeo, slide de fotos ou link curto vm.tiktok.com).",
    };
  }

  try {
    const tikRes = await fetch(
      `https://www.tikwm.com/api/?url=${encodeURIComponent(cleanUrl)}&hd=1`,
      {
        headers: { "User-Agent": DESKTOP_UA, Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      }
    );

    if (tikRes.ok) {
      const json: any = await tikRes.json().catch(() => null);
      const d = json?.data;
      if (json?.code === 0 && d) {
        const title = String(d.title || "Vídeo do TikTok").trim().slice(0, 140);
        const author = d.author?.unique_id
          ? `@${d.author.unique_id}`
          : d.author?.nickname || "TikTok";
        const coverUrl =
          (typeof d.origin_cover === "string" && deps.isSafeUrl(d.origin_cover)
            ? d.origin_cover
            : "") ||
          (typeof d.cover === "string" && deps.isSafeUrl(d.cover) ? d.cover : "");

        const hdVideoUrl = typeof d.hdplay === "string" && deps.isSafeUrl(d.hdplay) ? d.hdplay : "";
        const sdNoWmUrl = typeof d.play === "string" && deps.isSafeUrl(d.play) ? d.play : "";
        const musicUrl = typeof d.music === "string" && deps.isSafeUrl(d.music) ? d.music : "";

        const rawImages: string[] = Array.isArray(d.images)
          ? d.images.filter((u: unknown) => typeof u === "string" && deps.isSafeUrl(u))
          : [];

        const carouselItems: SocialCarouselItem[] | undefined =
          rawImages.length > 0
            ? rawImages.map((imgUrl, idx) => ({
                index: idx + 1,
                type: "image",
                title: `${title} · Slide ${String(idx + 1).padStart(2, "0")}`,
                thumbnail: imgUrl,
                directUrl: imgUrl,
                imageUrl: imgUrl,
                extension: "jpg",
              }))
            : undefined;

        const formats: SocialFormatItem[] = [];
        if (hdVideoUrl) {
          formats.push({
            id: "tt_hd_nowm",
            type: "video",
            quality: "1080p",
            resolution: "Full HD · Sem Marca d'Água",
            extension: "mp4",
            label: "MP4 · Full HD (Sem Marca d'Água)",
            badge: "FULL HD S/ MARCA",
            directUrl: hdVideoUrl,
            isPopular: true,
          });
        }
        if (sdNoWmUrl && sdNoWmUrl !== hdVideoUrl) {
          formats.push({
            id: "tt_nowm",
            type: "video",
            quality: "720p",
            resolution: "HD Original · Sem Marca d'Água",
            extension: "mp4",
            label: "MP4 · HD Padrão (Sem Marca d'Água)",
            badge: "HD S/ MARCA",
            directUrl: sdNoWmUrl,
            isPopular: !hdVideoUrl,
          });
        }
        if (musicUrl) {
          formats.push({
            id: "tt_audio_hq",
            type: "audio",
            quality: "320k",
            bitrate: "320 kbps",
            extension: "mp3",
            label: `MP3 · Áudio Original${
              d.music_info?.title ? ` (${String(d.music_info.title).slice(0, 36)})` : ""
            }`,
            badge: "ÁUDIO ORIGINAL",
            directUrl: musicUrl,
          });
        }
        if (coverUrl) {
          formats.push({
            id: "tt_cover_hd",
            type: "image",
            quality: "4k",
            resolution: "Capa Original HD",
            extension: "jpg",
            label: "JPG · Capa Original em Alta Resolução",
            badge: "CAPA HD",
            directUrl: coverUrl,
          });
        }

        if (formats.length > 0 || (carouselItems && carouselItems.length > 0)) {
          return {
            success: true,
            platform: "tiktok",
            mode,
            sourceUrl: cleanUrl,
            title,
            author,
            thumbnail: coverUrl || carouselItems?.[0]?.thumbnail || "",
            duration: formatDurationSecs(d.duration),
            platformLabel:
              carouselItems && carouselItems.length > 0
                ? `TikTok · Slides (${carouselItems.length} fotos HD)`
                : "TikTok · HD Sem Marca d'Água",
            formats,
            carouselItems,
          };
        }
      }
    }
  } catch {}

  const extracted = await deps.extractBase(cleanUrl);
  if (extracted.success && extracted.formats.length > 0) {
    return {
      success: true,
      platform: "tiktok",
      mode,
      sourceUrl: cleanUrl,
      title: extracted.title || "Vídeo do TikTok",
      author: extracted.author || "TikTok",
      thumbnail: extracted.thumbnail || "",
      duration: extracted.duration,
      platformLabel: extracted.platformLabel || "TikTok HD",
      formats: extracted.formats,
      carouselItems: extracted.carouselItems,
    };
  }

  // Fallback SnapSave para TikTok
  const snapData = await fetchSnapSaveMedia(cleanUrl, deps.isSafeUrl);
  if (snapData && (snapData.items.length > 0 || snapData.tableVideos.length > 0)) {
    const allItems = [...snapData.tableVideos, ...snapData.items];
    return {
      success: true,
      platform: "tiktok",
      mode,
      sourceUrl: cleanUrl,
      title: snapData.title || "Vídeo do TikTok",
      author: "TikTok",
      thumbnail: snapData.thumbnail || "",
      platformLabel: "TikTok HD",
      formats: allItems.map((it, idx) => ({
        id: `tt_snap_${idx + 1}`,
        type: it.type,
        quality: it.quality,
        resolution: it.label,
        extension: it.type === "video" ? "mp4" : "jpg",
        label: `${it.type === "video" ? "MP4" : "JPG"} · ${it.label}`,
        badge: idx === 0 ? "HD" : it.quality.toUpperCase(),
        directUrl: it.directUrl,
        isPopular: idx === 0,
      })),
    };
  }

  return {
    success: false,
    platform: "tiktok",
    mode,
    sourceUrl: cleanUrl,
    title: "",
    author: "",
    thumbnail: "",
    platformLabel: "TikTok",
    formats: [],
    error:
      extracted.error ||
      "Não foi possível extrair esta mídia do TikTok. Verifique se o vídeo é público.",
  };
}

export async function extractSocialMediaCore(
  params: { platform: SocialPlatform; mode: SocialEngineMode; input: string },
  deps: SocialCoreDeps
): Promise<SocialExtractResponse> {
  const platform = params.platform;
  const mode = params.mode || "all";
  const input = String(params.input || "").trim();

  if (!input || input.length > 2048) {
    return {
      success: false,
      platform,
      mode,
      sourceUrl: "",
      title: "",
      author: "",
      thumbnail: "",
      platformLabel: platform,
      formats: [],
      error: "Informe um link ou @usuario válido para iniciar a extração.",
    };
  }

  switch (platform) {
    case "youtube":
      return handleYouTube(input, mode, deps);
    case "instagram":
      return handleInstagram(input, mode, deps);
    case "facebook":
      return handleFacebook(input, mode, deps);
    case "tiktok":
      return handleTikTok(input, mode, deps);
    default:
      return {
        success: false,
        platform: "youtube",
        mode,
        sourceUrl: input,
        title: "",
        author: "",
        thumbnail: "",
        platformLabel: "Redes Sociais",
        formats: [],
        error: "Plataforma social não suportada.",
      };
  }
}
