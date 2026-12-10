import React, { useState, useRef, useEffect } from "react";
import { 
  Type,
  CheckCircle2,
  RotateCcw,
  Sliders,
  Check,
  Building2,
  Users,
  Palette,
  Layers,
  ArrowRight,
  Edit3
} from "lucide-react";
import { hexToRgb, getContrastColor } from "../lib/settings";
import { ColorSpectrumModal } from "./ui/ColorSpectrumModal";

export interface ColorSettingsManagerProps {
  // App Body Colors
  brandPrimary: string;
  setBrandPrimary: (v: string) => void;
  brandBg: string;
  setBrandBg: (v: string) => void;
  brandTitle: string;
  setBrandTitle: (v: string) => void;
  brandSubtitle: string;
  setBrandSubtitle: (v: string) => void;
  brandIcon: string;
  setBrandIcon: (v: string) => void;
  brandAccent: string;
  setBrandAccent: (v: string) => void;

  // Sidebar Menu Colors
  menuPrimary: string;
  setMenuPrimary: (v: string) => void;
  menuBg: string;
  setMenuBg: (v: string) => void;
  menuTitle: string;
  setMenuTitle: (v: string) => void;
  menuSubtitle: string;
  setMenuSubtitle: (v: string) => void;
  menuIcon: string;
  setMenuIcon: (v: string) => void;
  menuButton: string;
  setMenuButton: (v: string) => void;

  // Font
  fontFamily: string;
  setFontFamily: (v: string) => void;
  setPreviewFont: (v: string | null) => void;

  // Helper
  updateDomColor: (cssVar: string, value: string) => void;
}

// 10 TEMAS PRONTOS E HARMONIZADOS PARA TODO O APLICATIVO (1-CLIQUE) COM ALTO CONTRASTE E UI APPLE
export const PRESET_THEMES = [
  {
    id: "orange",
    name: "Laranja CardDigital",
    badge: "OFICIAL",
    desc: "Laranja oficial de alto impacto com superfícies grafite e contraste industrial.",
    legend: "Laranja #FE540B • Grafite #0B0B0C • Fogo #FF7A38",
    primary: "#FE540B",
    accent: "#FF7A38",
    bg: "#0B0B0C",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#FE540B",
    menuBg: "#131315",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#E2E8F0",
    menuIcon: "#FE540B",
  },
  {
    id: "emerald",
    name: "Verde Esmeralda Pro",
    badge: "FINANÇAS",
    desc: "Esmeralda vivo, fundo dark floresta e acentos menta de alta precisão.",
    legend: "Esmeralda #10B981 • Floresta #08100C • Menta #34D399",
    primary: "#10B981",
    accent: "#34D399",
    bg: "#08100C",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#10B981",
    menuBg: "#0D1912",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#A7F3D0",
    menuIcon: "#10B981",
  },
  {
    id: "cyan",
    name: "Azul Elétrico Neon",
    badge: "TECH",
    desc: "Ciano tecnológico, fundo dark oceano e detalhes em azul elétrico futurista.",
    legend: "Ciano #06B6D4 • Oceano #060D18 • Sky Neon #38BDF8",
    primary: "#06B6D4",
    accent: "#38BDF8",
    bg: "#060D18",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#06B6D4",
    menuBg: "#0A1524",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#BAE6FD",
    menuIcon: "#06B6D4",
  },
  {
    id: "purple",
    name: "Roxo Cyberpunk",
    badge: "DESIGN",
    desc: "Violeta intenso neon, superfícies cósmicas e alto contraste criativo.",
    legend: "Violeta #8B5CF6 • Cósmico #0A0618 • Púrpura #A855F7",
    primary: "#8B5CF6",
    accent: "#A855F7",
    bg: "#0A0618",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#8B5CF6",
    menuBg: "#120A24",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#DDD6FE",
    menuIcon: "#8B5CF6",
  },
  {
    id: "gold",
    name: "Ouro Executivo / Âmbar",
    badge: "PREMIUM",
    desc: "Dourado nobre âmbar com fundo escuro quente e acabamento luxuoso.",
    legend: "Dourado #F59E0B • Âmbar Dark #0C0A06 • Ouro #FBBF24",
    primary: "#F59E0B",
    accent: "#FBBF24",
    bg: "#0C0A06",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#F59E0B",
    menuBg: "#171309",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#FDE68A",
    menuIcon: "#F59E0B",
  },
  {
    id: "crimson",
    name: "Vermelho Carmim / Rubi",
    badge: "ENERGIA",
    desc: "Vermelho carmim vibrante com alto impacto visual e elegância refinada.",
    legend: "Carmim #E11D48 • Rubi Dark #0F060A • Coral #FB7185",
    primary: "#E11D48",
    accent: "#FB7185",
    bg: "#0F060A",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#E11D48",
    menuBg: "#1A0A12",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#FECDD3",
    menuIcon: "#E11D48",
  },
  {
    id: "sapphire",
    name: "Azul Real / Safira",
    badge: "CORPORATIVO",
    desc: "Azul Safira corporativo moderno com presença sólida e confiável.",
    legend: "Azul Safira #2563EB • Marinho #060A14 • Royal #60A5FA",
    primary: "#2563EB",
    accent: "#60A5FA",
    bg: "#060A14",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#2563EB",
    menuBg: "#0C1220",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#BFDBFE",
    menuIcon: "#2563EB",
  },
  {
    id: "magenta",
    name: "Rosa Choque / Magenta",
    badge: "CRIATIVO",
    desc: "Magenta neon moderno para marcas inovadoras, dinâmicas e contemporâneas.",
    legend: "Magenta #D946EF • Dark Violet #0E0512 • Pink #F472B6",
    primary: "#D946EF",
    accent: "#F472B6",
    bg: "#0E0512",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#D946EF",
    menuBg: "#180920",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#F5D0FE",
    menuIcon: "#D946EF",
  },
  {
    id: "lime",
    name: "Verde Lima / Volt",
    badge: "PERFORMANCE",
    desc: "Verde lima energético de alto contraste para máxima visibilidade e agilidade.",
    legend: "Lima Volt #84CC16 • Musgo Dark #0A0E05 • Acento #A3E635",
    primary: "#84CC16",
    accent: "#A3E635",
    bg: "#0A0E05",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#84CC16",
    menuBg: "#121808",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#D9F99D",
    menuIcon: "#84CC16",
  },
  {
    id: "titanium",
    name: "Titânio / Monocromo Pro",
    badge: "MINIMALISTA",
    desc: "Titânio e grafite neutro para visual ultra clean, técnico e sofisticado.",
    legend: "Titânio #94A3B8 • Grafite Dark #0B0F19 • Platina #CBD5E1",
    primary: "#94A3B8",
    accent: "#CBD5E1",
    bg: "#0B0F19",
    title: "#FFFFFF",
    subtitle: "#E2E8F0",
    icon: "#94A3B8",
    menuBg: "#131B2E",
    menuTitle: "#FFFFFF",
    menuSubtitle: "#CBD5E1",
    menuIcon: "#94A3B8",
  },
];

// VALORES PADRÃO DO TEMA OFICIAL LARANJA COM ALTO CONTRASTE
export const DEFAULT_ORANGE_DARK = {
  primary: "#FE540B",
  accent: "#FF7A38",
  bg: "#0B0B0C",
  title: "#FFFFFF",
  subtitle: "#E2E8F0",
  icon: "#FE540B",
  button: "#FE540B",
  menu_primary: "#FE540B",
  menu_bg: "#131315",
  menu_title: "#FFFFFF",
  menu_subtitle: "#E2E8F0",
  menu_icon: "#FE540B",
  menu_button: "#FE540B",
};

export const ColorSettingsManager: React.FC<ColorSettingsManagerProps> = ({
  brandPrimary,
  setBrandPrimary,
  brandBg,
  setBrandBg,
  brandTitle,
  setBrandTitle,
  brandSubtitle,
  setBrandSubtitle,
  brandIcon,
  setBrandIcon,
  brandAccent,
  setBrandAccent,
  menuPrimary,
  setMenuPrimary,
  menuBg,
  setMenuBg,
  menuTitle,
  setMenuTitle,
  menuSubtitle,
  setMenuSubtitle,
  menuIcon,
  setMenuIcon,
  menuButton,
  setMenuButton,
  fontFamily,
  setFontFamily,
  setPreviewFont,
  updateDomColor
}) => {
  const [savedSuccess, setSavedSuccess] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<boolean>(false);

  // Estado reativo do ID do tema selecionado (atualiza a UI instantaneamente ao clicar)
  const [activeThemeId, setActiveThemeId] = useState<string>(() => {
    if (typeof localStorage !== "undefined") {
      const stored = localStorage.getItem("gm_selected_theme_id");
      if (stored) return stored;
      // Tenta inferir pelo brandPrimary
      const match = PRESET_THEMES.find(t => t.primary.toLowerCase() === brandPrimary?.toLowerCase());
      if (match) return match.id;
    }
    return "orange";
  });

  // Estado do tema em prévia por hover (passar o mouse)
  const [hoveredThemeId, setHoveredThemeId] = useState<string | null>(null);

  // Refs de controle para evitar perda de estado durante preview em tempo real (hover/drag)
  const activePresetRef = useRef<typeof PRESET_THEMES[0]>(
    PRESET_THEMES.find(t => t.id === activeThemeId) || PRESET_THEMES[0]
  );
  const isHoverPreviewingRef = useRef<boolean>(false);

  const currentConfigRef = useRef({
    primary: brandPrimary || DEFAULT_ORANGE_DARK.primary,
    accent: brandAccent || DEFAULT_ORANGE_DARK.accent,
    bg: brandBg || DEFAULT_ORANGE_DARK.bg,
    title: brandTitle || DEFAULT_ORANGE_DARK.title,
    subtitle: brandSubtitle || DEFAULT_ORANGE_DARK.subtitle,
    icon: brandIcon || DEFAULT_ORANGE_DARK.icon,
    button: brandPrimary || DEFAULT_ORANGE_DARK.primary,
    menu_primary: menuPrimary || DEFAULT_ORANGE_DARK.menu_primary,
    menu_bg: menuBg || DEFAULT_ORANGE_DARK.menu_bg,
    menu_title: menuTitle || DEFAULT_ORANGE_DARK.menu_title,
    menu_subtitle: menuSubtitle || DEFAULT_ORANGE_DARK.menu_subtitle,
    menu_icon: menuIcon || DEFAULT_ORANGE_DARK.menu_icon,
    menu_button: menuButton || DEFAULT_ORANGE_DARK.menu_button,
  });

  // Sincroniza o ref de configuração atual com as props quando não estiver em hover
  useEffect(() => {
    if (!isHoverPreviewingRef.current) {
      currentConfigRef.current = {
        primary: brandPrimary || currentConfigRef.current.primary,
        accent: brandAccent || currentConfigRef.current.accent,
        bg: brandBg || currentConfigRef.current.bg,
        title: brandTitle || currentConfigRef.current.title,
        subtitle: brandSubtitle || currentConfigRef.current.subtitle,
        icon: brandIcon || currentConfigRef.current.icon,
        button: brandPrimary || currentConfigRef.current.button,
        menu_primary: menuPrimary || currentConfigRef.current.menu_primary,
        menu_bg: menuBg || currentConfigRef.current.menu_bg,
        menu_title: menuTitle || currentConfigRef.current.menu_title,
        menu_subtitle: menuSubtitle || currentConfigRef.current.menu_subtitle,
        menu_icon: menuIcon || currentConfigRef.current.menu_icon,
        menu_button: menuButton || currentConfigRef.current.menu_button,
      };
    }
  }, [
    brandPrimary,
    brandAccent,
    brandBg,
    brandTitle,
    brandSubtitle,
    brandIcon,
    menuPrimary,
    menuBg,
    menuTitle,
    menuSubtitle,
    menuIcon,
    menuButton
  ]);

  // Estado do Modal de Ajuste com Barra de Espectro
  const [spectrumModal, setSpectrumModal] = useState<{
    isOpen: boolean;
    initialColor: string;
    title: string;
    subtitle: string;
    themeId?: string;
    field?: string;
  }>({
    isOpen: false,
    initialColor: "#FF7B17",
    title: "Ajustar Matiz",
    subtitle: "Arraste a barra de espectro para alterar a matiz em tempo real.",
  });

  // Função auxiliar de aplicação imediata direta no DOM de todas as variáveis
  const applyAllCssVariables = (colors: {
    primary: string;
    accent: string;
    bg: string;
    title: string;
    subtitle: string;
    icon: string;
    button: string;
    menu_primary: string;
    menu_bg: string;
    menu_title: string;
    menu_subtitle: string;
    menu_icon: string;
    menu_button: string;
  }) => {
    const root = document.documentElement;
    const body = document.body;

    const setVar = (name: string, val: string) => {
      root.style.setProperty(name, val);
      if (body) body.style.setProperty(name, val);
    };

    const isLightMode =
      root.classList.contains("light") ||
      root.getAttribute("data-theme") === "light";

    setVar("--gm-primary", colors.primary);
    setVar("--primary", colors.primary);
    setVar("--brand-primary", colors.primary);

    const rgbPrimary = hexToRgb(colors.primary);
    if (rgbPrimary) {
      setVar("--gm-primary-rgb", `${rgbPrimary.r}, ${rgbPrimary.g}, ${rgbPrimary.b}`);
      setVar("--color-ember-halo", `rgba(${rgbPrimary.r}, ${rgbPrimary.g}, ${rgbPrimary.b}, 0.24)`);
    }
    setVar("--gm-primary-foreground", getContrastColor(colors.primary));

    setVar("--gm-accent", colors.accent);
    setVar("--brand-accent", colors.accent);
    const rgbAccent = hexToRgb(colors.accent);
    if (rgbAccent) {
      setVar("--gm-accent-rgb", `${rgbAccent.r}, ${rgbAccent.g}, ${rgbAccent.b}`);
    }

    setVar("--gm-icon", colors.icon);
    setVar("--gm-button", colors.button);
    setVar("--gm-menu-primary", colors.menu_primary);
    setVar("--gm-menu-icon", colors.menu_icon);
    setVar("--gm-menu-button", colors.menu_button);

    setVar("--gm-btn-bg", colors.primary);
    setVar("--gm-btn-border", colors.primary);
    setVar("--gm-btn-icon", colors.primary);
    setVar("--color-accent", colors.primary);
    setVar("--color-ember", colors.primary);
    setVar("--color-spark", colors.accent || colors.primary);

    if (!isLightMode) {
      setVar("--gm-bg", colors.bg);
      setVar("--bg", colors.bg);
      setVar("--brand-bg", colors.bg);
      setVar("--gm-title", colors.title);
      setVar("--text", colors.title);
      setVar("--gm-subtitle", colors.subtitle);
      setVar("--text-secondary", colors.subtitle);
      setVar("--gm-menu-bg", colors.menu_bg);
      setVar("--gm-menu-title", colors.menu_title);
      setVar("--gm-menu-subtitle", colors.menu_subtitle);

      if (!isHoverPreviewingRef.current) {
        const safeThemeBg = colors.bg || "#0B0B0C";
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) {
          metaTheme.setAttribute("content", safeThemeBg);
        }
        document.documentElement.style.backgroundColor = safeThemeBg;
        if (document.body) {
          document.body.style.backgroundColor = safeThemeBg;
        }
      }
    }

    // Dispara evento global de sincronização
    try {
      window.dispatchEvent(new CustomEvent("gm_theme_updated", { detail: colors }));
    } catch (e) {}
  };

  // Prévia instantânea ao passar o mouse ou arrastar por cima do tema (hover/drag)
  const handlePreviewThemeHover = (preset: typeof PRESET_THEMES[0]) => {
    isHoverPreviewingRef.current = true;
    setHoveredThemeId(preset.id);
    const previewConfig = {
      primary: preset.primary,
      accent: preset.accent,
      bg: preset.bg,
      title: preset.title,
      subtitle: preset.subtitle,
      icon: preset.icon,
      button: preset.primary,
      menu_primary: preset.primary,
      menu_bg: preset.menuBg,
      menu_title: preset.menuTitle,
      menu_subtitle: preset.menuSubtitle,
      menu_icon: preset.menuIcon,
      menu_button: preset.primary,
    };
    applyAllCssVariables(previewConfig);
  };

  // Restaura o tema ativo quando o mouse sai do card (leave), caso não tenha clicado
  const handleRevertThemePreview = () => {
    if (!isHoverPreviewingRef.current) return;
    isHoverPreviewingRef.current = false;
    setHoveredThemeId(null);
    applyAllCssVariables(currentConfigRef.current);
  };

  // Reseta todas as cores para o Padrão Tema Laranja Oficial (modo prévia)
  const resetToDefaultOrange = () => {
    isHoverPreviewingRef.current = false;
    setActiveThemeId("orange");
    setHoveredThemeId(null);
    activePresetRef.current = PRESET_THEMES[0];

    currentConfigRef.current = { ...DEFAULT_ORANGE_DARK };

    setBrandPrimary(DEFAULT_ORANGE_DARK.primary);
    setBrandBg(DEFAULT_ORANGE_DARK.bg);
    setBrandTitle(DEFAULT_ORANGE_DARK.title);
    setBrandSubtitle(DEFAULT_ORANGE_DARK.subtitle);
    setBrandIcon(DEFAULT_ORANGE_DARK.icon);
    setBrandAccent(DEFAULT_ORANGE_DARK.accent);

    setMenuPrimary(DEFAULT_ORANGE_DARK.menu_primary);
    setMenuBg(DEFAULT_ORANGE_DARK.menu_bg);
    setMenuTitle(DEFAULT_ORANGE_DARK.menu_title);
    setMenuSubtitle(DEFAULT_ORANGE_DARK.menu_subtitle);
    setMenuIcon(DEFAULT_ORANGE_DARK.menu_icon);
    setMenuButton(DEFAULT_ORANGE_DARK.menu_button);

    applyAllCssVariables(DEFAULT_ORANGE_DARK);

    setResetSuccess(true);
    setTimeout(() => setResetSuccess(false), 3000);
  };

  // Aplica um tema pré-definido em tempo real como PRÉVIA (sem persistir até clicar em Salvar)
  const applyPresetTheme = (preset: typeof PRESET_THEMES[0]) => {
    isHoverPreviewingRef.current = false;
    activePresetRef.current = preset;
    setActiveThemeId(preset.id);
    setHoveredThemeId(null);

    const currentConfig = {
      primary: preset.primary,
      accent: preset.accent,
      bg: preset.bg,
      title: preset.title,
      subtitle: preset.subtitle,
      icon: preset.icon,
      button: preset.primary,
      menu_primary: preset.primary,
      menu_bg: preset.menuBg,
      menu_title: preset.menuTitle,
      menu_subtitle: preset.menuSubtitle,
      menu_icon: preset.menuIcon,
      menu_button: preset.primary,
    };
    currentConfigRef.current = currentConfig;

    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem("gm_selected_theme_id", preset.id);
        localStorage.setItem("gm_colors_dark", JSON.stringify(currentConfig));
        const tid = localStorage.getItem("tenant_id");
        if (tid) {
          localStorage.setItem(`gm_colors_dark_${tid}`, JSON.stringify(currentConfig));
        }
      } catch {}
    }

    setBrandPrimary(preset.primary);
    setBrandBg(preset.bg);
    setBrandTitle(preset.title);
    setBrandSubtitle(preset.subtitle);
    setBrandIcon(preset.icon);
    setBrandAccent(preset.accent);

    setMenuPrimary(preset.primary);
    setMenuBg(preset.menuBg);
    setMenuTitle(preset.menuTitle);
    setMenuSubtitle(preset.menuSubtitle);
    setMenuIcon(preset.menuIcon);
    setMenuButton(preset.primary);

    applyAllCssVariables(currentConfig);

    updateDomColor?.("brand_primary", preset.primary);
    updateDomColor?.("brand_accent", preset.accent);
    updateDomColor?.("brand_bg", preset.bg);
    updateDomColor?.("brand_title", preset.title);
    updateDomColor?.("brand_subtitle", preset.subtitle);
    updateDomColor?.("brand_icon", preset.icon);
    updateDomColor?.("menu_bg", preset.menuBg);
    updateDomColor?.("menu_icon", preset.menuIcon);
    updateDomColor?.("menu_title", preset.menuTitle);
    updateDomColor?.("menu_subtitle", preset.menuSubtitle);

    setSavedSuccess(preset.name);
    setTimeout(() => setSavedSuccess(null), 3500);
  };

  // Aplica cor do Modal de Espectro
  const handleApplySpectrumColor = (newHex: string) => {
    isHoverPreviewingRef.current = false;
    if (spectrumModal.field) {
      const field = spectrumModal.field;
      if (field === "brandPrimary") {
        setBrandPrimary(newHex);
        updateDomColor?.("brand_primary", newHex);
        currentConfigRef.current.primary = newHex;
        currentConfigRef.current.button = newHex;
        applyAllCssVariables(currentConfigRef.current);
      } else if (field === "brandAccent") {
        setBrandAccent(newHex);
        updateDomColor?.("brand_accent", newHex);
        currentConfigRef.current.accent = newHex;
        applyAllCssVariables(currentConfigRef.current);
      } else if (field === "brandBg") {
        setBrandBg(newHex);
        updateDomColor?.("brand_bg", newHex);
        currentConfigRef.current.bg = newHex;
        applyAllCssVariables(currentConfigRef.current);
      } else if (field === "menuBg") {
        setMenuBg(newHex);
        updateDomColor?.("menu_bg", newHex);
        currentConfigRef.current.menu_bg = newHex;
        applyAllCssVariables(currentConfigRef.current);
      } else if (field === "brandIcon") {
        setBrandIcon(newHex);
        updateDomColor?.("brand_icon", newHex);
        currentConfigRef.current.icon = newHex;
        applyAllCssVariables(currentConfigRef.current);
      } else if (field === "menuIcon") {
        setMenuIcon(newHex);
        updateDomColor?.("menu_icon", newHex);
        currentConfigRef.current.menu_icon = newHex;
        applyAllCssVariables(currentConfigRef.current);
      } else if (field === "brandTitle") {
        setBrandTitle(newHex);
        updateDomColor?.("brand_title", newHex);
        currentConfigRef.current.title = newHex;
        applyAllCssVariables(currentConfigRef.current);
      } else if (field === "brandSubtitle") {
        setBrandSubtitle(newHex);
        updateDomColor?.("brand_subtitle", newHex);
        currentConfigRef.current.subtitle = newHex;
        applyAllCssVariables(currentConfigRef.current);
      }
    } else {
      setBrandPrimary(newHex);
      setBrandAccent(newHex);
      setMenuPrimary(newHex);
      setMenuButton(newHex);
      setBrandIcon(newHex);
      setMenuIcon(newHex);

      updateDomColor?.("brand_primary", newHex);
      updateDomColor?.("brand_accent", newHex);
      updateDomColor?.("brand_icon", newHex);
      updateDomColor?.("menu_icon", newHex);
      updateDomColor?.("menu_primary", newHex);
      updateDomColor?.("menu_button", newHex);

      const currentConfig = {
        primary: newHex,
        accent: newHex,
        bg: brandBg || activeTheme.bg,
        title: brandTitle || activeTheme.title,
        subtitle: brandSubtitle || activeTheme.subtitle,
        icon: newHex,
        button: newHex,
        menu_primary: newHex,
        menu_bg: menuBg || activeTheme.menuBg,
        menu_title: menuTitle || activeTheme.menuTitle,
        menu_subtitle: menuSubtitle || activeTheme.menuSubtitle,
        menu_icon: newHex,
        menu_button: newHex,
      };
      currentConfigRef.current = currentConfig;
      applyAllCssVariables(currentConfig);
      setSavedSuccess(`Matiz Personalizada (${newHex})`);
      setTimeout(() => setSavedSuccess(null), 3500);
    }
  };

  const activeTheme = PRESET_THEMES.find(t => t.id === activeThemeId) || PRESET_THEMES[0];
  const currentDisplayTheme = hoveredThemeId 
    ? (PRESET_THEMES.find(t => t.id === hoveredThemeId) || activeTheme) 
    : activeTheme;

  const activeAccentHex = brandPrimary || activeTheme.primary;
  const activeAccentContrast = getContrastColor(activeAccentHex);

  return (
    <div className="w-full space-y-6 animate-in fade-in duration-200">

      {/* BARRA SUPERIOR DE CONTROLE DE TEMAS */}
      <div className="gm-settings-subcard p-5 sm:p-6 rounded-[20px] border border-white/[0.08] bg-[#16171E] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <div
            className="w-12 h-12 rounded-[16px] flex items-center justify-center shrink-0 transition-colors duration-200"
            style={{
              backgroundColor: activeAccentHex,
              color: activeAccentContrast,
            }}
          >
            <Palette className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[16px] sm:text-[17px] font-bold tracking-[-0.02em] text-[#F8FAFC] leading-tight">
              Temas Globais de Cores
            </h3>
            <p className="text-[13px] text-[#94A3B8] mt-1 leading-relaxed">
              Escolha uma paleta abaixo para adaptar menus, botões, ícones e telas em tempo real.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setSpectrumModal({
              isOpen: true,
              initialColor: activeAccentHex,
              title: "Ajustar Matiz do Tema",
              subtitle: "Arraste a barra de espectro para mudar o tom de cor principal do tema em tempo real.",
            })}
            className="gm-settings-pill-btn flex-1 sm:flex-none h-10 px-4 rounded-full bg-[#1E202B] hover:bg-[#272A38] border border-white/[0.1] text-[#F8FAFC] text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            title="Abrir barra de espectro de matiz"
          >
            <Sliders size={14} style={{ color: activeAccentHex }} />
            <span>Ajustar Matiz</span>
          </button>

          <button
            type="button"
            onClick={resetToDefaultOrange}
            className="gm-settings-pill-btn flex-1 sm:flex-none h-10 px-4 rounded-full bg-[#1E202B] hover:bg-[#272A38] border border-white/[0.1] text-[#CBD5E1] hover:text-white text-[13px] font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            title="Restaurar padrão Laranja Oficial"
          >
            <RotateCcw size={14} />
            <span>Restaurar Padrão</span>
          </button>
        </div>
      </div>

      {/* AVISO DE PRÉVIA HARMONIZADO COM A COR DO TEMA ATIVO */}
      {savedSuccess && (
        <div
          className="gm-settings-notice px-4 py-3.5 rounded-[16px] border text-[13px] font-semibold flex items-center justify-center gap-2.5 text-center animate-in fade-in duration-150"
          style={{
            backgroundColor: `${activeAccentHex}14`,
            borderColor: `${activeAccentHex}45`,
            color: activeAccentHex,
          }}
        >
          <CheckCircle2 size={16} className="shrink-0" />
          <span>
            Prévia em tempo real: tema &ldquo;{savedSuccess}&rdquo; aplicado. Clique em &ldquo;Salvar alterações&rdquo; para gravar em definitivo.
          </span>
        </div>
      )}

      {resetSuccess && (
        <div
          className="gm-settings-notice px-4 py-3.5 rounded-[16px] border text-[13px] font-semibold flex items-center justify-center gap-2.5 text-center animate-in fade-in duration-150"
          style={{
            backgroundColor: "rgba(254, 84, 11, 0.12)",
            borderColor: "rgba(254, 84, 11, 0.35)",
            color: "#FE540B",
          }}
        >
          <RotateCcw size={16} className="shrink-0" />
          <span>
            Prévia redefinida para Laranja CardDigital. Clique em &ldquo;Salvar alterações&rdquo; para confirmar.
          </span>
        </div>
      )}

      {/* SEÇÃO PRINCIPAL: 10 PALETAS HARMONIZADAS */}
      <div className="gm-settings-subcard p-5 sm:p-6 rounded-[20px] border border-white/[0.08] bg-[#16171E] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
          <div>
            <h2 className="text-[16px] sm:text-[17px] font-bold tracking-[-0.02em] text-[#F8FAFC] flex items-center gap-2">
              <Palette className="w-4 h-4 shrink-0" style={{ color: activeAccentHex }} />
              <span>Paletas do Aplicativo</span>
            </h2>
            <p className="text-[13px] text-[#94A3B8] mt-1">
              Escolha um tema para aplicar em todo o sistema.
            </p>
          </div>

          <div
            className="gm-settings-active-pill inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-[12.5px] font-semibold self-start sm:self-auto bg-[#101117]"
            style={{ borderColor: `${currentDisplayTheme.primary}55` }}
          >
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: currentDisplayTheme.primary }}
            />
            <span className="text-[#94A3B8]">
              {hoveredThemeId ? "Prévia:" : "Tema ativo:"}
            </span>
            <span
              className="font-bold"
              style={{ color: currentDisplayTheme.primary }}
            >
              {currentDisplayTheme.name}
            </span>
          </div>
        </div>

        {/* GRID LIMPO DOS 10 TEMAS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {PRESET_THEMES.map((preset) => {
            const isSelected = activeThemeId === preset.id;
            const isHovered = hoveredThemeId === preset.id;
            const checkContrast = getContrastColor(preset.primary);
            return (
              <div
                key={preset.id}
                onClick={() => applyPresetTheme(preset)}
                onMouseEnter={() => handlePreviewThemeHover(preset)}
                onMouseMove={() => {
                  if (hoveredThemeId !== preset.id) {
                    handlePreviewThemeHover(preset);
                  }
                }}
                onPointerEnter={() => handlePreviewThemeHover(preset)}
                onTouchStart={() => handlePreviewThemeHover(preset)}
                onMouseLeave={handleRevertThemePreview}
                data-selected={isSelected ? "true" : "false"}
                className={`gm-theme-preset-card p-4 rounded-[18px] border transition-all duration-150 cursor-pointer flex flex-col justify-between gap-3.5 text-left relative group ${
                  isSelected
                    ? "bg-[#111218]"
                    : isHovered
                    ? "bg-[#1A1C26]"
                    : "bg-[#111218] hover:bg-[#171923]"
                }`}
                style={{
                  borderColor: isSelected
                    ? preset.primary
                    : isHovered
                    ? `${preset.primary}85`
                    : "rgba(255, 255, 255, 0.08)",
                  boxShadow: isSelected ? `0 0 0 1px ${preset.primary}40` : undefined,
                }}
              >
                {/* Topo: Bolinhas de cor + categoria discreta + check circular */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                      style={{ backgroundColor: preset.primary }}
                      title={`Primária: ${preset.primary}`}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0"
                      style={{ backgroundColor: preset.accent }}
                      title={`Acento: ${preset.accent}`}
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0"
                      style={{ backgroundColor: preset.bg }}
                      title={`Fundo: ${preset.bg}`}
                    />
                  </div>

                  {isSelected ? (
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                      style={{ backgroundColor: preset.primary, color: checkContrast }}
                      title="Tema ativo"
                    >
                      <Check size={13} strokeWidth={3} />
                    </span>
                  ) : isHovered ? (
                    <span
                      className="px-2 py-0.5 rounded-full text-[10.5px] font-bold"
                      style={{ backgroundColor: preset.primary, color: checkContrast }}
                    >
                      Prévia
                    </span>
                  ) : (
                    <span className="gm-theme-category text-[11px] font-semibold text-[#94A3B8] truncate">
                      {preset.badge.charAt(0) + preset.badge.slice(1).toLowerCase()}
                    </span>
                  )}
                </div>

                {/* Nome + Faixa Sólida em 3 Blocos (Sem Degradê) */}
                <div className="space-y-2.5">
                  <h3 className="gm-theme-name text-[14px] font-bold tracking-[-0.015em] text-[#F8FAFC] leading-snug truncate">
                    {preset.name}
                  </h3>
                  <div className="w-full h-2 rounded-full overflow-hidden flex bg-white/[0.06]">
                    <span className="h-full" style={{ width: "56%", backgroundColor: preset.primary }} />
                    <span className="h-full" style={{ width: "26%", backgroundColor: preset.accent }} />
                    <span className="h-full" style={{ width: "18%", backgroundColor: preset.menuBg }} />
                  </div>
                </div>

                {/* Rodapé Compacto: HEX tabular + Botão Ajustar Pill */}
                <div className="pt-2.5 border-t border-white/[0.07] flex items-center justify-between gap-2">
                  <span className="gm-theme-hex text-[11.5px] font-mono font-semibold text-[#94A3B8] tabular-nums tracking-wide">
                    {preset.primary}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      applyPresetTheme(preset);
                      setSpectrumModal({
                        isOpen: true,
                        initialColor: preset.primary,
                        title: `Ajustar: ${preset.name}`,
                        subtitle: "Arraste a barra de espectro para personalizar a paleta deste tema.",
                        themeId: preset.id,
                      });
                    }}
                    className="gm-theme-adjust-btn px-3 py-1.5 rounded-full bg-[#1E202B] hover:bg-[#2A2D3D] text-[#F8FAFC] font-semibold text-[11.5px] inline-flex items-center gap-1.5 border border-white/[0.1] transition-colors cursor-pointer whitespace-nowrap"
                    title="Ajustar com espectro"
                  >
                    <Sliders size={11.5} style={{ color: preset.primary }} />
                    <span>Ajustar</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* PALETA E AMOSTRAS ATIVAS */}
      <div className="gm-settings-subcard p-5 sm:p-6 rounded-[20px] border border-white/[0.08] bg-[#16171E] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-[16px] sm:text-[17px] font-bold tracking-[-0.02em] text-[#F8FAFC] flex items-center gap-2">
              <Layers className="w-4 h-4 shrink-0" style={{ color: activeAccentHex }} />
              <span>Paleta e Amostras Ativas</span>
            </h3>
            <p className="text-[13px] text-[#94A3B8] mt-1">
              Clique em qualquer amostra para refinar a cor individualmente no seletor de espectro.
            </p>
          </div>
          <span
            className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1 rounded-full border self-start sm:self-auto tabular-nums whitespace-nowrap"
            style={{
              backgroundColor: `${activeAccentHex}14`,
              color: activeAccentHex,
              borderColor: `${activeAccentHex}40`,
            }}
          >
            8 cores sincronizadas
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
          {[
            { name: "Canvas / Fundo", hex: hoveredThemeId ? currentDisplayTheme.bg : (brandBg || activeTheme.bg), desc: "Fundo Geral", field: "brandBg" },
            { name: "Menu Surface", hex: hoveredThemeId ? currentDisplayTheme.menuBg : (menuBg || activeTheme.menuBg), desc: "Fundo Sidebar", field: "menuBg" },
            { name: "Primária / Botões", hex: hoveredThemeId ? currentDisplayTheme.primary : (brandPrimary || activeTheme.primary), desc: "Ação Principal", field: "brandPrimary" },
            { name: "Destaque / Accent", hex: hoveredThemeId ? currentDisplayTheme.accent : (brandAccent || activeTheme.accent), desc: "Realce & Alertas", field: "brandAccent" },
            { name: "Ícones App", hex: hoveredThemeId ? currentDisplayTheme.icon : (brandIcon || brandPrimary || activeTheme.primary), desc: "Ícones do Sistema", field: "brandIcon" },
            { name: "Ícones Menu", hex: hoveredThemeId ? currentDisplayTheme.icon : (menuIcon || menuPrimary || activeTheme.primary), desc: "Ícones da Sidebar", field: "menuIcon" },
            { name: "Títulos (Display)", hex: hoveredThemeId ? currentDisplayTheme.title : (brandTitle || activeTheme.title), desc: "Tipografia H1, H2", field: "brandTitle" },
            { name: "Subtítulos / Muted", hex: hoveredThemeId ? currentDisplayTheme.subtitle : (brandSubtitle || activeTheme.subtitle), desc: "Textos Secundários", field: "brandSubtitle" },
          ].map((item) => (
            <div
              key={item.name}
              onClick={() => setSpectrumModal({
                isOpen: true,
                initialColor: item.hex,
                title: `Ajustar Cor: ${item.name}`,
                subtitle: "Arraste a barra de espectro para escolher a cor desejada.",
                field: item.field,
              })}
              className="gm-swatch-card rounded-[16px] border border-white/[0.08] overflow-hidden transition-all duration-150 flex flex-col relative group hover:border-[var(--gm-primary)] cursor-pointer bg-[#111218]"
              title="Clique para ajustar com a barra de espectro"
            >
              <div
                className="h-18 sm:h-20 w-full transition-colors duration-150 relative flex items-center justify-center"
                style={{ backgroundColor: item.hex }}
              >
                {(item.hex.toUpperCase() === "#F2F2F3" || item.hex.toUpperCase() === "#FFFFFF") && (
                  <div className="absolute inset-0 border-b border-slate-300/40 pointer-events-none" />
                )}
                <div className="opacity-0 group-hover:opacity-100 transition-opacity bg-[#0B0B0C]/85 px-3 py-1 rounded-full text-[11.5px] font-semibold text-white inline-flex items-center gap-1.5">
                  <Palette size={12} />
                  <span>Ajustar</span>
                </div>
              </div>

              <div className="gm-swatch-meta p-3.5 border-t border-white/[0.07] flex flex-col justify-center bg-[#111218]">
                <h4 className="text-[13px] font-bold text-[#F8FAFC] leading-tight truncate">
                  {item.name}
                </h4>
                <p className="text-[11.5px] font-mono font-semibold text-[#94A3B8] uppercase mt-0.5 tracking-wider tabular-nums">
                  {item.hex}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* TIPOGRAFIA PRINCIPAL */}
      <div className="gm-settings-subcard p-5 sm:p-6 rounded-[20px] border border-white/[0.08] bg-[#16171E] space-y-4">
        <div>
          <h3 className="text-[16px] sm:text-[17px] font-bold tracking-[-0.02em] text-[#F8FAFC] flex items-center gap-2">
            <Type className="w-4 h-4 shrink-0" style={{ color: activeAccentHex }} />
            <span>Tipografia Principal</span>
          </h3>
          <p className="text-[13px] text-[#94A3B8] mt-1">
            Passe o mouse para pré-visualizar e clique para aplicar a fonte padrão em todo o aplicativo.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {[
            "Inter",
            "Space Grotesk",
            "Roboto",
            "Montserrat",
            "Open Sans",
            "Raleway",
            "Funnel Display",
            "Plus Jakarta Sans",
            "Hubot Sans",
            "Poppins"
          ].map((font) => {
            const isActive = fontFamily === font;
            return (
              <button
                key={font}
                type="button"
                data-selected={isActive ? "true" : "false"}
                onClick={() => setFontFamily(font)}
                onMouseEnter={() => setPreviewFont(font)}
                onMouseLeave={() => setPreviewFont(null)}
                onTouchStart={() => setPreviewFont(font)}
                onTouchEnd={() => setPreviewFont(null)}
                className={`gm-font-card flex items-center justify-between gap-2 px-3.5 py-3 rounded-[14px] border transition-all cursor-pointer ${
                  isActive
                    ? "border-[var(--gm-primary)] bg-[var(--gm-primary)]/12 text-[var(--gm-primary)] font-bold"
                    : "border-white/[0.08] hover:border-white/[0.18] text-[#E2E8F0] bg-[#111218] hover:bg-[#191B24]"
                }`}
                style={{ fontFamily: font }}
              >
                <span className="text-[13px] font-semibold truncate">{font}</span>
                <span className="text-[12px] opacity-65 shrink-0">Aa</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* MODAL DE ESPECTRO INTERATIVO PARA TEMAS E CORES */}
      <ColorSpectrumModal
        isOpen={spectrumModal.isOpen}
        onClose={() => setSpectrumModal(prev => ({ ...prev, isOpen: false }))}
        initialColor={spectrumModal.initialColor}
        title={spectrumModal.title}
        subtitle={spectrumModal.subtitle}
        onPreview={handleApplySpectrumColor}
        onApply={handleApplySpectrumColor}
      />

    </div>
  );
};
