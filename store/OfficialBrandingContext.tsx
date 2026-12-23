import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, PropsWithChildren } from "react";
import { supabase } from "../lib/supabase";
import {
  OfficialAppBranding,
  OFFICIAL_BRANDING_EVENT,
  DEFAULT_OFFICIAL_MOBILE_INTRO_VIDEO,
  DEFAULT_OFFICIAL_DESKTOP_INTRO_VIDEO,
  isCurrentIntroVideoCloudUrl,
  readOfficialBrandingCache,
  writeOfficialBrandingCache,
  fetchOfficialBranding,
  applyOfficialFaviconToDOM,
  resolveOfficialLogoForMode,
  syncDefaultIntroVideosToSupabase,
} from "../lib/officialBranding";

const MASTER_ADMIN_EMAILS = new Set(["gmedificacao@gmail.com", "admin@carddigital.com"]);

export interface ResolvedOfficialLogos {
  menuLogo: string | null;
  footerLogo: string | null;
  introLogo: string | null;
  loginTopLogo: string | null;
  introVideoMobile: string;
  introVideoDesktop: string;
}

interface OfficialBrandingContextValue {
  branding: OfficialAppBranding;
  colorMode: "dark" | "light";
  resolvedLogos: ResolvedOfficialLogos;
  loading: boolean;
  refreshBranding: () => Promise<void>;
  setBrandingState: (next: OfficialAppBranding) => void;
}

function detectCurrentColorMode(): "dark" | "light" {
  if (typeof document !== "undefined") {
    const root = document.documentElement;
    if (
      root.classList.contains("light") ||
      root.classList.contains("gm-light") ||
      root.getAttribute("data-theme") === "light"
    ) {
      return "light";
    }
  }
  if (typeof localStorage !== "undefined" && localStorage.getItem("theme") === "light") {
    return "light";
  }
  return "dark";
}

const OfficialBrandingContext = createContext<OfficialBrandingContextValue | undefined>(undefined);

export const OfficialBrandingProvider = ({ children }: PropsWithChildren) => {
  const [branding, setBranding] = useState<OfficialAppBranding>(() => {
    const cached = readOfficialBrandingCache();
    applyOfficialFaviconToDOM(cached.favicon_url);
    return cached;
  });
  const [colorMode, setColorMode] = useState<"dark" | "light">(() => detectCurrentColorMode());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const syncMode = () => {
      const next = detectCurrentColorMode();
      setColorMode((prev) => (prev === next ? prev : next));
    };

    const handleModeEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ mode?: "dark" | "light" }>).detail;
      if (detail?.mode === "light" || detail?.mode === "dark") {
        setColorMode(detail.mode);
      } else {
        syncMode();
      }
    };

    window.addEventListener("gm_color_mode_changed", handleModeEvent);
    window.addEventListener("storage", syncMode);

    const observer = new MutationObserver(syncMode);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    syncMode();

    return () => {
      window.removeEventListener("gm_color_mode_changed", handleModeEvent);
      window.removeEventListener("storage", syncMode);
      observer.disconnect();
    };
  }, []);

  const applyAndStore = useCallback((next: OfficialAppBranding) => {
    setBranding(next);
    writeOfficialBrandingCache(next);
    applyOfficialFaviconToDOM(next.favicon_url);
  }, []);

  const refreshBranding = useCallback(async () => {
    const latest = await fetchOfficialBranding();
    setBranding(latest);
    applyOfficialFaviconToDOM(latest.favicon_url);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;

    fetchOfficialBranding()
      .then((latest) => {
        if (!active) return;
        setBranding(latest);
        applyOfficialFaviconToDOM(latest.favicon_url);

        // Se o ADM Master estiver autenticado e os vídeos v2 (mobile/desktop) ainda não estiverem no Supabase,
        // envia automaticamente para o Storage e banco global (sem bloquear o carregamento).
        if (
          !isCurrentIntroVideoCloudUrl(latest.intro_video_mobile_url) ||
          !isCurrentIntroVideoCloudUrl(latest.intro_video_desktop_url)
        ) {
          void supabase.auth.getSession().then(({ data }) => {
            const email = String(data?.session?.user?.email || "").toLowerCase().trim();
            if (active && MASTER_ADMIN_EMAILS.has(email)) {
              void syncDefaultIntroVideosToSupabase(latest, email).then((synced) => {
                if (active && synced) {
                  setBranding(synced);
                }
              });
            }
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const handleLocalEvent = (e: Event) => {
      const detail = (e as CustomEvent<OfficialAppBranding>).detail;
      if (detail) {
        applyAndStore(detail);
      }
    };
    window.addEventListener(OFFICIAL_BRANDING_EVENT, handleLocalEvent);

    // Sincronização em tempo real para todos os usuários conectados
    const channel = supabase
      .channel("official-app-branding-live")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "official_app_branding",
          filter: "id=eq.global",
        },
        () => {
          void fetchOfficialBranding().then((latest) => {
            if (active) {
              setBranding(latest);
              applyOfficialFaviconToDOM(latest.favicon_url);
            }
          });
        }
      )
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener(OFFICIAL_BRANDING_EVENT, handleLocalEvent);
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  }, [applyAndStore]);

  const resolvedLogos = useMemo<ResolvedOfficialLogos>(
    () => ({
      menuLogo: resolveOfficialLogoForMode(branding.menu_logo_url, branding.menu_logo_light_url, colorMode),
      footerLogo: resolveOfficialLogoForMode(branding.footer_logo_url, branding.footer_logo_light_url, colorMode),
      introLogo: resolveOfficialLogoForMode(branding.intro_logo_url, branding.intro_logo_light_url, colorMode),
      loginTopLogo: resolveOfficialLogoForMode(branding.login_top_logo_url, branding.login_top_logo_light_url, colorMode),
      introVideoMobile: isCurrentIntroVideoCloudUrl(branding.intro_video_mobile_url)
        ? branding.intro_video_mobile_url!
        : DEFAULT_OFFICIAL_MOBILE_INTRO_VIDEO,
      introVideoDesktop: isCurrentIntroVideoCloudUrl(branding.intro_video_desktop_url)
        ? branding.intro_video_desktop_url!
        : DEFAULT_OFFICIAL_DESKTOP_INTRO_VIDEO,
    }),
    [
      branding.menu_logo_url,
      branding.menu_logo_light_url,
      branding.footer_logo_url,
      branding.footer_logo_light_url,
      branding.intro_logo_url,
      branding.intro_logo_light_url,
      branding.login_top_logo_url,
      branding.login_top_logo_light_url,
      branding.intro_video_mobile_url,
      branding.intro_video_desktop_url,
      colorMode,
    ]
  );

  const contextValue = useMemo<OfficialBrandingContextValue>(
    () => ({
      branding,
      colorMode,
      resolvedLogos,
      loading,
      refreshBranding,
      setBrandingState: applyAndStore,
    }),
    [branding, colorMode, resolvedLogos, loading, refreshBranding, applyAndStore]
  );

  return (
    <OfficialBrandingContext.Provider value={contextValue}>
      {children}
    </OfficialBrandingContext.Provider>
  );
};

export function useOfficialBranding(): OfficialBrandingContextValue {
  const ctx = useContext(OfficialBrandingContext);
  if (!ctx) {
    const fallback = readOfficialBrandingCache();
    const mode = detectCurrentColorMode();
    return {
      branding: fallback,
      colorMode: mode,
      resolvedLogos: {
        menuLogo: resolveOfficialLogoForMode(fallback.menu_logo_url, fallback.menu_logo_light_url, mode),
        footerLogo: resolveOfficialLogoForMode(fallback.footer_logo_url, fallback.footer_logo_light_url, mode),
        introLogo: resolveOfficialLogoForMode(fallback.intro_logo_url, fallback.intro_logo_light_url, mode),
        loginTopLogo: resolveOfficialLogoForMode(fallback.login_top_logo_url, fallback.login_top_logo_light_url, mode),
        introVideoMobile: isCurrentIntroVideoCloudUrl(fallback.intro_video_mobile_url)
          ? fallback.intro_video_mobile_url!
          : DEFAULT_OFFICIAL_MOBILE_INTRO_VIDEO,
        introVideoDesktop: isCurrentIntroVideoCloudUrl(fallback.intro_video_desktop_url)
          ? fallback.intro_video_desktop_url!
          : DEFAULT_OFFICIAL_DESKTOP_INTRO_VIDEO,
      },
      loading: false,
      refreshBranding: async () => {},
      setBrandingState: () => {},
    };
  }
  return ctx;
}
