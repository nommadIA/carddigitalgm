/**
 * Ícones Oficiais 3D (PNG) do Motor de Download de Redes Sociais
 * - Carregamento instantâneo (0ms) via assets locais incluídos no build de deploy
 * - Sincronização automática no Supabase Storage (bucket tenant-assets) + banco (app_settings)
 *   para ficar salvo no banco de dados e disponível globalmente em qualquer deploy/dispositivo.
 */
import { supabase } from "./supabase";
import type { SocialPlatform } from "./socialMediaClient";

const MASTER_TENANT_ID = "00000000-0000-0000-0000-000000000001";
const CACHE_KEY = "gm.social_engine_icons.v2";
const ICON_VERSION = "v2_glass_3d_png";

export type SocialEngineIconsMap = Record<SocialPlatform, string>;

export const LOCAL_SOCIAL_ENGINE_ICONS: SocialEngineIconsMap = {
  youtube: "/assets/aistudio/youtube_8517cb00.png",
  instagram: "/assets/aistudio/intagram_fc113a58.png",
  facebook: "/assets/aistudio/facebook_f5a26618.png",
  tiktok: "/assets/aistudio/tiktok_05dd53a0.png",
};

interface StoredIconsPayload {
  version: string;
  icons: SocialEngineIconsMap;
  updatedAt: string;
}

function isValidIconUrl(u: unknown): u is string {
  if (typeof u !== "string") return false;
  const t = u.trim();
  return t.startsWith("/") || t.startsWith("https://");
}

export function loadCachedSocialEngineIcons(): SocialEngineIconsMap {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return { ...LOCAL_SOCIAL_ENGINE_ICONS };
    const parsed = JSON.parse(raw) as Partial<StoredIconsPayload>;
    if (parsed?.version !== ICON_VERSION || !parsed?.icons) {
      return { ...LOCAL_SOCIAL_ENGINE_ICONS };
    }
    return {
      youtube: isValidIconUrl(parsed.icons.youtube)
        ? parsed.icons.youtube
        : LOCAL_SOCIAL_ENGINE_ICONS.youtube,
      instagram: isValidIconUrl(parsed.icons.instagram)
        ? parsed.icons.instagram
        : LOCAL_SOCIAL_ENGINE_ICONS.instagram,
      facebook: isValidIconUrl(parsed.icons.facebook)
        ? parsed.icons.facebook
        : LOCAL_SOCIAL_ENGINE_ICONS.facebook,
      tiktok: isValidIconUrl(parsed.icons.tiktok)
        ? parsed.icons.tiktok
        : LOCAL_SOCIAL_ENGINE_ICONS.tiktok,
    };
  } catch {
    return { ...LOCAL_SOCIAL_ENGINE_ICONS };
  }
}

function saveCachedSocialEngineIcons(icons: SocialEngineIconsMap): void {
  try {
    const payload: StoredIconsPayload = {
      version: ICON_VERSION,
      icons,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
  } catch {}
}

export async function fetchSocialEngineIconsFromCloud(): Promise<SocialEngineIconsMap | null> {
  // 1. Tenta manifesto público no bucket tenant-assets (leitura global para todos os usuários)
  try {
    const { data } = supabase.storage
      .from("tenant-assets")
      .getPublicUrl(`${MASTER_TENANT_ID}/social-engines/manifest.json`);
    if (data?.publicUrl) {
      const res = await fetch(`${data.publicUrl}?t=${Math.floor(Date.now() / 60000)}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as Partial<StoredIconsPayload> | null;
        if (json?.version === ICON_VERSION && json?.icons) {
          const resolved: SocialEngineIconsMap = {
            youtube: isValidIconUrl(json.icons.youtube)
              ? json.icons.youtube
              : LOCAL_SOCIAL_ENGINE_ICONS.youtube,
            instagram: isValidIconUrl(json.icons.instagram)
              ? json.icons.instagram
              : LOCAL_SOCIAL_ENGINE_ICONS.instagram,
            facebook: isValidIconUrl(json.icons.facebook)
              ? json.icons.facebook
              : LOCAL_SOCIAL_ENGINE_ICONS.facebook,
            tiktok: isValidIconUrl(json.icons.tiktok)
              ? json.icons.tiktok
              : LOCAL_SOCIAL_ENGINE_ICONS.tiktok,
          };
          saveCachedSocialEngineIcons(resolved);
          return resolved;
        }
      }
    }
  } catch {}

  // 2. Fallback: app_settings.bio_config.social_engine_icons do ADM Master
  try {
    const { data } = await supabase
      .from("app_settings")
      .select("bio_config")
      .eq("tenant_id", MASTER_TENANT_ID)
      .maybeSingle();
    const stored = (data as any)?.bio_config?.social_engine_icons as
      | Partial<StoredIconsPayload>
      | undefined;
    if (stored?.version === ICON_VERSION && stored?.icons) {
      const resolved: SocialEngineIconsMap = {
        youtube: isValidIconUrl(stored.icons.youtube)
          ? stored.icons.youtube
          : LOCAL_SOCIAL_ENGINE_ICONS.youtube,
        instagram: isValidIconUrl(stored.icons.instagram)
          ? stored.icons.instagram
          : LOCAL_SOCIAL_ENGINE_ICONS.instagram,
        facebook: isValidIconUrl(stored.icons.facebook)
          ? stored.icons.facebook
          : LOCAL_SOCIAL_ENGINE_ICONS.facebook,
        tiktok: isValidIconUrl(stored.icons.tiktok)
          ? stored.icons.tiktok
          : LOCAL_SOCIAL_ENGINE_ICONS.tiktok,
      };
      saveCachedSocialEngineIcons(resolved);
      return resolved;
    }
  } catch {}

  return null;
}

let syncInFlight = false;

/**
 * Sobe os 4 ícones oficiais PNG anexados para o Supabase Storage (tenant-assets)
 * e grava o manifesto + referência no banco (app_settings) quando o ADM acessa o app.
 */
export async function syncOfficialSocialIconsToDatabase(): Promise<SocialEngineIconsMap | null> {
  if (syncInFlight) return null;

  // Se já estiver sincronizado nesta versão com URLs HTTPS do Supabase, não re-sobe
  const cached = loadCachedSocialEngineIcons();
  const alreadyInCloud = (["youtube", "instagram", "facebook", "tiktok"] as SocialPlatform[]).every(
    (k) => cached[k].startsWith("https://") && cached[k].includes("/social-engines/")
  );
  if (alreadyInCloud) return cached;

  syncInFlight = true;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session?.user) return null;

    const uploadedUrls: Partial<SocialEngineIconsMap> = {};
    const stamp = Date.now();
    const platforms: SocialPlatform[] = ["youtube", "instagram", "facebook", "tiktok"];

    for (const plat of platforms) {
      const localPath = LOCAL_SOCIAL_ENGINE_ICONS[plat];
      const resp = await fetch(localPath);
      if (!resp.ok) continue;
      const blob = await resp.blob();
      const storagePath = `${MASTER_TENANT_ID}/social-engines/${plat}_${ICON_VERSION}.png`;

      const primary = await supabase.storage
        .from("tenant-assets")
        .upload(storagePath, blob, {
          upsert: true,
          contentType: "image/png",
          cacheControl: "31536000",
        });

      if (!primary.error) {
        const { data } = supabase.storage.from("tenant-assets").getPublicUrl(storagePath);
        if (data?.publicUrl) {
          uploadedUrls[plat] = `${data.publicUrl}?v=${stamp}`;
          continue;
        }
      }

      const fallbackPath = `official/social-engines/${plat}_${ICON_VERSION}.png`;
      const fallback = await supabase.storage
        .from("app-branding")
        .upload(fallbackPath, blob, {
          upsert: true,
          contentType: "image/png",
          cacheControl: "31536000",
        });
      if (!fallback.error) {
        const { data } = supabase.storage.from("app-branding").getPublicUrl(fallbackPath);
        if (data?.publicUrl) {
          uploadedUrls[plat] = `${data.publicUrl}?v=${stamp}`;
        }
      }
    }

    const allUploaded = platforms.every((p) => Boolean(uploadedUrls[p]));
    if (!allUploaded) return null;

    const finalMap = uploadedUrls as SocialEngineIconsMap;
    const payload: StoredIconsPayload = {
      version: ICON_VERSION,
      icons: finalMap,
      updatedAt: new Date().toISOString(),
    };

    // Salva manifesto JSON público no bucket tenant-assets
    try {
      const manifestBlob = new Blob([JSON.stringify(payload)], {
        type: "application/json",
      });
      await supabase.storage
        .from("tenant-assets")
        .upload(`${MASTER_TENANT_ID}/social-engines/manifest.json`, manifestBlob, {
          upsert: true,
          contentType: "application/json",
          cacheControl: "300",
        });
    } catch {}

    // Persiste no banco de dados (app_settings.bio_config.social_engine_icons)
    try {
      const { data: existing } = await supabase
        .from("app_settings")
        .select("id, bio_config")
        .eq("tenant_id", MASTER_TENANT_ID)
        .maybeSingle();

      if (existing?.id) {
        const nextBioConfig = {
          ...((existing as any).bio_config || {}),
          social_engine_icons: payload,
        };
        await supabase
          .from("app_settings")
          .update({ bio_config: nextBioConfig })
          .eq("id", existing.id);
      }
    } catch {}

    saveCachedSocialEngineIcons(finalMap);
    return finalMap;
  } catch {
    return null;
  } finally {
    syncInFlight = false;
  }
}
