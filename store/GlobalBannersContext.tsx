import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  PropsWithChildren,
} from "react";
import { supabase } from "../lib/supabase";
import {
  BannerGroup,
  BannerSlotConfig,
  BannerSlotId,
  GLOBAL_BANNERS_EVENT,
  GlobalBannersPayload,
  EMPTY_GLOBAL_BANNERS,
  fetchGlobalBanners,
  readGlobalBannersCache,
  saveGlobalBanners,
  writeGlobalBannersCache,
} from "../lib/globalBanners";
import { useAuth } from "./AuthContext";

interface EditPromptState {
  slotId: BannerSlotId;
  group: BannerGroup;
}

interface EditorModalState {
  open: boolean;
  activeTab: BannerGroup;
  focusSlotId: BannerSlotId | null;
}

interface GlobalBannersContextValue {
  banners: GlobalBannersPayload;
  isMobileViewport: boolean;
  loading: boolean;
  canEditBanners: boolean;
  editPrompt: EditPromptState | null;
  editorState: EditorModalState;
  requestEditPrompt: (slotId: BannerSlotId, group: BannerGroup) => void;
  closeEditPrompt: () => void;
  openBannerEditor: (group: BannerGroup, focusSlotId?: BannerSlotId | null) => void;
  closeBannerEditor: () => void;
  saveSlots: (
    nextSlots: Partial<Record<BannerSlotId, BannerSlotConfig>>
  ) => Promise<GlobalBannersPayload>;
  refreshGlobalBanners: () => Promise<void>;
}

const GlobalBannersContext = createContext<GlobalBannersContextValue | undefined>(
  undefined
);

function detectIsMobileViewport(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth < 640;
}

export const GlobalBannersProvider = ({ children }: PropsWithChildren) => {
  const { isAdmin, user } = useAuth();
  const [banners, setBanners] = useState<GlobalBannersPayload>(() =>
    readGlobalBannersCache()
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    detectIsMobileViewport()
  );
  const [loading, setLoading] = useState(true);
  const [editPrompt, setEditPrompt] = useState<EditPromptState | null>(null);
  const [editorState, setEditorState] = useState<EditorModalState>({
    open: false,
    activeTab: "top",
    focusSlotId: null,
  });

  const canEditBanners = Boolean(isAdmin);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const handleResize = () => {
      const next = detectIsMobileViewport();
      setIsMobileViewport((prev) => (prev === next ? prev : next));
    };
    window.addEventListener("resize", handleResize, { passive: true });
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const refreshGlobalBanners = useCallback(async () => {
    const latest = await fetchGlobalBanners();
    setBanners(latest);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;

    fetchGlobalBanners()
      .then((latest) => {
        if (!active) return;
        setBanners(latest);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const handleLocalUpdate = (e: Event) => {
      const detail = (e as CustomEvent<GlobalBannersPayload>).detail;
      if (detail) {
        setBanners(detail);
        writeGlobalBannersCache(detail);
      }
    };

    const handleAppRefresh = () => {
      void fetchGlobalBanners().then((latest) => {
        if (active) setBanners(latest);
      });
    };

    window.addEventListener(GLOBAL_BANNERS_EVENT, handleLocalUpdate);
    window.addEventListener("gm_app_refresh", handleAppRefresh);

    // Sincronização em tempo real para todos os usuários conectados
    const channel = supabase
      .channel("global-app-banners-live")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "official_app_branding",
          filter: "id=eq.global",
        },
        () => {
          void fetchGlobalBanners().then((latest) => {
            if (active) setBanners(latest);
          });
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "app_global_banners",
          filter: "id=eq.global",
        },
        () => {
          void fetchGlobalBanners().then((latest) => {
            if (active) setBanners(latest);
          });
        }
      )
      .subscribe();

    return () => {
      active = false;
      window.removeEventListener(GLOBAL_BANNERS_EVENT, handleLocalUpdate);
      window.removeEventListener("gm_app_refresh", handleAppRefresh);
      try {
        supabase.removeChannel(channel);
      } catch {}
    };
  }, []);

  const requestEditPrompt = useCallback(
    (slotId: BannerSlotId, group: BannerGroup) => {
      if (!canEditBanners) return;
      setEditPrompt({ slotId, group });
    },
    [canEditBanners]
  );

  const closeEditPrompt = useCallback(() => {
    setEditPrompt(null);
  }, []);

  const openBannerEditor = useCallback(
    (group: BannerGroup, focusSlotId: BannerSlotId | null = null) => {
      if (!canEditBanners) return;
      setEditPrompt(null);
      setEditorState({
        open: true,
        activeTab: group,
        focusSlotId,
      });
    },
    [canEditBanners]
  );

  const closeBannerEditor = useCallback(() => {
    setEditorState((prev) => ({ ...prev, open: false }));
  }, []);

  const saveSlots = useCallback(
    async (nextSlots: Partial<Record<BannerSlotId, BannerSlotConfig>>) => {
      if (!canEditBanners) {
        throw new Error("Apenas a conta ADM pode atualizar os banners globais.");
      }
      const saved = await saveGlobalBanners(
        nextSlots,
        user?.email || "gmedificacao@gmail.com"
      );
      setBanners(saved);
      return saved;
    },
    [canEditBanners, user?.email]
  );

  const value = useMemo<GlobalBannersContextValue>(
    () => ({
      banners,
      isMobileViewport,
      loading,
      canEditBanners,
      editPrompt,
      editorState,
      requestEditPrompt,
      closeEditPrompt,
      openBannerEditor,
      closeBannerEditor,
      saveSlots,
      refreshGlobalBanners,
    }),
    [
      banners,
      isMobileViewport,
      loading,
      canEditBanners,
      editPrompt,
      editorState,
      requestEditPrompt,
      closeEditPrompt,
      openBannerEditor,
      closeBannerEditor,
      saveSlots,
      refreshGlobalBanners,
    ]
  );

  return (
    <GlobalBannersContext.Provider value={value}>
      {children}
    </GlobalBannersContext.Provider>
  );
};

export function useGlobalBanners(): GlobalBannersContextValue {
  const ctx = useContext(GlobalBannersContext);
  if (!ctx) {
    return {
      banners: EMPTY_GLOBAL_BANNERS,
      isMobileViewport: detectIsMobileViewport(),
      loading: false,
      canEditBanners: false,
      editPrompt: null,
      editorState: { open: false, activeTab: "top", focusSlotId: null },
      requestEditPrompt: () => {},
      closeEditPrompt: () => {},
      openBannerEditor: () => {},
      closeBannerEditor: () => {},
      saveSlots: async () => EMPTY_GLOBAL_BANNERS,
      refreshGlobalBanners: async () => {},
    };
  }
  return ctx;
}
