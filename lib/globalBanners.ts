import { supabase } from "./supabase";
import { sanitizeBrandingUrl } from "./officialBranding";

export type TopBannerSlotId =
  | "hero_dashboard"
  | "hero_budgets"
  | "hero_clients"
  | "hero_financial"
  | "hero_expenses"
  | "hero_market"
  | "hero_notes"
  | "hero_bio"
  | "hero_plans"
  | "hero_configuracoes"
  | "hero_admin";

export type CarouselBannerSlotId =
  | "carousel_faturado"
  | "carousel_orcamentos"
  | "carousel_ticket"
  | "carousel_clientes";

export type PlanBannerSlotId =
  | "plan_basico"
  | "plan_intermediario"
  | "plan_avancado"
  | "plan_full_basico"
  | "plan_full_intermediario"
  | "plan_full_avancado";

export type LoginBannerSlotId = "login_hero";

export type DownloaderBannerSlotId = "motor_download";

export type CheckoutBannerSlotId = "checkout_mercadopago";

export type BannerSlotId =
  | TopBannerSlotId
  | CarouselBannerSlotId
  | PlanBannerSlotId
  | LoginBannerSlotId
  | DownloaderBannerSlotId
  | CheckoutBannerSlotId;

export type BannerGroup = "top" | "carousel" | "plans" | "login" | "downloader" | "checkout";

export type FramingPreset = "center" | "top" | "bottom" | "left" | "right" | "free";

export interface BannerImageVariant {
  url: string | null;
  posX: number; // 0..100
  posY: number; // 0..100
  zoom: number; // 1..2.5
  preset: FramingPreset;
}

export type BannerIconFit = "contain" | "cover";

export interface BannerIconConfig {
  url: string | null;
  fit: BannerIconFit;
}

export interface BannerGalleryIcon {
  id: string;
  url: string;
  name?: string;
  createdAt?: string;
}

export interface BannerSlotConfig {
  desktop: BannerImageVariant;
  mobile: BannerImageVariant;
  icon?: BannerIconConfig;
}

export interface GlobalBannersPayload {
  version: number;
  slots: Partial<Record<BannerSlotId, BannerSlotConfig>>;
  iconGallery?: BannerGalleryIcon[];
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface BannerSlotMeta {
  id: BannerSlotId;
  group: BannerGroup;
  title: string;
  subtitle: string;
  route?: string;
  sampleValue?: string;
  sampleSub?: string;
  desktopRecommended: string;
  mobileRecommended: string;
  aspectLabel: string;
}

export const TOP_BANNER_SLOTS: BannerSlotMeta[] = [
  {
    id: "hero_dashboard",
    group: "top",
    title: "Banner do Início",
    subtitle: "Topo da página inicial (boas-vindas e perfil)",
    route: "/",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_budgets",
    group: "top",
    title: "Banner de Orçamentos",
    subtitle: "Topo da tela de Gestão Comercial",
    route: "/budgets",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_clients",
    group: "top",
    title: "Banner de Clientes",
    subtitle: "Topo da tela de Clientes e CRM",
    route: "/clients",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_financial",
    group: "top",
    title: "Banner do Financeiro",
    subtitle: "Topo dos Relatórios Financeiros",
    route: "/financial",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_expenses",
    group: "top",
    title: "Banner de Despesas",
    subtitle: "Topo do módulo de Despesas",
    route: "/expenses",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_market",
    group: "top",
    title: "Banner de Mercado",
    subtitle: "Topo do módulo de Mercado",
    route: "/market",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_notes",
    group: "top",
    title: "Banner de Notas",
    subtitle: "Topo do módulo de Anotações",
    route: "/notes",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_bio",
    group: "top",
    title: "Banner Minha Bio",
    subtitle: "Topo do editor de Página Bio",
    route: "/minha-bio",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_plans",
    group: "top",
    title: "Banner de Planos",
    subtitle: "Topo da tela de Planos e Assinaturas",
    route: "/planos",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_configuracoes",
    group: "top",
    title: "Banner de Configurações",
    subtitle: "Topo da Central de Ajustes",
    route: "/configuracoes",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
  {
    id: "hero_admin",
    group: "top",
    title: "Banner Painel ADM",
    subtitle: "Topo da Gestão de Usuários e Assinaturas",
    route: "/admin/usuarios",
    desktopRecommended: "1600 × 440 px",
    mobileRecommended: "900 × 520 px",
    aspectLabel: "Panorâmico",
  },
];

export const CAROUSEL_BANNER_SLOTS: BannerSlotMeta[] = [
  {
    id: "carousel_faturado",
    group: "carousel",
    title: "Faturado no mês",
    subtitle: "Saldo aprovado e concluído",
    sampleValue: "R$ 33.039,90",
    sampleSub: "Saldo aprovado e concluído",
    desktopRecommended: "800 × 600 px (4:3)",
    mobileRecommended: "800 × 480 px (5:3)",
    aspectLabel: "4:3",
  },
  {
    id: "carousel_orcamentos",
    group: "carousel",
    title: "Orçamentos abertos",
    subtitle: "Propostas em análise / aguardando",
    sampleValue: "12",
    sampleSub: "Em análise / aguardando",
    desktopRecommended: "800 × 600 px (4:3)",
    mobileRecommended: "800 × 480 px (5:3)",
    aspectLabel: "4:3",
  },
  {
    id: "carousel_ticket",
    group: "carousel",
    title: "Ticket médio",
    subtitle: "Média por cliente atendido",
    sampleValue: "R$ 1.240,00",
    sampleSub: "Média por cliente atendido",
    desktopRecommended: "800 × 600 px (4:3)",
    mobileRecommended: "800 × 480 px (5:3)",
    aspectLabel: "4:3",
  },
  {
    id: "carousel_clientes",
    group: "carousel",
    title: "Clientes ativos",
    subtitle: "Base cadastrada no CRM",
    sampleValue: "48",
    sampleSub: "Base cadastrada no CRM",
    desktopRecommended: "800 × 600 px (4:3)",
    mobileRecommended: "800 × 480 px (5:3)",
    aspectLabel: "4:3",
  },
];

export const PLAN_MINI_BANNER_SLOTS: BannerSlotMeta[] = [
  {
    id: "plan_basico",
    group: "plans",
    title: "Plano Essencial · Miniatura",
    subtitle: "Card miniatura animado na página inicial",
    route: "/",
    sampleValue: "R$ 39,97",
    sampleSub: "Até 15 orçamentos/mês, clientes, despesas e financeiro.",
    desktopRecommended: "900 × 600 px (3:2)",
    mobileRecommended: "800 × 520 px (3:2)",
    aspectLabel: "3:2",
  },
  {
    id: "plan_intermediario",
    group: "plans",
    title: "Plano Criador · Miniatura",
    subtitle: "Card miniatura animado (Mais Escolhido) na página inicial",
    route: "/",
    sampleValue: "R$ 59,97",
    sampleSub: "Até 100 orçamentos/mês, Minha Bio, notas e relatórios DRE.",
    desktopRecommended: "900 × 600 px (3:2)",
    mobileRecommended: "800 × 520 px (3:2)",
    aspectLabel: "3:2",
  },
  {
    id: "plan_avancado",
    group: "plans",
    title: "Plano Profissional · Miniatura",
    subtitle: "Card miniatura animado (VIP) na página inicial",
    route: "/",
    sampleValue: "R$ 89,97",
    sampleSub: "Tudo ilimitado + alarmes multi-dispositivos e suporte VIP.",
    desktopRecommended: "900 × 600 px (3:2)",
    mobileRecommended: "800 × 520 px (3:2)",
    aspectLabel: "3:2",
  },
];

export const PLAN_FULL_BANNER_SLOTS: BannerSlotMeta[] = [
  {
    id: "plan_full_basico",
    group: "plans",
    title: "Plano Essencial · Tamanho Real",
    subtitle: "Card completo vertical na página Planos",
    route: "/planos",
    sampleValue: "R$ 39,97",
    sampleSub: "O essencial de forma reduzida para orçamentos, clientes, despesas e financeiro.",
    desktopRecommended: "760 × 1200 px (Vertical)",
    mobileRecommended: "720 × 1080 px (Vertical)",
    aspectLabel: "Vertical 2:3",
  },
  {
    id: "plan_full_intermediario",
    group: "plans",
    title: "Plano Criador · Tamanho Real",
    subtitle: "Card completo vertical (Mais Escolhido) na página Planos",
    route: "/planos",
    sampleValue: "R$ 59,97",
    sampleSub: "Mais espaço para criar com todos os módulos ativos em capacidade intermediária.",
    desktopRecommended: "760 × 1200 px (Vertical)",
    mobileRecommended: "720 × 1080 px (Vertical)",
    aspectLabel: "Vertical 2:3",
  },
  {
    id: "plan_full_avancado",
    group: "plans",
    title: "Plano Profissional · Tamanho Real",
    subtitle: "Card completo vertical (VIP) na página Planos",
    route: "/planos",
    sampleValue: "R$ 89,97",
    sampleSub: "100% dos recursos, módulos, alarmes em tempo real multi-dispositivos e cotas ilimitadas.",
    desktopRecommended: "760 × 1200 px (Vertical)",
    mobileRecommended: "720 × 1080 px (Vertical)",
    aspectLabel: "Vertical 2:3",
  },
];

export const LOGIN_BANNER_SLOTS: BannerSlotMeta[] = [
  {
    id: "login_hero",
    group: "login",
    title: "Vitrine da Tela de Login",
    subtitle: "Área do logo animado na tela de entrada (Banner, GIF animado ou Vídeo em loop)",
    route: "/login",
    desktopRecommended: "1440 × 1080 px (4:3 Amplo)",
    mobileRecommended: "1080 × 540 px (2:1 Topo Mobile)",
    aspectLabel: "Desktop 4:3 · Mobile 2:1",
  },
];

export const DOWNLOADER_BANNER_SLOTS: BannerSlotMeta[] = [
  {
    id: "motor_download",
    group: "downloader",
    title: "Banner do Motor de Download",
    subtitle: "Barra destaque do Motor de Download na página inicial (Vídeo · Áudio · Imagem)",
    route: "/",
    desktopRecommended: "1600 × 240 px",
    mobileRecommended: "900 × 260 px",
    aspectLabel: "Desktop 1600 × 240 px · Mobile 900 × 260 px",
  },
];

export const CHECKOUT_BANNER_SLOTS: BannerSlotMeta[] = [
  {
    id: "checkout_mercadopago",
    group: "checkout",
    title: "Banner do Checkout Mercado Pago",
    subtitle: "Banner superior da tela de pagamento e assinatura (visível para todos os usuários)",
    route: "/planos",
    sampleValue: "R$ 59,97",
    sampleSub: "30 dias (mensal) · compra avulsa · Mercado Pago",
    desktopRecommended: "1600 × 480 px (Panorâmico)",
    mobileRecommended: "960 × 420 px (Mobile)",
    aspectLabel: "Desktop 1600 × 480 px · Mobile 960 × 420 px",
  },
];

export const PLAN_BANNER_SLOTS: BannerSlotMeta[] = [
  ...PLAN_MINI_BANNER_SLOTS,
  ...PLAN_FULL_BANNER_SLOTS,
];

export const ALL_BANNER_SLOTS: BannerSlotMeta[] = [
  ...TOP_BANNER_SLOTS,
  ...CAROUSEL_BANNER_SLOTS,
  ...PLAN_BANNER_SLOTS,
  ...LOGIN_BANNER_SLOTS,
  ...DOWNLOADER_BANNER_SLOTS,
  ...CHECKOUT_BANNER_SLOTS,
];

export function isBannerVideoUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const clean = url.trim().toLowerCase().split("?")[0].split("#")[0];
  return (
    clean.endsWith(".mp4") ||
    clean.endsWith(".webm") ||
    clean.endsWith(".mov") ||
    clean.endsWith(".m4v") ||
    clean.endsWith(".ogg") ||
    url.trim().toLowerCase().startsWith("data:video/")
  );
}

export function isBannerGifUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const clean = url.trim().toLowerCase().split("?")[0].split("#")[0];
  return clean.endsWith(".gif") || url.trim().toLowerCase().startsWith("data:image/gif");
}

export function getBannerSlotMeta(slotId: BannerSlotId): BannerSlotMeta {
  return (
    ALL_BANNER_SLOTS.find((s) => s.id === slotId) || TOP_BANNER_SLOTS[0]
  );
}

export function resolveTopBannerSlotFromPath(pathname: string): TopBannerSlotId {
  const path = (pathname || "/").toLowerCase();
  if (path.startsWith("/budgets")) return "hero_budgets";
  if (path.startsWith("/clients")) return "hero_clients";
  if (path.startsWith("/financial")) return "hero_financial";
  if (path.startsWith("/expenses")) return "hero_expenses";
  if (path.startsWith("/market")) return "hero_market";
  if (path.startsWith("/notes")) return "hero_notes";
  if (path.startsWith("/minha-bio")) return "hero_bio";
  if (path.startsWith("/planos")) return "hero_plans";
  if (path.startsWith("/configuracoes")) return "hero_configuracoes";
  if (path.startsWith("/admin")) return "hero_admin";
  return "hero_dashboard";
}

export const GLOBAL_BANNERS_STORAGE_KEY = "gm.global_banners.v1";
export const GLOBAL_BANNERS_EVENT = "gm:global-banners-updated";

const MASTER_TENANT_ID = "6f4ee596-eb5e-415f-9189-d571ad85ed95";
const MANIFEST_STORAGE_PATH = `${MASTER_TENANT_ID}/global-banners/manifest.json`;

export const DEFAULT_VARIANT: BannerImageVariant = {
  url: null,
  posX: 50,
  posY: 50,
  zoom: 1,
  preset: "center",
};

export const DEFAULT_ICON_CONFIG: BannerIconConfig = {
  url: null,
  fit: "contain",
};

export function createEmptySlotConfig(): BannerSlotConfig {
  return {
    desktop: { ...DEFAULT_VARIANT },
    mobile: { ...DEFAULT_VARIANT },
    icon: { ...DEFAULT_ICON_CONFIG },
  };
}

export const EMPTY_GLOBAL_BANNERS: GlobalBannersPayload = {
  version: 1,
  slots: {},
  iconGallery: [],
  updated_by: null,
  updated_at: null,
};

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function normalizeVariant(raw: Partial<BannerImageVariant> | null | undefined): BannerImageVariant {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_VARIANT };
  const url = sanitizeBrandingUrl(raw.url);
  const presetValues: FramingPreset[] = ["center", "top", "bottom", "left", "right", "free"];
  const preset = presetValues.includes(raw.preset as FramingPreset)
    ? (raw.preset as FramingPreset)
    : "center";
  return {
    url,
    posX: Math.round(clamp(typeof raw.posX === "number" ? raw.posX : 50, 0, 100) * 10) / 10,
    posY: Math.round(clamp(typeof raw.posY === "number" ? raw.posY : 50, 0, 100) * 10) / 10,
    zoom: Math.round(clamp(typeof raw.zoom === "number" ? raw.zoom : 1, 1, 2.5) * 100) / 100,
    preset,
  };
}

export function normalizeIconConfig(
  raw: Partial<BannerIconConfig> | null | undefined
): BannerIconConfig {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_ICON_CONFIG };
  const url = sanitizeBrandingUrl(raw.url);
  const fit: BannerIconFit = raw.fit === "cover" ? "cover" : "contain";
  return { url, fit };
}

export function normalizeIconGallery(
  raw: unknown
): BannerGalleryIcon[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: BannerGalleryIcon[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const url = sanitizeBrandingUrl((item as any).url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push({
      id:
        typeof (item as any).id === "string" && (item as any).id.trim()
          ? (item as any).id.trim()
          : `icon_${i}_${url.slice(-12)}`,
      url,
      name:
        typeof (item as any).name === "string"
          ? (item as any).name.trim().slice(0, 60)
          : undefined,
      createdAt:
        typeof (item as any).createdAt === "string"
          ? (item as any).createdAt
          : undefined,
    });
  }
  return out;
}

export function normalizeSlotConfig(raw: Partial<BannerSlotConfig> | null | undefined): BannerSlotConfig {
  if (!raw || typeof raw !== "object") return createEmptySlotConfig();
  return {
    desktop: normalizeVariant(raw.desktop),
    mobile: normalizeVariant(raw.mobile),
    icon: normalizeIconConfig(raw.icon),
  };
}

export function normalizeGlobalBanners(
  raw: Partial<GlobalBannersPayload> | null | undefined
): GlobalBannersPayload {
  const slots: Partial<Record<BannerSlotId, BannerSlotConfig>> = {};
  if (raw?.slots && typeof raw.slots === "object") {
    for (const meta of ALL_BANNER_SLOTS) {
      const entry = (raw.slots as any)[meta.id];
      if (entry && (entry.desktop?.url || entry.mobile?.url || entry.icon?.url)) {
        slots[meta.id] = normalizeSlotConfig(entry);
      }
    }
  }
  const iconGallery = normalizeIconGallery(raw?.iconGallery);
  return {
    version: 1,
    slots,
    iconGallery,
    updated_by: raw?.updated_by || null,
    updated_at: raw?.updated_at || null,
  };
}

export function resolveBannerVariantForViewport(
  config: BannerSlotConfig | undefined | null,
  isMobile: boolean
): BannerImageVariant | null {
  if (!config) return null;
  if (isMobile) {
    if (config.mobile?.url) return config.mobile;
    if (config.desktop?.url) return config.desktop;
    return null;
  }
  if (config.desktop?.url) return config.desktop;
  if (config.mobile?.url) return config.mobile;
  return null;
}

let memoryBannersCache: GlobalBannersPayload | null = null;
const preloadedBannerImages = new Map<string, HTMLImageElement>();

export function preloadBannerUrl(url?: string | null, priority: "high" | "low" = "low"): void {
  if (typeof window === "undefined" || !url || typeof url !== "string") return;
  const clean = url.trim();
  if (!clean || isBannerVideoUrl(clean)) return;
  if (preloadedBannerImages.has(clean)) return;
  try {
    const img = new Image();
    img.decoding = "async";
    if ("fetchPriority" in img) {
      (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = priority;
    }
    img.referrerPolicy = "no-referrer";
    img.src = clean;
    preloadedBannerImages.set(clean, img);
  } catch {}
}

export function preloadGlobalBannerImages(payload?: GlobalBannersPayload | null): void {
  if (!payload || typeof window === "undefined") return;

  const isMobile = window.innerWidth < 640;
  const pickUrl = (cfg?: BannerSlotConfig | null): string | null => {
    if (!cfg) return null;
    return isMobile
      ? (cfg.mobile?.url || cfg.desktop?.url || null)
      : (cfg.desktop?.url || cfg.mobile?.url || null);
  };

  // 1) Prioridade imediata: apenas o banner da tela atual (e carrossel se estiver no Dashboard)
  const pathname = window.location?.pathname || "/";
  const activeHeroSlot = resolveTopBannerSlotFromPath(pathname);
  const immediateSlots = new Set<BannerSlotId>([activeHeroSlot]);
  if (pathname === "/" || pathname === "") {
    immediateSlots.add("carousel_faturado");
    immediateSlots.add("carousel_orcamentos");
    immediateSlots.add("carousel_ticket");
    immediateSlots.add("carousel_clientes");
  }

  const deferredUrls: string[] = [];

  if (payload.slots) {
    for (const [slotKey, cfg] of Object.entries(payload.slots) as [BannerSlotId, BannerSlotConfig | undefined][]) {
      if (!cfg) continue;
      const variantUrl = pickUrl(cfg);
      if (immediateSlots.has(slotKey)) {
        if (variantUrl) preloadBannerUrl(variantUrl, "high");
        if (cfg.icon?.url) preloadBannerUrl(cfg.icon.url, "high");
      } else {
        if (variantUrl) deferredUrls.push(variantUrl);
        if (cfg.icon?.url) deferredUrls.push(cfg.icon.url);
      }
    }
  }

  // 2) Respeita economia de dados / redes lentas antes de pré-carregar slots secundários
  const navConn = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  if (
    deferredUrls.length === 0 ||
    navConn?.saveData ||
    navConn?.effectiveType === "2g" ||
    navConn?.effectiveType === "slow-2g"
  ) {
    return;
  }

  const preloadDeferred = () => {
    for (const u of deferredUrls.slice(0, 10)) {
      preloadBannerUrl(u, "low");
    }
  };

  const idleCb = (
    window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    }
  ).requestIdleCallback;
  if (typeof idleCb === "function") {
    idleCb(preloadDeferred, { timeout: 2500 });
  } else {
    window.setTimeout(preloadDeferred, 900);
  }
}

export function readGlobalBannersCache(): GlobalBannersPayload {
  if (
    memoryBannersCache &&
    (Object.keys(memoryBannersCache.slots || {}).length > 0 ||
      (memoryBannersCache.iconGallery?.length || 0) > 0)
  ) {
    return memoryBannersCache;
  }
  try {
    if (typeof localStorage === "undefined") return memoryBannersCache || EMPTY_GLOBAL_BANNERS;
    const raw = localStorage.getItem(GLOBAL_BANNERS_STORAGE_KEY);
    if (!raw) return memoryBannersCache || EMPTY_GLOBAL_BANNERS;
    const normalized = normalizeGlobalBanners(JSON.parse(raw));
    memoryBannersCache = normalized;
    return normalized;
  } catch {
    return memoryBannersCache || EMPTY_GLOBAL_BANNERS;
  }
}

export function writeGlobalBannersCache(payload: GlobalBannersPayload): void {
  const normalized = normalizeGlobalBanners(payload);
  memoryBannersCache = normalized;
  preloadGlobalBannerImages(normalized);
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      GLOBAL_BANNERS_STORAGE_KEY,
      JSON.stringify(normalized)
    );
  } catch {}
}

function getTimeMs(iso?: string | null): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function countConfiguredSlots(payload?: GlobalBannersPayload | null): number {
  if (!payload) return 0;
  const slotsCount = payload.slots ? Object.keys(payload.slots).length : 0;
  const galleryCount = Array.isArray(payload.iconGallery) ? payload.iconGallery.length : 0;
  return slotsCount + galleryCount;
}

async function fetchFromDedicatedTable(): Promise<GlobalBannersPayload | null> {
  try {
    const { data, error } = await supabase
      .from("app_global_banners")
      .select("id, payload, updated_by, updated_at")
      .eq("id", "global")
      .maybeSingle();

    if (error || !data?.payload) return null;
    return normalizeGlobalBanners({
      ...(data.payload as any),
      updated_by: data.updated_by || (data.payload as any)?.updated_by || null,
      updated_at: data.updated_at || (data.payload as any)?.updated_at || null,
    });
  } catch {
    return null;
  }
}

async function fetchFromMasterAppSettings(): Promise<GlobalBannersPayload | null> {
  try {
    const { data, error } = await supabase
      .from("app_settings")
      .select("bio_config")
      .eq("tenant_id", MASTER_TENANT_ID)
      .maybeSingle();

    if (error || !data?.bio_config?.global_app_banners) return null;
    return normalizeGlobalBanners(data.bio_config.global_app_banners);
  } catch {
    return null;
  }
}

async function fetchFromPublicManifest(): Promise<GlobalBannersPayload | null> {
  try {
    const { data } = supabase.storage
      .from("tenant-assets")
      .getPublicUrl(MANIFEST_STORAGE_PATH);
    if (!data?.publicUrl) return null;
    const res = await fetch(`${data.publicUrl}?t=${Math.floor(Date.now() / 30000)}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const json = await res.json();
    return normalizeGlobalBanners(json);
  } catch {
    return null;
  }
}

let inFlightGlobalBannersPromise: Promise<GlobalBannersPayload> | null = null;

export async function fetchGlobalBanners(): Promise<GlobalBannersPayload> {
  if (inFlightGlobalBannersPromise) {
    return inFlightGlobalBannersPromise;
  }

  inFlightGlobalBannersPromise = (async () => {
    const cached = readGlobalBannersCache();
    try {
      // Fast-path ULTRACARDDIGITAL: 1 consulta indexada na tabela dedicada primeiro
      const fromTable = await fetchFromDedicatedTable();
      if (fromTable && countConfiguredSlots(fromTable) > 0) {
        const resolved =
          countConfiguredSlots(cached) > 0 &&
          getTimeMs(cached.updated_at) > getTimeMs(fromTable.updated_at)
            ? cached
            : fromTable;
        writeGlobalBannersCache(resolved);
        return resolved;
      }

      // Fallback paralelo somente se a tabela dedicada estiver indisponível ou vazia
      const [fromSettings, fromManifest] = await Promise.all([
        fetchFromMasterAppSettings(),
        fetchFromPublicManifest(),
      ]);

      const candidates = [fromTable, fromSettings, fromManifest].filter(
        Boolean
      ) as GlobalBannersPayload[];

      if (candidates.length === 0) {
        preloadGlobalBannerImages(cached);
        return cached;
      }

      candidates.sort((a, b) => {
        const diff = getTimeMs(b.updated_at) - getTimeMs(a.updated_at);
        if (diff !== 0) return diff;
        return countConfiguredSlots(b) - countConfiguredSlots(a);
      });

      const primary = candidates[0];
      const nonEmptyCandidate = candidates.find((c) => countConfiguredSlots(c) > 0) || null;

      let resolved = primary;
      if (countConfiguredSlots(primary) === 0) {
        if (nonEmptyCandidate) {
          resolved = nonEmptyCandidate;
        } else if (
          countConfiguredSlots(cached) > 0 &&
          getTimeMs(primary.updated_at) <= getTimeMs(cached.updated_at)
        ) {
          resolved = cached;
        }
      } else if (
        countConfiguredSlots(cached) > 0 &&
        getTimeMs(cached.updated_at) > getTimeMs(primary.updated_at)
      ) {
        resolved = cached;
      }

      writeGlobalBannersCache(resolved);
      return resolved;
    } catch {
      preloadGlobalBannerImages(cached);
      return cached;
    } finally {
      inFlightGlobalBannersPromise = null;
    }
  })();

  return inFlightGlobalBannersPromise;
}

export async function saveGlobalBanners(
  nextSlots: Partial<Record<BannerSlotId, BannerSlotConfig>>,
  updatedByEmail: string,
  nextIconGallery?: BannerGalleryIcon[]
): Promise<GlobalBannersPayload> {
  const nowIso = new Date().toISOString();
  const cachedGallery = readGlobalBannersCache().iconGallery || [];
  const payload = normalizeGlobalBanners({
    version: 1,
    slots: nextSlots,
    iconGallery: nextIconGallery !== undefined ? nextIconGallery : cachedGallery,
    updated_by: updatedByEmail,
    updated_at: nowIso,
  });

  let savedAnywhere = false;
  let lastError: any = null;

  // 1. Tabela dedicada app_global_banners (se existir no projeto Supabase)
  try {
    const { error } = await supabase
      .from("app_global_banners")
      .upsert(
        {
          id: "global",
          payload,
          updated_by: updatedByEmail,
          updated_at: nowIso,
        },
        { onConflict: "id" }
      );
    if (!error) savedAnywhere = true;
    else lastError = error;
  } catch (err) {
    lastError = err;
  }

  // 2. Persistência no app_settings global do ADM Master (bio_config.global_app_banners)
  try {
    const { data: existing } = await supabase
      .from("app_settings")
      .select("bio_config")
      .eq("tenant_id", MASTER_TENANT_ID)
      .maybeSingle();

    const currentBioConfig =
      existing?.bio_config && typeof existing.bio_config === "object"
        ? existing.bio_config
        : {};

    const { error } = await supabase
      .from("app_settings")
      .upsert(
        {
          tenant_id: MASTER_TENANT_ID,
          bio_config: {
            ...currentBioConfig,
            global_app_banners: payload,
          },
          updated_at: nowIso,
        },
        { onConflict: "tenant_id" }
      );

    if (!error) savedAnywhere = true;
    else lastError = error;
  } catch (err) {
    lastError = err;
  }

  // 3. Espelho público em JSON no bucket tenant-assets (garante leitura para 100% dos usuários de qualquer tenant)
  try {
    const jsonBlob = new Blob([JSON.stringify(payload)], {
      type: "application/json",
    });
    const { error } = await supabase.storage
      .from("tenant-assets")
      .upload(MANIFEST_STORAGE_PATH, jsonBlob, {
        upsert: true,
        contentType: "application/json",
        cacheControl: "15",
      });
    if (!error) savedAnywhere = true;
    else lastError = error;
  } catch (err) {
    lastError = err;
  }

  // Também dispara um ping leve em official_app_branding (updated_at) para Realtime notificar outros usuários instantaneamente
  try {
    await supabase
      .from("official_app_branding")
      .update({ updated_at: nowIso, updated_by: updatedByEmail })
      .eq("id", "global");
  } catch {}

  if (!savedAnywhere && lastError) {
    throw lastError;
  }

  writeGlobalBannersCache(payload);

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(GLOBAL_BANNERS_EVENT, { detail: payload })
    );
  }

  return payload;
}

const ALLOWED_BANNER_IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);
const ALLOWED_BANNER_VIDEO_EXTS = new Set(["mp4", "webm", "mov"]);

const VIDEO_CONTENT_TYPES: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

async function optimizeBannerImage(
  file: File,
  ext: string,
  maxWidth: number
): Promise<{ file: File; ext: string; contentType: string }> {
  // Mantém GIF animado intacto
  if (ext === "gif" || file.type === "image/gif") {
    return { file, ext: "gif", contentType: "image/gif" };
  }

  // Mantém vídeos em loop intactos (sem conversão em canvas)
  if (ALLOWED_BANNER_VIDEO_EXTS.has(ext) || file.type.startsWith("video/")) {
    const safeExt = ALLOWED_BANNER_VIDEO_EXTS.has(ext) ? ext : "mp4";
    return {
      file,
      ext: safeExt,
      contentType: file.type || VIDEO_CONTENT_TYPES[safeExt] || "video/mp4",
    };
  }

  if (typeof document === "undefined" || typeof window === "undefined") {
    return {
      file,
      ext,
      contentType: file.type || (ext === "png" ? "image/png" : "image/jpeg"),
    };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (!width || !height) {
          URL.revokeObjectURL(objectUrl);
          resolve({ file, ext, contentType: file.type || "image/jpeg" });
          return;
        }

        if (width > maxWidth) {
          const ratio = maxWidth / width;
          width = maxWidth;
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve({ file, ext, contentType: file.type || "image/jpeg" });
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, width, height);

        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (blob && blob.size > 0) {
              const baseName = file.name.replace(/\.[^/.]+$/, "") || "banner";
              const webpFile = new File([blob], `${baseName}.webp`, {
                type: "image/webp",
                lastModified: Date.now(),
              });
              resolve({ file: webpFile, ext: "webp", contentType: "image/webp" });
            } else {
              resolve({ file, ext, contentType: file.type || "image/jpeg" });
            }
          },
          "image/webp",
          0.9
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve({ file, ext, contentType: file.type || "image/jpeg" });
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ file, ext, contentType: file.type || "image/jpeg" });
    };

    img.src = objectUrl;
  });
}

export async function uploadGlobalBannerImage(
  slotId: BannerSlotId,
  variant: "desktop" | "mobile",
  file: File
): Promise<string> {
  const rawExt = (file.name.split(".").pop() || "").toLowerCase().trim();
  const allowVideo = slotId === "login_hero";
  const isVideoFile = ALLOWED_BANNER_VIDEO_EXTS.has(rawExt) || file.type.startsWith("video/");

  if (isVideoFile && !allowVideo) {
    throw new Error("Vídeos são aceitos na Vitrine da Tela de Login. Para este slot, envie JPG, PNG, WEBP ou GIF.");
  }

  if (!ALLOWED_BANNER_IMAGE_EXTS.has(rawExt) && !(allowVideo && ALLOWED_BANNER_VIDEO_EXTS.has(rawExt))) {
    throw new Error(
      allowVideo
        ? "Formato não suportado. Envie JPG, PNG, WEBP, GIF, MP4, WEBM ou MOV."
        : "Formato não suportado. Envie JPG, PNG, WEBP ou GIF."
    );
  }

  const maxBytes = isVideoFile ? 25 * 1024 * 1024 : 8 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(
      isVideoFile
        ? "O vídeo excede o limite de 25 MB."
        : "O arquivo excede o limite de 8 MB."
    );
  }

  const maxDim = variant === "desktop" ? 1920 : 1080;
  const optimized = await optimizeBannerImage(file, rawExt, maxDim);
  const stamp = Date.now();
  const filePath = `${MASTER_TENANT_ID}/global-banners/${slotId}_${variant}_${stamp}.${optimized.ext}`;

  // 1. Envia para o bucket principal público 'tenant-assets' (aceita imagem, gif e vídeo)
  const primary = await supabase.storage
    .from("tenant-assets")
    .upload(filePath, optimized.file, {
      upsert: true,
      contentType: optimized.contentType,
      cacheControl: "31536000",
    });

  if (!primary.error) {
    const { data } = supabase.storage.from("tenant-assets").getPublicUrl(filePath);
    return `${data.publicUrl}?v=${stamp}`;
  }

  // 2. Fallback para o bucket 'app-branding'
  const fallbackPath = `official/banners/${slotId}_${variant}_${stamp}.${optimized.ext}`;
  const fallback = await supabase.storage
    .from("app-branding")
    .upload(fallbackPath, optimized.file, {
      upsert: true,
      contentType: optimized.contentType,
      cacheControl: "31536000",
    });

  if (!fallback.error) {
    const { data } = supabase.storage.from("app-branding").getPublicUrl(fallbackPath);
    return `${data.publicUrl}?v=${stamp}`;
  }

  throw primary.error || fallback.error || new Error("Não foi possível enviar o arquivo.");
}

const ALLOWED_BANNER_ICON_EXTS = new Set(["png", "webp", "jpg", "jpeg", "gif", "svg"]);

export async function uploadGlobalBannerIcon(
  file: File,
  tag = "gallery"
): Promise<string> {
  const rawExt = (file.name.split(".").pop() || "").toLowerCase().trim();
  const isSvg = rawExt === "svg" || file.type === "image/svg+xml";

  if (!ALLOWED_BANNER_ICON_EXTS.has(rawExt) && !isSvg) {
    throw new Error("Formato não suportado para ícone. Envie PNG, WEBP, SVG, JPG ou GIF.");
  }

  const maxBytes = 4 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error("O ícone excede o limite de 4 MB.");
  }

  let uploadFile: File = file;
  let finalExt = rawExt || "png";
  let contentType = file.type || "image/png";

  if (isSvg) {
    finalExt = "svg";
    contentType = "image/svg+xml";
  } else if (rawExt === "gif" || file.type === "image/gif") {
    finalExt = "gif";
    contentType = "image/gif";
  } else {
    const optimized = await optimizeBannerImage(file, rawExt || "png", 512);
    uploadFile = optimized.file;
    finalExt = optimized.ext;
    contentType = optimized.contentType;
  }

  const safeTag = tag.replace(/[^a-z0-9_-]/gi, "").slice(0, 32) || "gallery";
  const stamp = Date.now();
  const rand = Math.random().toString(36).slice(2, 7);
  const filePath = `${MASTER_TENANT_ID}/global-banners/icons/${safeTag}_${stamp}_${rand}.${finalExt}`;

  const primary = await supabase.storage
    .from("tenant-assets")
    .upload(filePath, uploadFile, {
      upsert: true,
      contentType,
      cacheControl: "31536000",
    });

  if (!primary.error) {
    const { data } = supabase.storage.from("tenant-assets").getPublicUrl(filePath);
    return `${data.publicUrl}?v=${stamp}`;
  }

  const fallbackPath = `official/banners/icons/${safeTag}_${stamp}_${rand}.${finalExt}`;
  const fallback = await supabase.storage
    .from("app-branding")
    .upload(fallbackPath, uploadFile, {
      upsert: true,
      contentType,
      cacheControl: "31536000",
    });

  if (!fallback.error) {
    const { data } = supabase.storage.from("app-branding").getPublicUrl(fallbackPath);
    return `${data.publicUrl}?v=${stamp}`;
  }

  throw primary.error || fallback.error || new Error("Não foi possível enviar o ícone.");
}
