// lib/settings.ts
import { supabase } from "./supabase";
import { applyBgEffectToRoot, saveBgEffectConfig, readBgEffectConfig, BgEffectConfig } from "./backgroundEffects";

export type ThemePreset = {
  name: string;
  brand_primary: string;
  brand_accent: string;
  brand_bg: string;
  font_family: string;
};

export type ThemeBgProfile = {
  opacity: number;
  scale: number;
  blur: number;
  mobileOpacity: number;
  mobileScale: number;
  mobileBlur: number;
};

export type BgThemeConfig = {
  light?: Partial<ThemeBgProfile>;
  dark?: Partial<ThemeBgProfile>;
};

export const DEFAULT_LIGHT_BG_PROFILE: ThemeBgProfile = {
  opacity: 0.32,
  scale: 1.2,
  blur: 0,
  mobileOpacity: 0.32,
  mobileScale: 1.2,
  mobileBlur: 0,
};

export const DEFAULT_DARK_BG_PROFILE: ThemeBgProfile = {
  opacity: 1,
  scale: 1,
  blur: 0,
  mobileOpacity: 1,
  mobileScale: 1.1,
  mobileBlur: 0,
};

export type AppSettings = {
  id?: string;
  tenant_id?: string | null;
  owner?: string | null;

  company_name?: string | null;
  pix_key?: string | null;
  pix_type?: string | null;

  brand_primary?: string | null;
  brand_accent?: string | null;
  brand_bg?: string | null;
  brand_title?: string | null;
  brand_subtitle?: string | null;
  brand_icon?: string | null;
  brand_button?: string | null;

  menu_primary?: string | null;
  menu_bg?: string | null;
  menu_title?: string | null;
  menu_subtitle?: string | null;
  menu_icon?: string | null;
  menu_button?: string | null;

  font_family?: string | null;

  avatar_url?: string | null;
  company_logo_url?: string | null;
  website_logo_url?: string | null;
  company_logo_scale?: number;
  timbrado_url?: string | null;

  theme_presets?: ThemePreset[] | any;

  app_background_url?: string | null;
  app_background_fit?: string | null; // cover/contain
  app_background_opacity?: number | null;
  app_background_pos_x?: string;
  app_background_pos_y?: string;
  app_background_scale?: number;
  app_background_blur?: number;

  mobile_app_background_url?: string | null;
  mobile_app_background_fit?: string | null;
  mobile_app_background_opacity?: number | null;
  mobile_app_background_pos_x?: string;
  mobile_app_background_pos_y?: string;
  mobile_app_background_scale?: number;
  mobile_app_background_blur?: number;
  bg_theme_config?: BgThemeConfig | null;

  app_scale?: number | null;
  mobile_scale?: number | null;

  button_style?: string | null; // glass-1, glass-2, solid, vazado, etc.
  button_bg?: string | null;
  button_border?: string | null;
  button_text?: string | null;
  button_icon?: string | null;

  button_config_light?: { style?: string; bg?: string; border?: string; text?: string; icon?: string } | null;
  button_config_dark?: { style?: string; bg?: string; border?: string; text?: string; icon?: string } | null;

  // Alarm Settings
  budget_approved_reminder_enabled?: boolean | null;
  budget_approved_reminder_times?: string[] | null;

  // Background Dynamic Effects Gallery
  bg_effect_enabled?: boolean | null;
  bg_effect_type?: string | null;
  bg_effect_scope?: string | null;
  bg_effect_desktop_enabled?: boolean | null;
  bg_effect_desktop_type?: string | null;
  bg_effect_lockscreen_enabled?: boolean | null;
  bg_effect_lockscreen_type?: string | null;

  // Bio Info
  bio_config?: Record<string, any> | null;

  // Planos & Checkout
  app_plans_config?: Record<string, any> | null;

  // Entrega de Arquivos (Padrão individual do usuário)
  delivery_card_url?: string | null;
  delivery_custom_message?: string | null;

  created_at?: string;
  updated_at?: string;
};

export const DEFAULT_REMINDER_TIMES = ["09:00", "13:00", "17:00"];

export const MASTER_TENANT_ID = "6f4ee596-eb5e-415f-9189-d571ad85ed95";
export const MASTER_RECORD_ID = "dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f";
export const MASTER_ADMIN_EMAIL = "gmedificacao@gmail.com";
export const MASTER_ADMIN_OWNER_ID = "64a22c15-806c-4ad3-ac1c-c1628f02bba5";

const LOCAL_KEY = "gm.settings.cache.v1";

/**
 * ✅ Configuração Completa e Restaurada da Bio do Website (Referente a 08/10/2026)
 */
export const DEFAULT_GM_BIO_CONFIG: Record<string, any> = {
  title: "GM edificação",
  title_mobile: "GM edificação",
  title_font: "syne",
  title_font_mobile: "syne",
  title_size: "36 pt",
  title_size_mobile: "26 pt",
  title_color: "#FFFFFF",
  hero_title: "GM edificação",
  hero_title_mobile: "GM edificação",
  description: "GM edificação, Design Feroz",
  description_mobile: "GM edificação, Design Feroz",
  description_align: "left",
  description_align_mobile: "center",
  description_bold: true,
  description_bold_mobile: true,
  description_italic: false,
  description_italic_mobile: false,
  description_font: "syne",
  description_font_mobile: "syne",
  description_size: "18 pt",
  description_size_mobile: "16 pt",
  description_color: "#E4E4E7",
  phone: "(98) 98840-2049",
  email: "gmedificacao@gmail.com",
  whatsapp: "5598988402049",
  instagram: "gmedificacao",
  facebook: "",
  telegram: "",
  linkedin: "",
  tiktok: "",
  website: "https://gmedificacao.com",
  portfolio_url: "",
  catalog_url: "",
  address: "São Luís - MA",
  address_url: "",
  pix_key: "carddigitalgm@gmail.com",
  pix_type: "CNPJ",
  card_url: "",
  bg_image_url: "",
  bg_mobile_image_url: "",
  theme: "dark",
  color: "#FE540B",
  show_banners: true,
  show_nav_links: false,
  banner_img_url_1: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/background_1787217210889.jpg?t=1787217210889",
  banner_img_url_2: "",
  banner_img_url_3: "",
  mobile_banner_img_url_1: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/background_1787213992954.webp?t=1787213992954",
  mobile_banner_img_url_2: "",
  mobile_banner_img_url_3: "",
  contact_banner_img_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/background_1787217210889.jpg?t=1787217210889",
  contact_title: "Fale com a nossa equipe",
  contact_desc: "Estamos prontos para atender você e transformar o seu projeto em realidade.",
  about_banner_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/background_1787217210889.jpg?t=1787217210889",
  show_about: true,
  about_title: "SOBRE A GM EDIFICAÇÃO",
  about_description: "A GM edificação é uma agência criativa que transforma ideias em experiências visuais, marcas e conteúdos que comunicam, conectam e geram impacto. Especializada em Design Gráfico, Branding, Identidade Visual, Motion Design, Design 3D, Social Media e Produção de Conteúdo, a GM edificação combina criatividade, estratégia e tecnologia para desenvolver projetos únicos, profissionais e alinhados à essência de cada cliente. Mais do que criar uma arte, construímos conceitos.",
  about_highlight: "Edificamos ideias. Criamos impacto. Design Feroz. 🦁",
  about_btn_text: "Fale Conosco",
  about_btn_link: "https://wa.me/5598988402049",
  about_title_align: "center",
  about_title_bold: true,
  about_title_italic: false,
  about_title_font: "funnel",
  about_title_size: "30 pt",
  about_desc_align: "center",
  about_desc_bold: false,
  about_desc_italic: false,
  about_desc_font: "ui",
  about_desc_size: "16 pt",
  about_highlight_align: "center",
  about_highlight_bold: true,
  about_highlight_italic: false,
  about_highlight_font: "ui",
  about_highlight_size: "16 pt",
  website_logo_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/logo_1790345925228_lq174s.svg",
  logo_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/logo_1790345925228_lq174s.svg",
  hero_button_label: "Conheça nossos Serviços",
  hero_button_action: "portfolio",
  hero_button_url: "",
  site_font: "syne",
  site_font_size: "18 pt",
  site_font_mobile: "syne",
  site_font_size_mobile: "16 pt",
  bg_animation: "parallax",
  button_style: "solid",
  button_bg: "#FE540B",
  button_border: "#FE540B",
  button_text: "#FFFFFF",
  button_icon: "#FFFFFF",
  theme_colors_dark: {
    bg: "#0B0B0C",
    icon: "#FE540B",
    title: "#FFFFFF",
    accent: "#FF7A38",
    button: "#FF7A38",
    menu_bg: "#131315",
    primary: "#FE540B",
    subtitle: "#E2E8F0",
    menu_icon: "#FE540B",
    menu_title: "#FFFFFF",
    menu_button: "#FE540B",
    menu_primary: "#FE540B",
    menu_subtitle: "#E2E8F0"
  },
  button_config_dark: {
    bg: "#FE540B",
    icon: "#FFFFFF",
    text: "#FFFFFF",
    style: "solid",
    border: "#FE540B"
  },
  chat_balloon_enabled: true,
  chat_balloon_show_qrcode: true,
  chat_balloon_qr_link: "https://wa.me/5598988402049",
  chat_balloon_qr_msg: "Olá! Estou vindo do site GM edificação, quero saber mais.",
  chat_balloon_bg_color: "#FE540B",
  chat_balloon_text_color: "#FFFFFF",
  chat_balloon_text: "Olá 👋\nSou Denis, como posso te ajudar hoje?",
  chat_balloon_button_text: "Abrir chat",
  catalog_title: "Catálogo de Serviços",
  catalog_items: [],
  portfolio_title: "Portfólio",
  portfolio_items: [
    {
      id: "portfolio-lolla-coiffeur",
      title: "Lolla Coiffeur - Espaço de Beleza",
      image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305212249_22vaka.webp",
      layers: [
        { id: "layer-lolla-1", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305212249_22vaka.webp" },
        { id: "layer-lolla-2", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1790794170659_gbz30c.webp" }
      ],
      description: "Identidade visual e posicionamento de marca para o Espaço de Beleza Lolla Coiffeur. Criação de comunicação visual moderna, peças digitais e materiais de alta fidelidade para captação de clientes.",
      description_align: "left",
      description_bold: true,
      description_italic: false,
      description_font: "funnel",
      description_size: "16 pt"
    },
    {
      id: "portfolio-guerreiros-cross",
      title: "Guerreiros Cross - Guerra de Troia",
      image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305236624_2rozol.webp",
      layers: [
        { id: "layer-cross-1", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305230215_av82js.webp" },
        { id: "layer-cross-2", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305236624_2rozol.webp" },
        { id: "layer-cross-3", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1790794105721_9egh0h.webp" }
      ],
      description: "Identidade e campanha do Treinão Aberto Guerra de Troia em comemoração ao Dia da Mulher. Comunicação de alto impacto e energia para a academia Guerreiros Cross.",
      description_align: "left",
      description_bold: true,
      description_italic: false,
      description_font: "funnel",
      description_size: "16 pt"
    },
    {
      id: "portfolio-satcom",
      title: "Satcom - Internet Fibra Óptica",
      image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305256146_9hcell.jpg",
      layers: [
        { id: "layer-satcom-1", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305247987_an4mrd.jpg" },
        { id: "layer-satcom-2", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1791305256146_9hcell.jpg" },
        { id: "layer-satcom-3", image_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/bio_image_1790794120207_zzjjgl.jpg" }
      ],
      description: "Campanhas publicitárias e banners promocionais de Ultra Velocidade Fibra Óptica para a operadora Satcom.",
      description_align: "left",
      description_bold: true,
      description_italic: false,
      description_font: "funnel",
      description_size: "16 pt"
    }
  ],
  custom_links: [
    {
      id: "link-whatsapp-orcamento",
      label: "Fale com Denis no WhatsApp",
      url: "https://wa.me/5598988402049?text=Ol%C3%A1%21%20Gostaria%20de%20um%20or%C3%A7amento%20com%20a%20GM%20edifica%C3%A7%C3%A3o.",
      platform: "whatsapp",
      value: ""
    },
    {
      id: "link-instagram-oficial",
      label: "Instagram Oficial @gmedificacao",
      url: "https://instagram.com/gmedificacao",
      platform: "instagram",
      value: ""
    },
    {
      id: "link-portfolio",
      label: "Ver Nosso Portfólio de Projetos",
      url: "#portfolio-section",
      platform: "website",
      value: ""
    }
  ]
};

/**
 * ✅ DEFAULT com shape certo (inclui timbrado_url e bio completa)
 */
export const DEFAULT_THEME_COLORS = {
  bg: "#0B0B0C",
  primary: "#FE540B",
  accent: "#FF7A38",
  button: "#FE540B",
  icon: "#FE540B",
  title: "#FFFFFF",
  subtitle: "#E2E8F0",
  menu_bg: "#131315",
  menu_primary: "#FE540B",
  menu_icon: "#FE540B",
  menu_button: "#FE540B",
  menu_title: "#FFFFFF",
  menu_subtitle: "#E2E8F0",
};

export const DEFAULT_BUTTON_CONFIG = {
  bg: "#FE540B",
  border: "#FE540B",
  icon: "#FFFFFF",
  text: "#FFFFFF",
  style: "solid",
};

/**
 * 🔒 Ativos Privados Exclusivos do Master Admin (gmedificacao@gmail.com)
 * NUNCA são clonados para novos usuários. Novos usuários recebem somente o tema de cores.
 */
export const MASTER_ADMIN_DEFAULT_ASSETS = {
  company_name: "GM edificação",
  pix_type: "CNPJ",
  pix_key: "carddigitalgm@gmail.com",
  avatar_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/logo.jpg?t=1790426179060",
  company_logo_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/logo.jpg?t=1790426179060",
  website_logo_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/bio/logo_1790345925228_lq174s.svg",
  timbrado_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/timbrados/64a22c15-806c-4ad3-ac1c-c1628f02bba5/timbrado_a4.jpg",
  app_background_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/background_1787217210889.jpg?t=1787217210889",
  mobile_app_background_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/background_1787213992954.webp?t=1787213992954",
};

/**
 * ✅ DEFAULT_SETTINGS para novos usuários:
 * - TEMA DE CORES: Laranja oficial (#FE540B / #FF7A38) e Obsidian escuro
 * - ATIVOS PRIVADOS: Limpos (sem papel de parede, sem timbrado, sem logo e sem nome do ADM)
 */
export const DEFAULT_SETTINGS: AppSettings & any = {
  company_name: "",
  pix_type: "CPF",
  pix_key: "",
  brand_primary: "#FE540B",
  brand_accent: "#FF7A38",
  brand_bg: "#0B0B0C",
  font_family: "Space Grotesk",
  avatar_url: null,
  company_logo_url: null,
  website_logo_url: null,
  timbrado_url: null,
  theme_presets: [],
  app_background_url: null,
  app_background_fit: "cover",
  app_background_opacity: 0,
  app_background_pos_x: "50%",
  app_background_pos_y: "50%",
  app_background_scale: 1,
  app_background_blur: 0,
  
  mobile_app_background_url: null,
  mobile_app_background_fit: "cover",
  mobile_app_background_opacity: 0,
  mobile_app_background_pos_x: "50%",
  mobile_app_background_pos_y: "50%",
  mobile_app_background_scale: 1,
  mobile_app_background_blur: 0,

  app_scale: 1.0,
  mobile_scale: 1.0,
  button_style: "solid",
  button_bg: "#FE540B",
  button_border: "#FE540B",
  button_text: "#FFFFFF",
  button_icon: "#FFFFFF",
  budget_approved_reminder_enabled: false,
  budget_approved_reminder_times: DEFAULT_REMINDER_TIMES,
  bio_config: {
    color: "#FE540B",
    theme_colors_dark: DEFAULT_THEME_COLORS,
    button_config_dark: DEFAULT_BUTTON_CONFIG,
    button_style: "solid",
    button_bg: "#FE540B",
    button_border: "#FE540B",
    button_text: "#FFFFFF",
    button_icon: "#FFFFFF",
  },

  primary_color: "#FE540B",
  background_url: "",
  logo_url: "",
};

export function hexToRgb(hex: string) {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return result
    ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16),
      }
    : null;
}

export function getContrastColor(hex: string) {
  const rgb = hexToRgb(hex);
  if (!rgb) return "#ffffff";
  // Formula de luminosidade (YIQ)
  const yiq = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
  return yiq >= 128 ? "#000000" : "#ffffff";
}

export function getTenantStorageKey(tenantId?: string | null): string {
  const tid = tenantId || (typeof localStorage !== "undefined" ? localStorage.getItem("tenant_id") : null);
  return tid ? `gm.settings.cache.${tid}` : LOCAL_KEY;
}

function getThemeBgStorageKey(tenantId?: string | null): string {
  const tid = tenantId || (typeof localStorage !== "undefined" ? localStorage.getItem("tenant_id") : null);
  return tid ? `gm_bg_theme_cfg_${tid}` : "gm_bg_theme_cfg_default";
}

export function readThemeBgConfigLocal(tenantId?: string | null): BgThemeConfig | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw =
      localStorage.getItem(getThemeBgStorageKey(tenantId)) ||
      localStorage.getItem("gm_bg_theme_cfg_default");
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function saveThemeBgConfigLocal(config: BgThemeConfig, tenantId?: string | null) {
  try {
    if (typeof localStorage === "undefined") return;
    const serialized = JSON.stringify(config);
    localStorage.setItem(getThemeBgStorageKey(tenantId), serialized);
    localStorage.setItem("gm_bg_theme_cfg_default", serialized);
  } catch {}
}

function clampBgNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function getThemeBgProfile(
  settings: AppSettings | null | undefined,
  mode: "light" | "dark",
  tenantId?: string | null
): ThemeBgProfile {
  const defaults = mode === "light" ? DEFAULT_LIGHT_BG_PROFILE : DEFAULT_DARK_BG_PROFILE;
  const tid = tenantId || settings?.tenant_id || null;
  const localCfg = readThemeBgConfigLocal(tid);
  const saved =
    settings?.bg_theme_config?.[mode] ||
    settings?.bio_config?.bg_theme_config?.[mode] ||
    localCfg?.[mode];

  if (saved && typeof saved === "object") {
    return {
      opacity: clampBgNum(saved.opacity, 0, 1, defaults.opacity),
      scale: clampBgNum(saved.scale, 0.5, 5, defaults.scale),
      blur: clampBgNum(saved.blur, 0, 24, defaults.blur),
      mobileOpacity: clampBgNum(saved.mobileOpacity, 0, 1, defaults.mobileOpacity),
      mobileScale: clampBgNum(saved.mobileScale, 0.5, 5, defaults.mobileScale),
      mobileBlur: clampBgNum(saved.mobileBlur, 0, 24, defaults.mobileBlur),
    };
  }

  return { ...defaults };
}

export function applyBackgroundToDOM(
  s: AppSettings | null | undefined,
  modeOverride?: "light" | "dark",
  tenantId?: string | null
) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const mode: "light" | "dark" =
    modeOverride ||
    (typeof localStorage !== "undefined" && localStorage.getItem("theme") === "light"
      ? "light"
      : "dark");

  const src = s || DEFAULT_SETTINGS;
  const tid = tenantId || src.tenant_id || null;
  const profile = getThemeBgProfile(src, mode, tid);

  const rawDesktopUrl = src.app_background_url || null;
  const isVideo =
    Boolean(rawDesktopUrl?.toLowerCase().endsWith(".mp4") || rawDesktopUrl?.toLowerCase().endsWith(".webm"));
  const desktopEnabledFlag = Number(src.app_background_opacity ?? 0) > 0;
  const isBgActive = Boolean(rawDesktopUrl && desktopEnabledFlag);

  const rawMobileUrl = src.mobile_app_background_url || rawDesktopUrl || null;
  const mobileEnabledFlag = Number(src.mobile_app_background_opacity ?? src.app_background_opacity ?? 0) > 0;
  const isMobileBgActive = Boolean(rawMobileUrl && mobileEnabledFlag);

  const effectiveBgOpacity = isBgActive ? clampBgNum(profile.opacity, 0, 1, mode === "light" ? 0.32 : 1) : 0;
  const effectiveMobileOpacity = isMobileBgActive
    ? clampBgNum(profile.mobileOpacity, 0, 1, mode === "light" ? 0.32 : 1)
    : 0;

  const hasVisibleDesktop = isBgActive && effectiveBgOpacity > 0;
  const hasVisibleMobile = isMobileBgActive && effectiveMobileOpacity > 0;

  if (isVideo && hasVisibleDesktop) {
    root.style.setProperty("--gm-app-bg-url", "none");
  } else {
    root.style.setProperty(
      "--gm-app-bg-url",
      hasVisibleDesktop && rawDesktopUrl ? `url("${rawDesktopUrl}")` : "none"
    );
  }

  if (hasVisibleDesktop || hasVisibleMobile) {
    root.classList.add("gm-has-bg");
    document.body?.classList.add("gm-has-bg");
  } else {
    root.classList.remove("gm-has-bg");
    document.body?.classList.remove("gm-has-bg");
  }

  const videoEl = document.getElementById("gm-video-bg") as HTMLVideoElement | null;
  if (videoEl) {
    if (isVideo && hasVisibleDesktop && rawDesktopUrl) {
      if (videoEl.src !== rawDesktopUrl) {
        videoEl.src = rawDesktopUrl;
      }
      videoEl.style.display = "block";
    } else {
      videoEl.style.display = "none";
      if (videoEl.src) videoEl.src = "";
    }
  }

  // Desktop: ajustes 100% livres (opacidade, zoom e desfoque exatos sem overrides artificiais)
  const resolvedScale = clampBgNum(profile.scale, 0.5, 5, mode === "light" ? 1.2 : 1);
  const resolvedBlur = Math.round(clampBgNum(profile.blur, 0, 24, 0));

  root.style.setProperty("--gm-app-bg-fit", String(src.app_background_fit || "cover"));
  root.style.setProperty("--gm-app-bg-opacity", String(effectiveBgOpacity));
  root.style.setProperty("--gm-app-bg-pos-x", src.app_background_pos_x || "50%");
  root.style.setProperty("--gm-app-bg-pos-y", src.app_background_pos_y || "50%");
  root.style.setProperty("--gm-app-bg-scale", String(resolvedScale));
  root.style.setProperty("--gm-app-bg-blur", `${resolvedBlur}px`);
  root.style.setProperty("--gm-app-bg-blur-effective", `${resolvedBlur}px`);
  root.style.setProperty("--gm-app-bg-filter", resolvedBlur > 0 ? `blur(${resolvedBlur}px)` : "none");

  // Mobile: ajustes 100% livres
  const resolvedMobileScale = clampBgNum(profile.mobileScale, 0.5, 5, mode === "light" ? 1.2 : 1.1);
  const resolvedMobileBlur = Math.round(clampBgNum(profile.mobileBlur, 0, 24, 0));

  root.style.setProperty(
    "--gm-mobile-bg-url",
    hasVisibleMobile && rawMobileUrl ? `url("${rawMobileUrl}")` : "none"
  );
  root.style.setProperty("--gm-mobile-bg-fit", String(src.mobile_app_background_fit || src.app_background_fit || "cover"));
  root.style.setProperty("--gm-mobile-bg-opacity", String(effectiveMobileOpacity));
  root.style.setProperty("--gm-mobile-bg-pos-x", src.mobile_app_background_pos_x || src.app_background_pos_x || "50%");
  root.style.setProperty("--gm-mobile-bg-pos-y", src.mobile_app_background_pos_y || src.app_background_pos_y || "50%");
  root.style.setProperty("--gm-mobile-bg-scale", String(resolvedMobileScale));
  root.style.setProperty("--gm-mobile-bg-blur", `${resolvedMobileBlur}px`);
  root.style.setProperty("--gm-mobile-bg-blur-effective", `${resolvedMobileBlur}px`);
  root.style.setProperty("--gm-mobile-bg-filter", resolvedMobileBlur > 0 ? `blur(${resolvedMobileBlur}px)` : "none");
}

export function applySettingsToDOM(s: AppSettings, persist = true, tenantId?: string | null) {
  const root = document.documentElement;

  // Respeita o modo Claro/Escuro escolhido pelo usuário (padrão: dark)
  const savedTheme =
    typeof localStorage !== "undefined" && localStorage.getItem("theme") === "light"
      ? "light"
      : "dark";
  const isLight = savedTheme === "light";

  root.setAttribute("data-theme", savedTheme);
  if (isLight) {
    root.classList.remove("gm-dark", "dark");
    root.classList.add("gm-light", "light");
  } else {
    root.classList.remove("gm-light", "light");
    root.classList.add("gm-dark", "dark");
  }

  const tid = tenantId || s.tenant_id || (typeof localStorage !== "undefined" ? localStorage.getItem("tenant_id") : null);
  const tenantColors = s.bio_config?.theme_colors_dark;
  const tenantLocalColors = tid && typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem(`gm_colors_dark_${tid}`) || "null") : null;
  const globalLocalColors = typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem("gm_colors_dark") || "null") : null;
  const savedDark = tenantLocalColors || globalLocalColors || tenantColors;

  const isHexDark = (hex?: string | null): boolean => {
    const rgb = hex ? hexToRgb(hex) : null;
    if (!rgb) return false;
    const luminance = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
    return luminance < 70;
  };

  let primary = savedDark?.primary || s.brand_primary || "#FE540B";
  if (primary === "#2dd4bf") primary = "#FE540B";
  let accent = savedDark?.accent || s.brand_accent || primary || "#FF7A38";
  if (accent === "#c4f5ec" || accent === "#2dd4bf") accent = "#FF7A38";
  const rawBg = savedDark?.bg || s.brand_bg || "#09090B";
  let bg =
    rawBg === "#070e0a" || rawBg === "#0B0B0C" || rawBg === "#0b0b0c" || rawBg === "#000000" || !isHexDark(rawBg)
      ? "#09090B"
      : rawBg;
  let title = savedDark?.title || "#F5F5F7";
  let subtitle = savedDark?.subtitle || "#A1A1AA";
  let icon = savedDark?.icon || primary;
  let button = savedDark?.button || primary;

  let menu_primary = savedDark?.menu_primary || primary;
  const rawMenuBg = savedDark?.menu_bg || "#121318";
  let menu_bg =
    rawMenuBg === "#12191d" || rawMenuBg === "#131315" || rawMenuBg === "#0B0B0C" || !isHexDark(rawMenuBg)
      ? "#121318"
      : rawMenuBg;
  let menu_title = savedDark?.menu_title || "#FFFFFF";
  let menu_subtitle = savedDark?.menu_subtitle || "#A1A1AA";
  let menu_icon = savedDark?.menu_icon || primary;
  let menu_button = savedDark?.menu_button || primary;

  // No modo preview (!persist), respeita as cores passadas no objeto s sem sobreescrever com localStorage
  if (!persist) {
    if (s.brand_primary) primary = s.brand_primary;
    if (s.brand_accent) accent = s.brand_accent;
    if (s.brand_bg && (isLight || isHexDark(s.brand_bg))) bg = s.brand_bg;
    if (s.brand_title) title = s.brand_title;
    if (s.brand_subtitle) subtitle = s.brand_subtitle;
    if (s.brand_icon) icon = s.brand_icon;
    else if (s.brand_primary) icon = s.brand_primary;
    if (s.brand_button) button = s.brand_button;
    else if (s.brand_primary) button = s.brand_primary;

    if (s.menu_primary) menu_primary = s.menu_primary;
    else if (s.brand_primary) menu_primary = s.brand_primary;
    if (s.menu_bg && (isLight || isHexDark(s.menu_bg))) menu_bg = s.menu_bg;
    if (s.menu_title) menu_title = s.menu_title;
    if (s.menu_subtitle) menu_subtitle = s.menu_subtitle;
    if (s.menu_icon) menu_icon = s.menu_icon;
    else if (s.brand_primary) menu_icon = s.brand_primary;
    if (s.menu_button) menu_button = s.menu_button;
    else if (s.brand_primary) menu_button = s.brand_primary;
  }

  // Distribuição simétrica de cores para Modo Claro
  if (isLight) {
    bg = "#F1F4F9";
    title = "#0F172A";
    subtitle = "#64748B";
    menu_bg = "#FFFFFF";
    menu_title = "#0F172A";
    menu_subtitle = "#64748B";
  }

  if (primary) {
    root.style.setProperty("--gm-primary", primary);
    root.style.setProperty("--primary", primary);
    root.style.setProperty("--brand-primary", primary);
    
    const rgb = hexToRgb(primary);
    if (rgb) {
      root.style.setProperty("--gm-primary-rgb", `${rgb.r}, ${rgb.g}, ${rgb.b}`);
      root.style.setProperty("--color-ember-halo", `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.24)`);
    }

    // Garante sincronia com botões e tokens de destaque
    root.style.setProperty("--color-accent", primary);
    root.style.setProperty("--color-ember", primary);

    // Calcula e aplica a cor de contraste para o texto sobre o primário
    const contrast = getContrastColor(primary);
    root.style.setProperty("--gm-primary-foreground", contrast);
  }

  if (accent) {
    root.style.setProperty("--gm-accent", accent);
    root.style.setProperty("--brand-accent", accent);

    const rgb = hexToRgb(accent);
    if (rgb) {
      root.style.setProperty("--gm-accent-rgb", `${rgb.r}, ${rgb.g}, ${rgb.b}`);
    }
  }

  const effectiveThemeBg = isLight ? "#F1F4F9" : (bg || "#09090B");
  root.style.setProperty("--gm-bg", effectiveThemeBg);
  root.style.setProperty("--bg", effectiveThemeBg);
  root.style.setProperty("--brand-bg", effectiveThemeBg);
  root.style.backgroundColor = effectiveThemeBg;
  if (document.body) {
    document.body.style.backgroundColor = effectiveThemeBg;
  }
  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  if (metaThemeColor) {
    metaThemeColor.setAttribute("content", effectiveThemeBg);
  }

  if (title) {
    root.style.setProperty("--gm-title", title);
    root.style.setProperty("--text", title);
  }

  if (subtitle) {
    root.style.setProperty("--gm-subtitle", subtitle);
    root.style.setProperty("--text-secondary", subtitle);
  }

  if (icon) {
    root.style.setProperty("--gm-icon", icon);
  }

  if (button) {
    root.style.setProperty("--gm-button", button);
  }

  if (menu_primary) {
    root.style.setProperty("--gm-menu-primary", menu_primary);
  }

  if (menu_bg) {
    root.style.setProperty("--gm-menu-bg", menu_bg);
  }

  if (menu_title) {
    root.style.setProperty("--gm-menu-title", menu_title);
  }

  if (menu_subtitle) {
    root.style.setProperty("--gm-menu-subtitle", menu_subtitle);
  }

  if (menu_icon) {
    root.style.setProperty("--gm-menu-icon", menu_icon);
  }

  if (menu_button) {
    root.style.setProperty("--gm-menu-button", menu_button);
  }

  if (s.font_family) {
    root.style.setProperty("--gm-font", s.font_family);
    root.style.setProperty("--app-font", s.font_family);
  }

  // Configuração dos botões (Modo Escuro / Vidro Fosco Dark)
  const tenantBtn = s.button_config_dark || s.bio_config?.button_config_dark;
  const tenantLocalBtn = tid && typeof localStorage !== "undefined" ? JSON.parse(localStorage.getItem(`gm_button_dark_${tid}`) || "null") : null;
  const savedBtnDark = tenantBtn || tenantLocalBtn;

  let btnStyle = savedBtnDark?.style || s.button_style || "solid";
  let btnBg = savedBtnDark?.bg ?? (s.button_bg || "#FE540B");
  let btnBorder = savedBtnDark?.border || s.button_border || primary || "#FE540B";
  let btnText = savedBtnDark?.text || s.button_text || "#FFFFFF";
  let btnIcon = savedBtnDark?.icon || s.button_icon || primary || "#FE540B";

  root.setAttribute("data-button-style", btnStyle);
  if (btnBg) {
    root.style.setProperty("--gm-btn-bg", btnBg);
    root.style.setProperty("--color-ember", btnBg);
  }
  if (btnBorder) root.style.setProperty("--gm-btn-border", btnBorder);
  if (btnText) root.style.setProperty("--gm-btn-text", btnText);
  else root.style.removeProperty("--gm-btn-text");
  if (btnIcon) root.style.setProperty("--gm-btn-icon", btnIcon);
  else root.style.removeProperty("--gm-btn-icon");

  // Background do app (imagem/video) — respeita o perfil do tema ativo (Claro/Escuro) sem apagar fundo em atualizações parciais de cores
  const hasBgFieldsInPayload =
    "app_background_url" in s ||
    "app_background_opacity" in s ||
    "mobile_app_background_url" in s ||
    "mobile_app_background_opacity" in s ||
    "bg_theme_config" in s;

  if (hasBgFieldsInPayload) {
    applyBackgroundToDOM(s, savedTheme, tid);
  } else {
    const cachedBgSource = readSettingsLocal(tid);
    if (cachedBgSource) {
      applyBackgroundToDOM(cachedBgSource, savedTheme, tid);
    }
  }

  // ✅ Escala Global do App (Zoom - Padronizado e proporcional)
  let scale = Number(s.app_scale ?? 1.0);
  if (!Number.isFinite(scale) || scale > 1.35 || scale < 0.75) scale = 1.0;

  let mobileScale = Number(s.mobile_scale ?? 1.0);
  if (!Number.isFinite(mobileScale) || mobileScale > 1.35 || mobileScale < 0.75) mobileScale = 1.0;
  
  s.app_scale = scale;
  s.mobile_scale = mobileScale;

  root.style.setProperty("--gm-app-scale", String(scale));
  root.style.setProperty("--gm-mobile-scale", String(mobileScale));

  // Aplica e sincroniza os efeitos dinâmicos de plano de fundo se definidos
  if (
    (s.bg_effect_desktop_enabled !== undefined && s.bg_effect_desktop_enabled !== null) ||
    (s.bg_effect_lockscreen_enabled !== undefined && s.bg_effect_lockscreen_enabled !== null)
  ) {
    saveBgEffectConfig({
      desktopEnabled: s.bg_effect_desktop_enabled !== undefined && s.bg_effect_desktop_enabled !== null ? Boolean(s.bg_effect_desktop_enabled) : undefined,
      desktopEffect: (s.bg_effect_desktop_type as any) || undefined,
      lockscreenEnabled: s.bg_effect_lockscreen_enabled !== undefined && s.bg_effect_lockscreen_enabled !== null ? Boolean(s.bg_effect_lockscreen_enabled) : undefined,
      lockscreenEffect: (s.bg_effect_lockscreen_type as any) || undefined,
    });
  } else if (s.bg_effect_enabled !== undefined && s.bg_effect_enabled !== null) {
    saveBgEffectConfig({
      enabled: Boolean(s.bg_effect_enabled),
      type: (s.bg_effect_type as any) || undefined,
      scope: (s.bg_effect_scope as any) || undefined,
    });
  } else {
    applyBgEffectToRoot();
  }

  if (persist) {
    try {
      writeSettingsLocal(s, tid);
      const bgCfgToPersist = s.bg_theme_config || s.bio_config?.bg_theme_config;
      if (bgCfgToPersist && typeof bgCfgToPersist === "object") {
        saveThemeBgConfigLocal(bgCfgToPersist, tid);
      }
      if (tid) {
        if (savedDark) localStorage.setItem(`gm_colors_dark_${tid}`, JSON.stringify(savedDark));
        if (savedBtnDark) localStorage.setItem(`gm_button_dark_${tid}`, JSON.stringify(savedBtnDark));
      }
    } catch {}
  }

  try {
    window.dispatchEvent(new CustomEvent("gm_settings_updated", { detail: s }));
    window.dispatchEvent(new Event("gm_theme_updated"));
  } catch {}
}

export function writeSettingsLocal(s: AppSettings, tenantId?: string | null) {
  try {
    const tidKey = getTenantStorageKey(tenantId || s.tenant_id);
    localStorage.setItem(tidKey, JSON.stringify(s));
    localStorage.setItem(LOCAL_KEY, JSON.stringify(s));
  } catch {}
}

export function readSettingsLocal(tenantId?: string | null): AppSettings | null {
  try {
    const tidKey = getTenantStorageKey(tenantId);
    let raw = localStorage.getItem(tidKey);
    if (!raw && tidKey !== LOCAL_KEY) {
      raw = localStorage.getItem(LOCAL_KEY);
    }
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function withTimeout<T>(p: Promise<T>, ms = 3000): Promise<T> {
  return await Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error("Timeout")), ms)),
  ]);
}

function mergeWithFallbacks(data: any): AppSettings {
  const isMaster = Boolean(
    data?.tenant_id === MASTER_TENANT_ID ||
    data?.owner === MASTER_ADMIN_OWNER_ID ||
    data?.id === MASTER_RECORD_ID
  );

  const rawBio = (data?.bio_config && typeof data.bio_config === "object") ? data.bio_config : {};
  const rawThemeColors = rawBio?.theme_colors_dark || {};
  const rawBtnDark = rawBio?.button_config_dark || {};

  // ✅ SOMENTE O TEMA DE CORES: Laranja do ADM (#FE540B / #FF7A38) por padrão para novos usuários
  const mergedThemeColors = {
    ...DEFAULT_THEME_COLORS,
    ...rawThemeColors,
    primary: rawThemeColors.primary || "#FE540B",
    accent: rawThemeColors.accent || "#FF7A38",
    button: rawThemeColors.button || "#FE540B",
    icon: rawThemeColors.icon || "#FE540B",
    menu_icon: rawThemeColors.menu_icon || "#FE540B",
    menu_button: rawThemeColors.menu_button || "#FE540B",
    menu_primary: rawThemeColors.menu_primary || "#FE540B",
    bg: rawThemeColors.bg || "#0B0B0C",
    menu_bg: rawThemeColors.menu_bg || "#131315",
    title: rawThemeColors.title || "#FFFFFF",
    subtitle: rawThemeColors.subtitle || "#CBD5E1",
  };

  const mergedBtnDark = {
    ...DEFAULT_BUTTON_CONFIG,
    ...rawBtnDark,
    bg: rawBtnDark.bg || "#FE540B",
    border: rawBtnDark.border || "#FE540B",
    icon: rawBtnDark.icon || "#FFFFFF",
    text: rawBtnDark.text || "#FFFFFF",
    style: rawBtnDark.style || "solid",
  };

  const mergedBio = {
    ...(isMaster ? DEFAULT_GM_BIO_CONFIG : {}),
    ...rawBio,
    theme_colors_dark: mergedThemeColors,
    button_config_dark: mergedBtnDark,
    color: rawBio.color || "#FE540B",
    button_style: rawBio.button_style || "solid",
    button_bg: rawBio.button_bg || "#FE540B",
    button_border: rawBio.button_border || "#FE540B",
    button_text: rawBio.button_text || "#FFFFFF",
    button_icon: rawBio.button_icon || "#FFFFFF",
  };

  const rawPlans = data?.app_plans_config || data?.bio_config?.plans_config;

  const settings: AppSettings = { 
    ...DEFAULT_SETTINGS, 
    ...(data || {}),

    // ✅ TEMA DE CORES: Somente as cores e botões têm como padrão o laranja oficial do ADM
    brand_primary: data?.brand_primary || "#FE540B",
    brand_accent: data?.brand_accent || "#FF7A38",
    brand_bg: data?.brand_bg || "#0B0B0C",
    button_style: data?.button_style || "solid",
    button_bg: data?.button_bg || "#FE540B",
    button_border: data?.button_border || "#FE540B",
    button_text: data?.button_text || "#FFFFFF",
    button_icon: data?.button_icon || "#FFFFFF",

    // 🔒 ATIVOS PRIVADOS DO ADM (Papel de parede, timbrado, logos, nome da empresa):
    // NUNCA CLONADOS para novos usuários! Ficam estritamente restritos ao Master Admin.
    company_name: isMaster ? (data?.company_name || MASTER_ADMIN_DEFAULT_ASSETS.company_name) : (data?.company_name || ""),
    company_logo_url: data?.company_logo_url ?? (isMaster ? MASTER_ADMIN_DEFAULT_ASSETS.company_logo_url : null),
    avatar_url: data?.avatar_url ?? (isMaster ? MASTER_ADMIN_DEFAULT_ASSETS.avatar_url : null),
    website_logo_url: data?.website_logo_url ?? (isMaster ? MASTER_ADMIN_DEFAULT_ASSETS.website_logo_url : null),
    timbrado_url: data?.timbrado_url ?? (isMaster ? MASTER_ADMIN_DEFAULT_ASSETS.timbrado_url : null),
    app_background_url: data?.app_background_url ?? (isMaster ? MASTER_ADMIN_DEFAULT_ASSETS.app_background_url : null),
    mobile_app_background_url: data?.mobile_app_background_url ?? (isMaster ? MASTER_ADMIN_DEFAULT_ASSETS.mobile_app_background_url : null),
    app_background_opacity: data?.app_background_opacity !== undefined ? data.app_background_opacity : (isMaster ? 1 : 0),
    mobile_app_background_opacity: data?.mobile_app_background_opacity !== undefined ? data.mobile_app_background_opacity : (isMaster ? 1 : 0),

    app_plans_config: (rawPlans && typeof rawPlans === "object") ? rawPlans : null,
    bio_config: mergedBio
  };

  // Fallback para button_style
  if (!settings.button_style) {
    const localStyle = localStorage.getItem("gm_button_style_fallback");
    if (localStyle) settings.button_style = localStyle;
  }

  if (!settings.button_bg) {
    const localBg = localStorage.getItem("gm_button_bg");
    if (localBg) settings.button_bg = localBg;
  }
  if (!settings.button_border) {
    const localBorder = localStorage.getItem("gm_button_border");
    if (localBorder) settings.button_border = localBorder;
  }
  if (!settings.button_text) {
    const localText = localStorage.getItem("gm_button_text");
    if (localText) settings.button_text = localText;
  }
  if (!settings.button_icon) {
    const localIcon = localStorage.getItem("gm_button_icon");
    if (localIcon) settings.button_icon = localIcon;
  }
  
  // Fallback para app_scale
  if (data?.app_scale === undefined || data?.app_scale === null) {
    const localScale = localStorage.getItem("gm_app_scale_fallback");
    if (localScale) settings.app_scale = Number(localScale);
  }

  // Fallback para mobile_scale
  if (data?.mobile_scale === undefined || data?.mobile_scale === null) {
    const localMobileScale = localStorage.getItem("gm_mobile_scale_fallback");
    if (localMobileScale) settings.mobile_scale = Number(localMobileScale);
  }
  
  return settings;
}

// Cache em memória e deduplicação de requisições em voo (SWR)
const settingsInFlight = new Map<string, Promise<AppSettings | null>>();
let memorySettingsCache: { key: string; data: AppSettings; time: number } | null = null;

export function invalidateSettingsMemoryCache() {
  memorySettingsCache = null;
  settingsInFlight.clear();
}

/**
 * ✅ FETCH SETTINGS:
 * - Novos usuários recebem estritamente o TEMA DE CORES oficial (laranja do ADM #FE540B).
 * - Papel de parede, timbrado, logo e nome da empresa NUNCA são clonados para outras contas.
 */
export async function fetchSettingsSupabase(tenantId?: string | null): Promise<AppSettings | null> {
  const cacheKey = tenantId || "default";

  // 1) Retorno imediato do cache em memória se recente (< 15 segundos)
  if (memorySettingsCache && memorySettingsCache.key === cacheKey && (Date.now() - memorySettingsCache.time < 15000)) {
    return memorySettingsCache.data;
  }

  // 2) Deduplicação de chamadas simultâneas
  if (settingsInFlight.has(cacheKey)) {
    return settingsInFlight.get(cacheKey)!;
  }

  const promise = (async () => {
    try {
      const { data: sess } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
      const owner = sess.session?.user?.id;

      // 1) Tenta direto pelo tenant do usuário
      if (tenantId) {
        const { data: byTenant, error: errTenant } = await withTimeout<any>(
          supabase.from("app_settings").select("*").eq("tenant_id", tenantId).maybeSingle() as any,
          4000
        ).catch((err) => {
          return { data: null, error: err };
        });

        if (!errTenant && byTenant) {
          const merged = mergeWithFallbacks(byTenant);
          writeSettingsLocal(merged, tenantId);
          return merged;
        }

        // 2) Fallback por owner
        if (owner) {
          const { data: ownerRows, error: errOwner } = await withTimeout<any>(
            supabase.from("app_settings").select("*").eq("owner", owner).order("updated_at", { ascending: false }) as any,
            4000
          ).catch((err) => {
            return { data: null, error: err };
          });

          if (!errOwner && ownerRows) {
            const byOwner = Array.isArray(ownerRows)
              ? ownerRows.find((r: any) => r.id !== "19609c6b-85a3-4fb1-a40a-18250554fc62" && (r.website_logo_url || r.company_logo_url || (r.bio_config && Object.keys(r.bio_config).length > 2))) || ownerRows[0]
              : ownerRows;

            if (byOwner) {
              const clone: any = { ...(byOwner as any) };
              delete clone.id;
              delete clone.created_at;
              delete clone.updated_at;

              clone.tenant_id = tenantId;
              clone.owner = owner;

              try {
                const res = await supabase
                  .from("app_settings")
                  .upsert(clone, { onConflict: "tenant_id" })
                  .select("*")
                  .single();
                if (res.data) {
                  const merged = mergeWithFallbacks(res.data);
                  writeSettingsLocal(merged, tenantId);
                  return merged;
                }
              } catch {}

              const fallbackOwner = mergeWithFallbacks(byOwner);
              writeSettingsLocal(fallbackOwner, tenantId);
              return fallbackOwner;
            }
          }
        }

        // 3) NOVO USUÁRIO: Não possui personalização ainda.
        // Aplica SOMENTE o tema de cores oficial (laranja #FE540B), sem clonar papel de parede, timbrado, logo ou nome.
        const defaultForNewUser = mergeWithFallbacks({ tenant_id: tenantId, owner: owner });
        writeSettingsLocal(defaultForNewUser, tenantId);
        return defaultForNewUser;
      }

      // (Sem tenantId ou tela deslogada)
      const merged = mergeWithFallbacks(DEFAULT_SETTINGS);
      writeSettingsLocal(merged, null);
      return merged;
    } catch (e: any) {
      const errorMsg = e?.message || String(e);
      const isQuiet = errorMsg.includes("Failed to fetch") || errorMsg.includes("Timeout") || errorMsg.includes("Tempo limite") || errorMsg.includes("tenant_memberships") || errorMsg.includes("42501");
      if (!isQuiet) {
        console.warn("fetchSettings warn:", errorMsg);
      }
      const local = readSettingsLocal(tenantId);
      if (local) return local;
      return DEFAULT_SETTINGS;
    }
  })();

  settingsInFlight.set(cacheKey, promise);
  try {
    const res = await promise;
    if (res) {
      memorySettingsCache = { key: cacheKey, data: res, time: Date.now() };
    }
    return res;
  } finally {
    settingsInFlight.delete(cacheKey);
  }
}

export async function upsertSettingsSupabase(tenantId: string | null, patch: Partial<AppSettings>) {
  invalidateSettingsMemoryCache();
  const { data: sess } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
  const owner = sess.session?.user?.id || null;

  const isValidUuid = (val: string | null | undefined) => 
    Boolean(val && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val));

  const validTenantId = isValidUuid(tenantId) ? tenantId : (isValidUuid(patch.tenant_id) ? patch.tenant_id : null);

  const payload: AppSettings = {
    ...patch,
    tenant_id: validTenantId,
    owner,
  };

  // ✅ REGRA FUNDAMENTAL: Alterações no app não afetam o website bio, e vice-versa.
  const tidKey = tenantId || payload.tenant_id;
  const cached = readSettingsLocal(tidKey);
  const isGM = !payload.company_name || String(payload.company_name).toLowerCase().includes("gm");
  const baseBio = isGM ? DEFAULT_GM_BIO_CONFIG : {};
  const currentBio = (cached?.bio_config && typeof cached.bio_config === "object") ? cached.bio_config : {};

  if (patch.bio_config !== undefined) {
    // Salvamento explícito originado da bio ou configurações: mescla com os defaults preservando dados
    payload.bio_config = {
      ...baseBio,
      ...currentBio,
      ...patch.bio_config,
      ...(patch.bg_theme_config ? { bg_theme_config: patch.bg_theme_config } : {}),
    };
  } else {
    // Salvamento veio do app (Configurações, Orçamentos, etc.): NÃO toca na bio_config, apenas preserva/atualiza bg_theme_config se enviado
    const mergedBioForApp = Object.keys(currentBio).length > 0 ? { ...currentBio } : (isGM ? { ...baseBio } : {});
    if (patch.bg_theme_config) {
      mergedBioForApp.bg_theme_config = patch.bg_theme_config;
    }
    payload.bio_config = Object.keys(mergedBioForApp).length > 0 ? mergedBioForApp : null;
  }

  if (payload.app_background_opacity != null) {
    const v = Number(payload.app_background_opacity);
    payload.app_background_opacity = Number.isFinite(v) ? v : 1;
  }

  // normaliza horários
  if (payload.budget_approved_reminder_times) {
    payload.budget_approved_reminder_times = normalizeReminderTimes(payload.budget_approved_reminder_times);
  }

  const tid = tenantId || payload.tenant_id;
  if (tid) {
    if (payload.button_config_dark) localStorage.setItem(`gm_button_dark_${tid}`, JSON.stringify(payload.button_config_dark));
  }
  const resolvedBgThemeCfg = payload.bg_theme_config || payload.bio_config?.bg_theme_config;
  if (resolvedBgThemeCfg && typeof resolvedBgThemeCfg === "object") {
    saveThemeBgConfigLocal(resolvedBgThemeCfg, tid);
  }

  // Removemos chaves de colunas virtuais/dinâmicas para enviar ao Supabase sem gerar aviso PGRST204 de coluna ausente
  const dbPayload: any = { ...payload };
  delete dbPayload.bg_theme_config;
  delete dbPayload.button_config_light;
  delete dbPayload.button_config_dark;
  delete dbPayload.button_bg;
  delete dbPayload.button_border;
  delete dbPayload.button_text;
  delete dbPayload.button_icon;
  delete dbPayload.button_style;

  // CRUCIAL: Se owner não estiver definido na sessão atual, NUNCA envie owner: null no update!
  // Isso previne o erro 23502 (null value in column "owner" violates not-null constraint)
  if (!owner || dbPayload.owner === null || dbPayload.owner === undefined) {
    delete dbPayload.owner;
  }

  let dbData: any = null;

  // Busca se já existe um registro para o tenantId ou owner para atualizar diretamente pelo ID
  // Isso evita erros de Postgres quando a tabela app_settings não possui constraint UNIQUE em tenant_id
  let existingRecordId: string | null = null;
  try {
    if (validTenantId) {
      const { data: found } = await supabase
        .from("app_settings")
        .select("id")
        .eq("tenant_id", validTenantId)
        .limit(1)
        .maybeSingle();
      if (found?.id) {
        existingRecordId = found.id;
      }
    }
    
    if (!existingRecordId && owner) {
      const { data: foundByOwner } = await supabase
        .from("app_settings")
        .select("id")
        .eq("owner", owner)
        .limit(1)
        .maybeSingle();
      if (foundByOwner?.id) {
        existingRecordId = foundByOwner.id;
      }
    }
  } catch (errCheck) {
    console.warn("Aviso ao verificar registro existente em app_settings:", errCheck);
  }

  if (existingRecordId) {
    // 1) UPDATE direto pelo id (100% seguro contra erro 42P10 de ON CONFLICT)
    // Garante que owner não seja enviado como null para não violar a restrição NOT NULL
    delete dbPayload.id;
    if (!owner) {
      delete dbPayload.owner;
    }

    let updateRes = await supabase
      .from("app_settings")
      .update(dbPayload)
      .eq("id", existingRecordId)
      .select("*")
      .maybeSingle();

    // Se falhou por ausência da coluna app_plans_config, retenta sem a coluna (já salvo dentro de bio_config)
    if (updateRes.error && dbPayload.app_plans_config) {
      const errMsg = String(updateRes.error.message || "");
      if (errMsg.includes("app_plans_config") || updateRes.error.code === "PGRST204" || updateRes.error.code === "42703") {
        const cleanPayload = { ...dbPayload };
        delete cleanPayload.app_plans_config;
        if (!owner) delete cleanPayload.owner;
        updateRes = await supabase
          .from("app_settings")
          .update(cleanPayload)
          .eq("id", existingRecordId)
          .select("*")
          .maybeSingle();
      }
    }

    if (!updateRes.error && updateRes.data) {
      dbData = updateRes.data;
    } else if (updateRes.error) {
      // Se deu erro de NOT NULL em owner ou outro erro, retenta limpando owner
      const fallbackPayload = { ...dbPayload };
      delete fallbackPayload.app_plans_config;
      delete fallbackPayload.owner;

      const retryUpdate = await supabase
        .from("app_settings")
        .update(fallbackPayload)
        .eq("id", existingRecordId)
        .select("*")
        .maybeSingle();

      if (!retryUpdate.error && retryUpdate.data) {
        dbData = retryUpdate.data;
      } else {
        const upsertFallback = await supabase
          .from("app_settings")
          .upsert({ ...fallbackPayload, id: existingRecordId })
          .select("*")
          .maybeSingle();
        if (!upsertFallback.error && upsertFallback.data) {
          dbData = upsertFallback.data;
        } else {
          console.warn("Aviso no update de app_settings:", retryUpdate.error || updateRes.error);
        }
      }
    }
  } else {
    // 2) INSERT novo registro se ainda não existir
    // Se owner não estiver na sessão, tenta recuperar de qualquer registro existente para satisfazer constraint
    if (!dbPayload.owner) {
      try {
        const { data: anyRow } = await supabase
          .from("app_settings")
          .select("owner")
          .not("owner", "is", null)
          .limit(1)
          .maybeSingle();
        if (anyRow?.owner) {
          dbPayload.owner = anyRow.owner;
        }
      } catch {}
    }

    let insertRes = await supabase
      .from("app_settings")
      .insert(dbPayload)
      .select("*")
      .maybeSingle();

    if (insertRes.error && dbPayload.app_plans_config) {
      const cleanPayload = { ...dbPayload };
      delete cleanPayload.app_plans_config;
      insertRes = await supabase
        .from("app_settings")
        .insert(cleanPayload)
        .select("*")
        .maybeSingle();
    }

    if (!insertRes.error && insertRes.data) {
      dbData = insertRes.data;
    } else {
      // Se falhou insert (possível race condition ou constraint), tenta upsert
      const cleanPayload = { ...dbPayload };
      delete cleanPayload.app_plans_config;
      const upsertRes = await supabase
        .from("app_settings")
        .upsert(cleanPayload, { onConflict: "tenant_id" })
        .select("*")
        .maybeSingle();
      if (!upsertRes.error && upsertRes.data) {
        dbData = upsertRes.data;
      } else {
        console.warn("Aviso no salvamento de app_settings no Supabase:", insertRes?.error || upsertRes?.error);
      }
    }
  }

  const settings = { ...DEFAULT_SETTINGS, ...(dbData || {}), ...payload } as AppSettings;
  writeSettingsLocal(settings, tenantId);

  applySettingsToDOM(settings, true, tenantId);
  return settings;
}

// Aliases for compatibility
export const getAppSettings = (tenantId: string) => fetchSettingsSupabase(tenantId);
export const upsertAppSettings = (tenantId: string, patch: Partial<AppSettings>) =>
  upsertSettingsSupabase(tenantId, patch);

export function normalizeReminderTimes(times?: string[] | null): string[] {
  const safe = (times && times.length ? times : DEFAULT_REMINDER_TIMES).slice(0, 3);
  while (safe.length < 3) safe.push(DEFAULT_REMINDER_TIMES[safe.length] || "09:00");
  return safe
    .map((t) => (t || "").trim())
    .map((t) => (/^\d{2}:\d{2}$/.test(t) ? t : "09:00"));
}