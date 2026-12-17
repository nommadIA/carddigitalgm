
// components/ui/Layout.tsx
import { WhatsAppIcon } from "./WhatsAppIcon";
import { WhatsAppSelectorModal } from "./WhatsAppSelectorModal";
import { openWhatsapp } from "../../services/whatsApp";
import PWAInstallButton from "./PWAInstallButton";
import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutGrid,
  FileText,
  Users,
  Receipt,
  ShoppingCart,
  Wallet,
  Settings,
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
  ChevronUp,
  ChevronDown,
  StickyNote,
  Bell,
  MessageSquare,
  Clock,
  Check,
  Smartphone,
  ShieldCheck,
  RefreshCw,
  Volume2,
  VolumeX,
  Crown,
  Radio,
  Lock,
  Search,
  Plus,
  Home,
  Layers,
  Sun,
  Moon,
  AlarmClock,
  BellRing,
  ClipboardList,
  CheckCircle2,
} from "lucide-react";
import {
  playNotificationSound,
  isUiSoundMuted,
  setUiSoundMuted,
  playUiSound,
} from "../../lib/audio";
import {
  isEffectActiveFor,
  getEffectFor,
  getEffectStrength,
  readBgEffectConfig,
  applyBgEffectToRoot,
  BgEffectConfig,
} from "../../lib/backgroundEffects";
import { useAuth } from "../../store/AuthContext";

function stripLeadingNotifEmoji(text: string): string {
  if (!text) return "";
  return text
    .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\u20E3\uFFFD\s]+/u, "")
    .trim() || text.trim();
}

type NotifGlassTone = "primary" | "amber" | "emerald" | "sky";

function resolveNotificationVisual(noti: {
  title?: string;
  message?: string;
  type?: string;
}): {
  Icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  tone: NotifGlassTone;
} {
  const hay = `${noti.title || ""} ${noti.message || ""}`.toLowerCase();

  if (hay.includes("alarme") || hay.includes("lembrete") || hay.includes("crítico") || hay.includes("prazo")) {
    return { Icon: AlarmClock, tone: "primary" };
  }
  if (hay.includes("produção") || hay.includes("orçamento") || hay.includes("orcamento") || hay.includes("proposta")) {
    return { Icon: ClipboardList, tone: "amber" };
  }
  if (hay.includes("pix") || hay.includes("pagamento") || hay.includes("fatura") || hay.includes("receb")) {
    return { Icon: Wallet, tone: "emerald" };
  }
  if (hay.includes("plano") || hay.includes("assinatura") || hay.includes("libera") || hay.includes("upgrade")) {
    return { Icon: Crown, tone: "amber" };
  }
  if (hay.includes("confirmad") || hay.includes("sucesso") || hay.includes("conclu")) {
    return { Icon: CheckCircle2, tone: "emerald" };
  }
  if (noti.type === "direct" || hay.includes("mensagem") || hay.includes("aviso")) {
    return { Icon: MessageSquare, tone: "sky" };
  }
  if (noti.type === "update" || hay.includes("atualiza") || hay.includes("sincron")) {
    return { Icon: RefreshCw, tone: "amber" };
  }
  if (hay.includes("teste") || hay.includes("servidor") || hay.includes("push") || hay.includes("carddigital")) {
    return { Icon: BellRing, tone: "primary" };
  }
  return { Icon: Bell, tone: "primary" };
}
import { useOfficialBranding } from "../../store/OfficialBrandingContext";
import { DEFAULT_OFFICIAL_APP_LOGO, isRenderableLogoUrl } from "../../lib/officialBranding";
import { initRealLiquidGlassEngine, createSymbiosisController, SymbiosisController } from "../../lib/liquidGlassEngine";
import { fetchSettingsSupabase, applySettingsToDOM, applyBackgroundToDOM, readSettingsLocal, DEFAULT_SETTINGS, invalidateSettingsMemoryCache } from "../../lib/settings";
import { initSyncHub, getSavedNotifications } from "../../lib/syncHub";
import { preloadRoute, lazyWithRetry } from "../../lib/routePreloader";
import AlarmToast from "./AlarmToast";
import SmartphonePermissionModal from "./SmartphonePermissionModal";
import OfficialFooterBar from "./OfficialFooterBar";
import { ToastHost } from "./Toast";
import BottomNav from "./BottomNav";
import { usePlanAccess } from "../../hooks/usePlanAccess";
import { FeatureKey } from "../../lib/subscriptionPlans";

const AppTutorial = lazyWithRetry(() => import("./AppTutorial"));
const SmartSearchModal = lazyWithRetry(() => import("./SmartSearchModal"));
const NotificationCheckinModal = lazyWithRetry(() => import("../notifications/NotificationCheckinModal"));

const DEFAULT_NOTIFICATIONS = [
  {
    id: "n1",
    title: "Novo Orçamento Aprovado",
    message: "O cliente Bolhas Lavanderia visualizou e aprovou o layout enviado. O status foi atualizado para Fazendo.",
    time: "Há 10 min",
    read: false,
    type: "direct"
  },
  {
    id: "n2",
    title: "Controles de Som & Mute",
    message: "Novidade: Adicionado botão 'Silenciar Som' para silenciar/ativar instantaneamente todos os toques de alerta nas configurações.",
    time: "Há 1 hora",
    read: false,
    type: "update"
  },
  {
    id: "n3",
    title: "Alerta de Lembrete Diário",
    message: "Seu lembrete programado de conferência de notas das 10:26 disparou com sucesso.",
    time: "Há 2 horas",
    read: false,
    type: "alert"
  },
  {
    id: "n4",
    title: "WhatsApp Conectado",
    message: "O canal de atendimento via WhatsApp foi sincronizado e o suporte instantâneo está pronto.",
    time: "Há 4 horas",
    read: true,
    type: "direct"
  },
  {
    id: "n5",
    title: "Layout Mobile Alinhado",
    message: "Os cabeçalhos de configurações no smartphone começam sempre abaixo do logo, garantindo posicionamento perfeito.",
    time: "Há 1 dia",
    read: true,
    type: "update"
  },
  {
    id: "n6",
    title: "Dots do Carrossel Style",
    message: "O passador de abas mobile agora é composto por uma linda cápsula escura fosca com as bolinhas indicatórias flutuantes estilo Glassmorphic.",
    time: "Há 2 dias",
    read: true,
    type: "update"
  }
];
import { useSwipeNav } from "../../hooks/useSwipeNav";
import { pushToast } from "../../store/toast";

export default function Layout({ children }: { children?: React.ReactNode }) {
  const { signOut, tenantId, user } = useAuth();
  const { subscription, isSuperAdmin, isExpired, canAccess } = usePlanAccess();
  const navigate = useNavigate();
  const location = useLocation();

  const sidebarRef = useRef<HTMLElement | null>(null);
  const gsbNavRef = useRef<HTMLDivElement | null>(null);
  const gsbHlRef = useRef<HTMLDivElement | null>(null);
  const canScrollUpRef = useRef(false);
  const canScrollDownRef = useRef(false);
  const mobileScrollCompactRef = useRef(false);
  const lastScrollYRef = useRef(0);
  const lastScrollTargetRef = useRef<EventTarget | null>(null);
  const [mobileScrollCompact, setMobileScrollCompact] = useState(false);
  const [showSmartSearch, setShowSmartSearch] = useState(false);
  const [sidebarMsgsOpen, setSidebarMsgsOpen] = useState(false);
  const [modulesOpen, setModulesOpen] = useState(true);
  const [gsbTip, setGsbTip] = useState<{ text: string; x: number; y: number; visible: boolean }>({
    text: "",
    x: 0,
    y: 0,
    visible: false,
  });

  const setCompactSafe = (next: boolean) => {
    if (mobileScrollCompactRef.current !== next) {
      mobileScrollCompactRef.current = next;
      setMobileScrollCompact(next);
    }
  };

  const EXPANDED_SIDEBAR_WIDTH = 342;
  const COLLAPSED_SIDEBAR_WIDTH = 124;

  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("gm.sidebar") === "1");
  const sidebarWidth = collapsed ? COLLAPSED_SIDEBAR_WIDTH : EXPANDED_SIDEBAR_WIDTH;

  const gsbSymbRef = useRef<SymbiosisController | null>(null);
  const gsbSymbInitializedRef = useRef(false);

  // Motor Óptico Real Liquid Glass (#liquid-refraction) com pulso turbulento na rolagem
  useEffect(() => {
    return initRealLiquidGlassEngine();
  }, []);

  // Controlador de Simbiose vertical na barra lateral desktop
  useEffect(() => {
    const navEl = gsbNavRef.current;
    if (!navEl) return;
    const ctrl = createSymbiosisController(navEl, "y");
    gsbSymbRef.current = ctrl;
    gsbSymbInitializedRef.current = false;

    const syncNoAnim = () => {
      const activeEl = navEl.querySelector<HTMLElement>(".gm-gsb-item.on");
      ctrl.moveTo(activeEl, false);
    };

    const rafId = window.requestAnimationFrame(() => {
      syncNoAnim();
      gsbSymbInitializedRef.current = true;
    });

    window.addEventListener("resize", syncNoAnim, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncNoAnim);
      ctrl.destroy();
      gsbSymbRef.current = null;
    };
  }, []);

  // Dispara a ponte líquida de Simbiose ao trocar de página / módulo na sidebar
  useEffect(() => {
    const navEl = gsbNavRef.current;
    const ctrl = gsbSymbRef.current;
    if (!navEl || !ctrl) return;
    const rafId = window.requestAnimationFrame(() => {
      const activeEl = navEl.querySelector<HTMLElement>(".gm-gsb-item.on");
      ctrl.moveTo(activeEl, gsbSymbInitializedRef.current);
      gsbSymbInitializedRef.current = true;
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [location.pathname, sidebarMsgsOpen]);

  // Reposiciona instantaneamente sem distorção ao colapsar/expandir sidebar ou acordeão Módulos
  useEffect(() => {
    const navEl = gsbNavRef.current;
    const ctrl = gsbSymbRef.current;
    if (!navEl || !ctrl) return;
    const t1 = window.setTimeout(() => {
      const activeEl = navEl.querySelector<HTMLElement>(".gm-gsb-item.on");
      ctrl.moveTo(activeEl, false);
    }, 60);
    const t2 = window.setTimeout(() => {
      const activeEl = navEl.querySelector<HTMLElement>(".gm-gsb-item.on");
      ctrl.moveTo(activeEl, false);
    }, 280);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [collapsed, modulesOpen]);

  useEffect(() => {
    if (typeof document !== "undefined") {
      const updateSidebarWidth = () => {
        document.documentElement.style.setProperty(
          "--gm-sidebar-width",
          window.innerWidth >= 768 ? `${sidebarWidth}px` : "0px"
        );
      };
      updateSidebarWidth();
      window.addEventListener("resize", updateSidebarWidth);
      return () => window.removeEventListener("resize", updateSidebarWidth);
    }
  }, [sidebarWidth]);

  const toggleSidebar = () => {
    setSidebarMsgsOpen(false);
    setGsbTip((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    if (gsbHlRef.current) gsbHlRef.current.style.opacity = "0";
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem("gm.sidebar", next ? "1" : "0");
      return next;
    });
  };

  const handleGsbItemEnter = (e: React.MouseEvent<HTMLElement>, tipText: string) => {
    const el = e.currentTarget;
    if (gsbHlRef.current) {
      gsbHlRef.current.style.opacity = "0";
    }
    const navEl = gsbNavRef.current;
    if (navEl) {
      const navRect = navEl.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const pad = 8;
      if (elRect.bottom > navRect.bottom - pad) {
        navEl.scrollTop += elRect.bottom - (navRect.bottom - pad);
      } else if (elRect.top < navRect.top + pad) {
        navEl.scrollTop -= navRect.top + pad - elRect.top;
      }
    }
    gsbSymbRef.current?.glideTo(el, true);
    el.classList.remove("pop");
    void el.offsetWidth;
    el.classList.add("pop");
    if (collapsed && el.classList.contains("gm-gsb-item")) {
      const r = el.getBoundingClientRect();
      setGsbTip({
        text: tipText,
        x: r.right + 16,
        y: r.top + r.height / 2 - 19,
        visible: true,
      });
    }
  };

  const handleGsbNavMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(".gm-gsb-item, .gm-gsb-sub");
    if (!target || !gsbSymbRef.current) return;
    const r = target.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    const xPct = ((e.clientX - r.left) / r.width) * 100;
    const yPct = ((e.clientY - r.top) / r.height) * 100;
    gsbSymbRef.current.setSheen(xPct, yPct);
  };

  const handleGsbNavClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(".gm-gsb-item, .gm-gsb-sub");
    if (!target || !gsbSymbRef.current) return;
    if (target.tagName === "A" || target.classList.contains("on")) {
      gsbSymbRef.current.settle(target);
    }
  };

  const handleGsbNavLeave = () => {
    if (gsbHlRef.current) gsbHlRef.current.style.opacity = "0";
    setGsbTip((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    const navEl = gsbNavRef.current;
    if (navEl && gsbSymbRef.current) {
      const activeEl =
        navEl.querySelector<HTMLElement>(".gm-gsb-item.on") ||
        navEl.querySelector<HTMLElement>(".gm-gsb-sub.on");
      gsbSymbRef.current.glideTo(activeEl, false);
    }
  };

  const { branding: officialBranding, resolvedLogos, refreshBranding } = useOfficialBranding();
  const customMenuLogo = resolvedLogos.menuLogo;
  const officialTopbarLogo = resolvedLogos.menuLogo || resolvedLogos.footerLogo || null;
  const officialFallbackIcon = isRenderableLogoUrl(officialBranding.favicon_url)
    ? officialBranding.favicon_url!
    : DEFAULT_OFFICIAL_APP_LOGO;

  const [showTutorial, setShowTutorial] = useState(false);
  const [showUpdateModal, setShowUpdateModal] = useState(false);
  const [showCheckinModal, setShowCheckinModal] = useState(false);

  const dedupeNotis = (list: any[]) => {
    const seen = new Set<string>();
    return (Array.isArray(list) ? list : []).filter((item) => {
      if (!item || item.id == null) return false;
      const k = String(item.id);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  const [notifications, setNotifications] = useState<any[]>(() => {
    const cached = localStorage.getItem("gm.notifications");
    if (cached) {
      try {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) return dedupeNotis(parsed);
      } catch (e) {
        // fall through
      }
    }
    return DEFAULT_NOTIFICATIONS;
  });

  const [activeTab, setActiveTab] = useState<"todas" | "nao_lidas" | "diretas">("todas");

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !n.read).length;
  }, [notifications]);

  useEffect(() => {
    localStorage.setItem("gm.notifications", JSON.stringify(notifications));
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    if (activeTab === "todas") return notifications;
    if (activeTab === "nao_lidas") return notifications.filter((n) => !n.read);
    if (activeTab === "diretas") return notifications.filter((n) => n.type === "direct");
    return notifications;
  }, [notifications, activeTab]);

  const toggleRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: !n.read } : n))
    );
  };

  const markAllAsRead = () => {
    setNotifications((prev) =>
      prev.map((n) => ({ ...n, read: true }))
    );
    pushToast({
      type: "success",
      title: "Notificações",
      message: "Todas as mensagens foram marcadas como lidas!",
      ttl: 3000
    });
  };

  const handleBellClick = () => {
    setShowUpdateModal(true);
    try { playNotificationSound(); } catch (e) {}
  };

  useEffect(() => {
    if (!showUpdateModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowUpdateModal(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showUpdateModal]);

  useEffect(() => {
    const isNewUser = localStorage.getItem("gm.isNewUser") === "true";
    const isForce = localStorage.getItem("gm.tutorialForceStart") === "true";
    if ((isNewUser || isForce) && location.pathname === "/") {
      setShowTutorial(true);
      if (isNewUser) {
        localStorage.removeItem("gm.isNewUser");
      }
    } else {
      setShowTutorial(false);
    }

    if (mainRef.current) {
      mainRef.current.scrollTo({ top: 0, behavior: "auto" });
    }
    window.scrollTo({ top: 0, behavior: "auto" });
    lastScrollYRef.current = 0;
    setCompactSafe(false);
  }, [location.pathname]);

  // Atalho Cmd+K / Ctrl+K para abrir a Pesquisa Inteligente
  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowSmartSearch((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);
  
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const settingsCacheRef = useRef<any>(null);

  useEffect(() => localStorage.setItem("gm.sidebar", collapsed ? "1" : "0"), [collapsed]);

  const [colorMode, setColorMode] = useState<"dark" | "light">(() => {
    if (typeof localStorage !== "undefined" && localStorage.getItem("theme") === "light") {
      return "light";
    }
    return "dark";
  });

  const themeSwitchRafRef = useRef<number | null>(null);

  const applyColorModeDOM = (mode: "dark" | "light", freezeTransitions = false) => {
    const root = document.documentElement;
    if (freezeTransitions) {
      root.classList.add("gm-theme-switching");
      if (themeSwitchRafRef.current) {
        cancelAnimationFrame(themeSwitchRafRef.current);
      }
    }

    if (typeof localStorage !== "undefined") {
      localStorage.setItem("theme", mode);
    }

    const isLight = mode === "light";
    root.setAttribute("data-theme", mode);
    if (isLight) {
      root.classList.remove("gm-dark", "dark");
      root.classList.add("gm-light", "light");
    } else {
      root.classList.remove("gm-light", "light");
      root.classList.add("gm-dark", "dark");
    }

    const effectiveBg = isLight ? "#F1F4F9" : "#09090B";
    root.style.setProperty("--gm-bg", effectiveBg);
    root.style.setProperty("--bg", effectiveBg);
    root.style.setProperty("--brand-bg", effectiveBg);
    root.style.setProperty("--gm-title", isLight ? "#0F172A" : "#F5F5F7");
    root.style.setProperty("--gm-subtitle", isLight ? "#64748B" : "#A1A1AA");
    root.style.setProperty("--gm-menu-bg", isLight ? "#FFFFFF" : "#121318");
    root.style.setProperty("--gm-menu-title", isLight ? "#0F172A" : "#FFFFFF");
    root.style.setProperty("--gm-menu-subtitle", isLight ? "#64748B" : "#A1A1AA");
    root.style.backgroundColor = effectiveBg;
    if (document.body) {
      document.body.style.backgroundColor = effectiveBg;
    }

    const latestBgSettings = settingsCacheRef.current || readSettingsLocal(tenantId) || DEFAULT_SETTINGS;
    applyBackgroundToDOM(latestBgSettings, mode, tenantId);

    if (freezeTransitions) {
      themeSwitchRafRef.current = requestAnimationFrame(() => {
        themeSwitchRafRef.current = requestAnimationFrame(() => {
          root.classList.remove("gm-theme-switching");
          themeSwitchRafRef.current = null;
        });
      });
    }
  };

  const hasMountedThemeRef = useRef(false);
  useEffect(() => {
    const isInitial = !hasMountedThemeRef.current;
    hasMountedThemeRef.current = true;
    applyColorModeDOM(colorMode, !isInitial);

    if (isInitial) {
      const savedBtnStyle = localStorage.getItem("gm_button_style_fallback") || "vazado";
      document.documentElement.setAttribute("data-button-style", savedBtnStyle);
      const currentSettings = settingsCacheRef.current || readSettingsLocal(tenantId) || DEFAULT_SETTINGS;
      applySettingsToDOM(currentSettings, false, tenantId);
    }

    const notifyId = requestAnimationFrame(() => {
      window.dispatchEvent(new CustomEvent("gm_color_mode_changed", { detail: { mode: colorMode } }));
    });
    return () => cancelAnimationFrame(notifyId);
  }, [colorMode]);

  const toggleColorMode = () => {
    const nextMode: "dark" | "light" = colorMode === "dark" ? "light" : "dark";
    applyColorModeDOM(nextMode, true);
    setColorMode(nextMode);
    playUiSound(nextMode === "light" ? "toggle_on" : "toggle_off");
  };

  useEffect(() => {
    const handleThemeUpdate = (e: any) => {
      const activeMode: "dark" | "light" =
        typeof localStorage !== "undefined" && localStorage.getItem("theme") === "light"
          ? "light"
          : "dark";
      applyColorModeDOM(activeMode);

      if (e?.detail) {
        // Mescla com as configurações salvas para nunca perder o plano de fundo ao atualizar cores
        const baseSettings = settingsCacheRef.current || readSettingsLocal(tenantId) || {};
        applySettingsToDOM(
          {
            ...baseSettings,
            brand_primary: e.detail.primary,
            brand_accent: e.detail.accent,
            brand_bg: e.detail.bg,
            brand_title: e.detail.title,
            brand_subtitle: e.detail.subtitle,
            brand_icon: e.detail.icon,
            brand_button: e.detail.button || e.detail.primary,
            menu_primary: e.detail.menu_primary || e.detail.primary,
            menu_bg: e.detail.menu_bg || e.detail.bg,
            menu_title: e.detail.menu_title || e.detail.title,
            menu_subtitle: e.detail.menu_subtitle || e.detail.subtitle,
            menu_icon: e.detail.menu_icon || e.detail.icon,
            menu_button: e.detail.menu_button || e.detail.primary,
          },
          false,
          tenantId
        );
      }
    };

    window.addEventListener("gm_theme_updated", handleThemeUpdate);
    return () => window.removeEventListener("gm_theme_updated", handleThemeUpdate);
  }, [tenantId]);

  const [appSettings, setAppSettings] = useState<any>(() => readSettingsLocal(tenantId));

  useEffect(() => {
    // Inicializa a sincronização em tempo real simultânea entre Desktop & Smartphone
    const cleanupSync = initSyncHub(tenantId, user?.email);

    fetchSettingsSupabase(tenantId)
      .then((s) => {
        if (s) {
          settingsCacheRef.current = s;
          setAppSettings(s);
          applySettingsToDOM(s, true, tenantId);
        }
      })
      .catch(() => {});

    const handleSettingsUpdate = (e: any) => {
      if (e?.detail && typeof e.detail === "object") {
        const merged = { ...(settingsCacheRef.current || readSettingsLocal(tenantId) || {}), ...e.detail };
        settingsCacheRef.current = merged;
        setAppSettings(merged);
      } else if (tenantId) {
        fetchSettingsSupabase(tenantId).then((s) => {
          if (s) {
            settingsCacheRef.current = s;
            setAppSettings(s);
          }
        }).catch(() => {});
      }
    };

    const handleNotificationsChanged = (e: any) => {
      if (e?.detail && Array.isArray(e.detail)) {
        setNotifications(dedupeNotis(e.detail));
      } else {
        const saved = getSavedNotifications();
        if (saved.length > 0) setNotifications(dedupeNotis(saved));
      }
    };

    window.addEventListener("gm_settings_updated", handleSettingsUpdate);
    window.addEventListener("gm_notifications_changed", handleNotificationsChanged);

    return () => {
      cleanupSync();
      window.removeEventListener("gm_settings_updated", handleSettingsUpdate);
      window.removeEventListener("gm_notifications_changed", handleNotificationsChanged);
    };
  }, [tenantId, user?.email]);



  const nav = useMemo(() => {
    const baseNav: Array<{
      to: string;
      label: string;
      icon: any;
      feature?: FeatureKey;
      group: "principal" | "atendimento" | "financeiro" | "sistema";
      badge?: string;
      isDanger?: boolean;
    }> = [
      { to: "/", label: "Início", icon: Home, group: "principal" },
      { to: "/budgets", label: "Orçamentos", icon: FileText, feature: "budgets", group: "principal" },
      { to: "/minha-bio", label: "Minha Bio", icon: Smartphone, feature: "bio", group: "principal" },
      { to: "/clients", label: "Clientes", icon: Users, feature: "clients", group: "atendimento" },
      { to: "/notes", label: "Notas", icon: StickyNote, feature: "notes", group: "atendimento" },
      { to: "/financial", label: "Financeiro", icon: Wallet, feature: "financial", group: "financeiro" },
      { to: "/expenses", label: "Despesas", icon: Receipt, feature: "expenses", group: "financeiro" },
      { to: "/market", label: "Mercado", icon: ShoppingCart, feature: "market", group: "financeiro" },
      { to: "/planos", label: "Planos", icon: Crown, group: "sistema" },
      { to: "/configuracoes", label: "Ajustes", icon: Settings, group: "sistema" },
    ];

    return baseNav;
  }, []);

  const filteredNav = nav;

  const gsbPrimaryItems = useMemo(
    () => [
      { to: "/", label: "Início", icon: LayoutGrid, feature: undefined as FeatureKey | undefined },
      { to: "/budgets", label: "Orçamentos", icon: FileText, feature: "budgets" as FeatureKey },
      { to: "/clients", label: "Clientes", icon: Users, feature: "clients" as FeatureKey },
      { to: "/financial", label: "Financeiro", icon: Wallet, feature: "financial" as FeatureKey },
    ],
    []
  );

  const gsbModuleSubItems = useMemo(
    () => [
      { to: "/expenses", label: "Despesas", color: "#FE540B", feature: "expenses" as FeatureKey },
      { to: "/market", label: "Mercado", color: "#F59E0B", feature: "market" as FeatureKey },
      { to: "/notes", label: "Notas", color: "#A78BFA", feature: "notes" as FeatureKey },
    ],
    []
  );

  const currentPageLabel = useMemo(() => {
    if (location.pathname === "/") return "Início";
    if (location.pathname.startsWith("/admin/banners")) return "Banners";
    if (location.pathname.startsWith("/admin")) return "Painel ADM";
    const found = filteredNav.find((it) => it.to !== "/" && location.pathname.startsWith(it.to));
    return found?.label || "Painel";
  }, [filteredNav, location.pathname]);

  const userDisplayName = useMemo(() => {
    if (appSettings?.company_name?.trim()) return appSettings.company_name.trim();
    if (user?.full_name?.trim()) return user.full_name.trim();
    if (user?.email) return user.email.split("@")[0];
    return "CardDigital GM";
  }, [appSettings?.company_name, user]);

  const userTopLogo = isRenderableLogoUrl(appSettings?.company_logo_url)
    ? appSettings!.company_logo_url!
    : customMenuLogo || "";
  const userInitials = (userDisplayName || "GM").trim().substring(0, 2).toUpperCase();

  const mainRef = useRef<HTMLElement | null>(null);

  // Navegação por Gesto de Arrastar (Swipe) e Touch Lateral Esquerda/Direita para mudar de tela
  const currentNavIndex = useMemo(() => {
    return nav.findIndex((it) => {
      if (it.to === "/") return location.pathname === "/";
      return location.pathname.startsWith(it.to);
    });
  }, [nav, location.pathname]);

  const [pageToast, setPageToast] = useState<{ label: string; dir: "left" | "right" } | null>(null);

  const goToPrevPage = () => {
    const hasOpenModal = Boolean(
      document.querySelector('[role="dialog"], .gm-modal, .fixed.inset-0:not(.pointer-events-none)')
    );
    if (hasOpenModal) return;

    const idx = currentNavIndex >= 0 ? currentNavIndex : 0;
    const prevIdx = idx <= 0 ? nav.length - 1 : idx - 1;
    const target = nav[prevIdx];
    setPageToast({ label: target.label, dir: "left" });
    navigate(target.to);
  };

  const goToNextPage = () => {
    const hasOpenModal = Boolean(
      document.querySelector('[role="dialog"], .gm-modal, .fixed.inset-0:not(.pointer-events-none)')
    );
    if (hasOpenModal) return;

    const idx = currentNavIndex >= 0 ? currentNavIndex : 0;
    const nextIdx = idx >= nav.length - 1 ? 0 : idx + 1;
    const target = nav[nextIdx];
    setPageToast({ label: target.label, dir: "right" });
    navigate(target.to);
  };

  useEffect(() => {
    if (!pageToast) return;
    const timer = setTimeout(() => setPageToast(null), 900);
    return () => clearTimeout(timer);
  }, [pageToast]);

  const handleSwipeLeft = () => {
    goToNextPage();
  };

  const handleSwipeRight = () => {
    goToPrevPage();
  };

  const swipeMainRef = useSwipeNav<HTMLElement>({
    onSwipeLeft: handleSwipeLeft,
    onSwipeRight: handleSwipeRight,
    thresholdPx: 80,
    restraintPx: 60,
    allowedTimeMs: 450,
  });

  const setMainRefs = (el: HTMLElement | null) => {
    mainRef.current = el;
    swipeMainRef.current = el;
  };

  // Reseta a rolagem vertical para o topo sempre que o usuário troca de rota e atualiza indicadores de rolagem
  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTo({ top: 0, left: 0, behavior: "auto" });
    }
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });

    const checkScroll = () => {
      const el = mainRef.current || (document.querySelector('.gm-main') as HTMLElement);
      if (el) {
        const currentY = el.scrollTop || window.scrollY || 0;
        const maxScroll = el.scrollHeight - el.clientHeight;
        const nextUp = currentY > 60;
        const nextDown = maxScroll > 20 && currentY < maxScroll - 40;
        setCanScrollUp((prev) => (prev === nextUp ? prev : nextUp));
        setCanScrollDown((prev) => (prev === nextDown ? prev : nextDown));
      }
    };

    const rafId = requestAnimationFrame(checkScroll);
    return () => cancelAnimationFrame(rafId);
  }, [location.pathname]);

  // Listener universal de rolagem (Mobile + Desktop) com throttle via rAF para 120Hz fluido
  useEffect(() => {
    let activeScrollElement: HTMLElement | null = null;
    let scrollRafId = 0;
    let pendingScrollEl: HTMLElement | null = null;

    const processScroll = () => {
      scrollRafId = 0;
      const scrollEl = pendingScrollEl;
      pendingScrollEl = null;
      if (!scrollEl) return;

      const isRootScroll =
        scrollEl === document.documentElement ||
        scrollEl === document.body ||
        scrollEl === document.scrollingElement;
      const isMainScroll = scrollEl === mainRef.current || scrollEl.classList.contains("gm-main");
      const scrollH = scrollEl.scrollHeight;
      const clientH = isRootScroll ? window.innerHeight : scrollEl.clientHeight;
      const isVerticallyScrollable = isRootScroll || isMainScroll || scrollH > clientH + 12;

      if (!isVerticallyScrollable) return;

      if (scrollH > clientH + 10 && activeScrollElement !== scrollEl) {
        if (activeScrollElement) {
          activeScrollElement.removeAttribute("data-active-scroll");
        }
        activeScrollElement = scrollEl;
        activeScrollElement.setAttribute("data-active-scroll", "true");
      }

      const currentY = isRootScroll
        ? Math.max(window.scrollY || 0, document.documentElement.scrollTop || 0, document.body.scrollTop || 0)
        : scrollEl.scrollTop || 0;
      const maxScroll = Math.max(0, (scrollH || document.documentElement.scrollHeight) - clientH);

      const nextUp = currentY > 60;
      const nextDown = maxScroll > 20 && currentY < maxScroll - 40;
      if (nextUp !== canScrollUpRef.current) {
        canScrollUpRef.current = nextUp;
        setCanScrollUp(nextUp);
      }
      if (nextDown !== canScrollDownRef.current) {
        canScrollDownRef.current = nextDown;
        setCanScrollDown(nextDown);
      }

      // Direção de rolagem no mobile: ao rolar para baixo, o topo vira cápsula central e o menu inferior recolhe em 2 botões circulares (Menu + Lupa); ao rolar para cima, restaura suavemente
      if (lastScrollTargetRef.current !== scrollEl) {
        lastScrollTargetRef.current = scrollEl;
        lastScrollYRef.current = currentY;
      } else {
        const delta = currentY - lastScrollYRef.current;
        lastScrollYRef.current = currentY;
        if (currentY <= 16) {
          setCompactSafe(false);
        } else if (delta > 3 && currentY > 28) {
          setCompactSafe(true);
        } else if (delta < -6) {
          setCompactSafe(false);
        }
      }
    };

    const handleGlobalScroll = (e: Event) => {
      const rawTarget = e.target;
      const scrollEl: HTMLElement | null =
        rawTarget === document || rawTarget === window
          ? ((document.scrollingElement as HTMLElement) || document.documentElement)
          : rawTarget instanceof HTMLElement
            ? rawTarget
            : null;

      if (!scrollEl) return;

      // Ignora rolagem interna de barras horizontais, modais ou menus
      if (
        scrollEl.closest(".gm-bottom-nav") ||
        scrollEl.closest(".gm-smart-search-panel") ||
        scrollEl.closest('[role="dialog"]') ||
        scrollEl.closest(".gm-modal")
      ) {
        return;
      }

      pendingScrollEl = scrollEl;
      if (!scrollRafId) {
        scrollRafId = requestAnimationFrame(processScroll);
      }
    };

    window.addEventListener("scroll", handleGlobalScroll, { passive: true, capture: true });

    return () => {
      window.removeEventListener("scroll", handleGlobalScroll, { capture: true } as any);
      if (scrollRafId) cancelAnimationFrame(scrollRafId);
    };
  }, []);

  // Estado e sincronização em tempo real dos Efeitos Dinâmicos de Fundo
  const [bgEffect, setBgEffect] = useState<BgEffectConfig>(() => readBgEffectConfig());
  const bgEffectRef = useRef<BgEffectConfig>(bgEffect);
  bgEffectRef.current = bgEffect;

  useEffect(() => {
    applyBgEffectToRoot(bgEffect);

    const handleBgEffect = (e: any) => {
      if (e?.detail) {
        setBgEffect(e.detail);
        applyBgEffectToRoot(e.detail);
      } else {
        const next = readBgEffectConfig();
        setBgEffect(next);
        applyBgEffectToRoot(next);
      }
    };

    window.addEventListener("gm-bg-effect-changed", handleBgEffect);
    return () => window.removeEventListener("gm-bg-effect-changed", handleBgEffect);
  }, []);

  const isDesktopBgEffectActive = isEffectActiveFor("desktop", bgEffect);
  const isDesktopMouseEffectActive =
    isDesktopBgEffectActive && getEffectFor("desktop", bgEffect) === "mouse";

  // Efeito de Parallax Suave Contínuo no Plano de Fundo (Desktop: Mouse + Scroll — acoplado só quando ativo)
  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const isMobileDevice =
      typeof window !== "undefined" &&
      (window.innerWidth < 768 || ("ontouchstart" in window && window.innerWidth < 1024));

    if (reduced || isMobileDevice || !isDesktopBgEffectActive) {
      document.documentElement.style.setProperty("--gm-app-bg-parallax-y", "0px");
      document.documentElement.style.setProperty("--gm-app-bg-parallax-x", "0px");
      document.documentElement.style.setProperty("--gm-app-bg-parallax-y-mouse", "0px");
      document.documentElement.style.setProperty("--gm-app-bg-depth-scale", "1.04");
      return;
    }

    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    let targetScrollY = 0;
    let currentScrollY = 0;
    let targetDepth = 1.04;
    let currentDepth = 1.04;

    let targetMouseX = 0;
    let targetMouseY = 0;
    let currentMouseX = 0;
    let currentMouseY = 0;

    let raf = 0;
    let isRunning = false;

    const SCROLL_STRENGTH = 0.015;
    const MAX_SCROLL_Y = 24;
    const BASE_DEPTH = 1.05;
    const DEPTH_GAIN = 0.00001;
    const MAX_DEPTH_ADD = 0.025;

    const MOUSE_MAX_X = 14;
    const MOUSE_MAX_Y = 10;

    const getScrollTop = () => {
      const mainEl = mainRef.current;
      const mainScroll = mainEl ? mainEl.scrollTop : 0;
      const winScroll = window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0;
      return Math.max(mainScroll, winScroll);
    };

    const updateScrollTargets = () => {
      const st = getScrollTop();
      targetScrollY = clamp(-st * SCROLL_STRENGTH, -MAX_SCROLL_Y, MAX_SCROLL_Y);
      targetDepth = BASE_DEPTH + clamp(st * DEPTH_GAIN, 0, MAX_DEPTH_ADD);
    };

    let bgLayerCache: HTMLElement | null = document.querySelector<HTMLElement>(".gm-main-bg-layer");
    const getBgLayerEl = () => {
      if (bgLayerCache && bgLayerCache.isConnected) return bgLayerCache;
      bgLayerCache = document.querySelector<HTMLElement>(".gm-main-bg-layer");
      return bgLayerCache;
    };

    const applyParallaxVars = (sy: number, depth: number, mx: number, my: number) => {
      const el = getBgLayerEl();
      if (!el) return;
      el.style.setProperty("--gm-app-bg-parallax-y", `${sy.toFixed(2)}px`);
      el.style.setProperty("--gm-app-bg-depth-scale", `${depth.toFixed(3)}`);
      el.style.setProperty("--gm-app-bg-parallax-x", `${mx.toFixed(2)}px`);
      el.style.setProperty("--gm-app-bg-parallax-y-mouse", `${my.toFixed(2)}px`);
    };

    const tick = () => {
      currentScrollY = lerp(currentScrollY, targetScrollY, 0.08);
      currentDepth = lerp(currentDepth, targetDepth, 0.08);
      currentMouseX = lerp(currentMouseX, targetMouseX, 0.075);
      currentMouseY = lerp(currentMouseY, targetMouseY, 0.075);

      applyParallaxVars(currentScrollY, currentDepth, currentMouseX, currentMouseY);

      const diffScroll = Math.abs(currentScrollY - targetScrollY);
      const diffDepth = Math.abs(currentDepth - targetDepth);
      const diffMouseX = Math.abs(currentMouseX - targetMouseX);
      const diffMouseY = Math.abs(currentMouseY - targetMouseY);

      if (diffScroll > 0.04 || diffDepth > 0.0008 || diffMouseX > 0.04 || diffMouseY > 0.04) {
        raf = requestAnimationFrame(tick);
      } else {
        isRunning = false;
      }
    };

    const startAnimation = () => {
      if (!isRunning) {
        isRunning = true;
        raf = requestAnimationFrame(tick);
      }
    };

    const onParallaxScroll = () => {
      updateScrollTargets();
      startAnimation();
    };

    const onMouseMove = (e: MouseEvent | PointerEvent) => {
      if ("pointerType" in e && e.pointerType === "touch") return;

      const currentCfg = bgEffectRef.current;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      const strength = (getEffectStrength("desktop", "mouse", currentCfg) || 100) / 100;
      const effectiveMaxX = MOUSE_MAX_X * strength;
      const effectiveMaxY = MOUSE_MAX_Y * strength;

      targetMouseX = clamp(nx * effectiveMaxX, -effectiveMaxX, effectiveMaxX);
      targetMouseY = clamp(-ny * effectiveMaxY, -effectiveMaxY, effectiveMaxY);

      startAnimation();
    };

    const onMouseLeave = () => {
      if (targetMouseX !== 0 || targetMouseY !== 0) {
        targetMouseX = 0;
        targetMouseY = 0;
        startAnimation();
      }
    };

    window.addEventListener("scroll", onParallaxScroll, { passive: true, capture: true });
    if (isDesktopMouseEffectActive) {
      window.addEventListener("pointermove", onMouseMove, { passive: true });
      window.addEventListener("mouseleave", onMouseLeave, { passive: true });
    }

    return () => {
      window.removeEventListener("scroll", onParallaxScroll, { capture: true } as any);
      if (isDesktopMouseEffectActive) {
        window.removeEventListener("pointermove", onMouseMove as any);
        window.removeEventListener("mouseleave", onMouseLeave);
      }
      if (raf) cancelAnimationFrame(raf);
      applyParallaxVars(0, BASE_DEPTH, 0, 0);
    };
  }, [isDesktopBgEffectActive, isDesktopMouseEffectActive]);

  const [isSyncing, setIsSyncing] = useState(false);
  const [uiSoundsActive, setUiSoundsActive] = useState(() => !isUiSoundMuted());

  useEffect(() => {
    const handleSoundChange = (e: any) => {
      if (e?.detail?.muted !== undefined) {
        setUiSoundsActive(!e.detail.muted);
      } else {
        setUiSoundsActive(!isUiSoundMuted());
      }
    };
    window.addEventListener("gm.uiSoundChanged", handleSoundChange);
    return () => window.removeEventListener("gm.uiSoundChanged", handleSoundChange);
  }, []);

  const toggleUiSounds = () => {
    const nextState = !uiSoundsActive;
    if (nextState) {
      setUiSoundMuted(false);
      setUiSoundsActive(true);
      playUiSound("toggle_on");
    } else {
      playUiSound("toggle_off");
      setUiSoundMuted(true);
      setUiSoundsActive(false);
    }
  };

  const handleSyncClick = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      invalidateSettingsMemoryCache();

      // Limpa caches antigos do PWA e verifica atualização do Service Worker sem travar a tela
      if (typeof caches !== "undefined") {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(
          keys
            .filter((k) => k.startsWith("carddigital-gm-pwa-"))
            .map((k) => caches.delete(k).catch(() => false))
        );
      }

      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
        if (reg) {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
          }
          await reg.update().catch(() => {});
        }
      }

      // Sincroniza configurações e logos oficiais da nuvem em paralelo
      const [freshSettings] = await Promise.all([
        fetchSettingsSupabase(tenantId).catch(() => null),
        refreshBranding().catch(() => {}),
      ]);

      if (freshSettings) {
        settingsCacheRef.current = freshSettings;
        setAppSettings(freshSettings);
        applySettingsToDOM(freshSettings);
      }

      window.dispatchEvent(new CustomEvent("trigger-app-sync"));
      window.dispatchEvent(new CustomEvent("gm_app_refresh"));
      pushToast({
        type: "success",
        title: "Aplicativo atualizado",
        message: "Dados e preferências sincronizados com sucesso.",
        ttl: 2800,
      });
    } catch {
      pushToast({
        type: "info",
        title: "Sincronização concluída",
        message: "Verificação de atualização finalizada.",
        ttl: 2400,
      });
    } finally {
      setTimeout(() => setIsSyncing(false), 380);
    }
  };

  const mobileHeaderIconColor = colorMode === "light" ? "#334155" : "#FFFFFF";

  const renderSyncButton = (isMobileHeader = false) => (
    <button
      type="button"
      onClick={handleSyncClick}
      title="Sincronização do App"
      aria-label="Sincronização do App"
      className={`rounded-[6px] flex items-center justify-center active:scale-90 transition-[opacity,transform] duration-100 relative cursor-pointer shrink-0 grow-0 self-center group p-0 overflow-hidden shadow-none ${
        isMobileHeader
          ? "gm-mobile-header-btn w-9 h-9 min-w-[36px] min-h-[36px] bg-transparent hover:bg-transparent border-0 hover:opacity-80"
          : "w-10 h-10 min-w-[40px] min-h-[40px] hover:!text-white bg-[#131315] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[#3F3F46]"
      }`}
      style={{
        width: isMobileHeader ? '36px' : '40px',
        height: isMobileHeader ? '36px' : '40px',
        minWidth: isMobileHeader ? '36px' : '40px',
        minHeight: isMobileHeader ? '36px' : '40px',
        borderRadius: '6px',
        color: isMobileHeader
          ? mobileHeaderIconColor
          : "var(--gm-menu-icon, var(--gm-menu-primary, var(--gm-primary, #FE540B)))",
      }}
    >
      <RefreshCw 
        size={isMobileHeader ? 19 : 17} 
        className={`text-current shrink-0 transition-transform duration-300 ${isSyncing ? "animate-spin" : "group-hover:rotate-90"}`} 
      />
    </button>
  );

  const renderBellButton = (isMobileHeader = false) => (
    <button
      type="button"
      onClick={handleBellClick}
      title="Atualizações e Informações"
      aria-label="Atualizações e Informações"
      className={`rounded-[6px] flex items-center justify-center active:scale-90 transition-[opacity,transform] duration-100 relative cursor-pointer shrink-0 grow-0 self-center group p-0 overflow-hidden shadow-none ${
        isMobileHeader
          ? "gm-mobile-header-btn gm-mobile-header-btn--notif w-9 h-9 min-w-[36px] min-h-[36px] bg-transparent hover:bg-transparent border-0 hover:opacity-80"
          : "w-10 h-10 min-w-[40px] min-h-[40px] hover:!text-white bg-[#131315] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[#3F3F46]"
      }`}
      style={{
        width: isMobileHeader ? '36px' : '40px',
        height: isMobileHeader ? '36px' : '40px',
        minWidth: isMobileHeader ? '36px' : '40px',
        minHeight: isMobileHeader ? '36px' : '40px',
        borderRadius: '6px',
        color: isMobileHeader
          ? mobileHeaderIconColor
          : "var(--gm-menu-icon, var(--gm-menu-primary, var(--gm-primary, #FE540B)))",
      }}
    >
      <Bell size={isMobileHeader ? 19 : 17} className="text-current shrink-0" />
      {unreadCount > 0 && (
        <span 
          className={`absolute w-2 h-2 rounded-full bg-emerald-400 ${
            isMobileHeader ? "top-1.5 right-1.5 ring-1 ring-[#0B0B0C]/40" : "top-2 right-2 ring-2 ring-[#131315]"
          }`} 
        />
      )}
    </button>
  );

  const renderLogoutButton = (isMobileHeader = false) => (
    <button 
      type="button"
      onClick={signOut}
      title="Sair"
      aria-label="Sair"
      className={`rounded-[6px] flex items-center justify-center active:scale-90 transition-[opacity,transform] duration-100 cursor-pointer shrink-0 grow-0 self-center group p-0 overflow-hidden shadow-none ${
        isMobileHeader
          ? "gm-mobile-header-btn gm-mobile-header-btn--logout w-9 h-9 min-w-[36px] min-h-[36px] bg-transparent hover:bg-transparent border-0 hover:opacity-80"
          : "w-10 h-10 min-w-[40px] min-h-[40px] hover:!text-white bg-[#131315] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[#3F3F46]"
      }`}
      style={{
        width: isMobileHeader ? '36px' : '40px',
        height: isMobileHeader ? '36px' : '40px',
        minWidth: isMobileHeader ? '36px' : '40px',
        minHeight: isMobileHeader ? '36px' : '40px',
        borderRadius: '6px',
        color: isMobileHeader
          ? mobileHeaderIconColor
          : "var(--gm-menu-icon, var(--gm-menu-primary, var(--gm-primary, #FE540B)))",
      }}
    >
      <LogOut size={isMobileHeader ? 19 : 17} className="text-current shrink-0" />
    </button>
  );

  const renderSoundButton = (isMobileHeader = false) => (
    <button
      type="button"
      onClick={toggleUiSounds}
      title={uiSoundsActive ? "Sons do App: Ativados (toque para desativar)" : "Sons do App: Desativados (toque para ativar)"}
      aria-label={uiSoundsActive ? "Sons do App Ativados" : "Sons do App Desativados"}
      className={`rounded-[6px] flex items-center justify-center active:scale-90 transition-[opacity,transform] duration-100 relative cursor-pointer shrink-0 grow-0 self-center group p-0 overflow-hidden shadow-none ${
        isMobileHeader
          ? "gm-mobile-header-btn w-9 h-9 min-w-[36px] min-h-[36px] bg-transparent hover:bg-transparent border-0 hover:opacity-80"
          : "w-10 h-10 min-w-[40px] min-h-[40px] hover:!text-white bg-[#131315] hover:bg-[#1B1B1E] border border-[#26262A] hover:border-[#3F3F46]"
      }`}
      style={{
        width: isMobileHeader ? '36px' : '40px',
        height: isMobileHeader ? '36px' : '40px',
        minWidth: isMobileHeader ? '36px' : '40px',
        minHeight: isMobileHeader ? '36px' : '40px',
        borderRadius: '6px',
        color: isMobileHeader
          ? mobileHeaderIconColor
          : uiSoundsActive
            ? "var(--gm-menu-icon, var(--gm-menu-primary, var(--gm-primary, #F65A1A)))"
            : "#8B8B92",
      }}
    >
      {uiSoundsActive ? (
        <Volume2 size={isMobileHeader ? 19 : 17} className="text-current shrink-0" />
      ) : (
        <VolumeX size={isMobileHeader ? 19 : 17} className={`text-current shrink-0 ${isMobileHeader ? "opacity-85" : ""}`} />
      )}
      {uiSoundsActive && (
        <span className={`absolute w-1.5 h-1.5 bg-emerald-400 rounded-full ${isMobileHeader ? "top-1.5 right-1.5" : "top-2 right-2"}`} />
      )}
    </button>
  );

  const renderThemeToggleButton = (isMobileHeader = false) => (
    <button
      type="button"
      onClick={toggleColorMode}
      title={colorMode === "dark" ? "Mudar para Modo Claro" : "Mudar para Modo Escuro"}
      aria-label={colorMode === "dark" ? "Mudar para Modo Claro" : "Mudar para Modo Escuro"}
      className={`rounded-[12px] flex items-center justify-center active:scale-90 transition-[opacity,transform] duration-100 relative cursor-pointer shrink-0 grow-0 self-center group p-0 overflow-hidden shadow-none ${
        isMobileHeader
          ? "gm-mobile-header-btn gm-mobile-header-btn--theme w-9 h-9 min-w-[36px] min-h-[36px] bg-transparent hover:bg-transparent border-0"
          : "w-10 h-10 min-w-[40px] min-h-[40px]"
      }`}
      style={isMobileHeader ? { color: mobileHeaderIconColor } : undefined}
    >
      {colorMode === "dark" ? (
        <Sun size={isMobileHeader ? 19 : 17} className="text-current shrink-0" />
      ) : (
        <Moon size={isMobileHeader ? 18 : 17} className="text-current shrink-0" />
      )}
    </button>
  );

  const renderHeaderActionButtons = (extraClass = "") => (
    <div className={`flex items-center gap-1 sm:gap-1.5 shrink-0 ${extraClass}`}>
      <PWAInstallButton variant="header-icon" />
      {renderThemeToggleButton(true)}
      {renderBellButton(true)}
      {renderLogoutButton(true)}
    </div>
  );

  return (
    <div className="gm-layout bg-[var(--color-surface-base,#09090B)] text-[var(--color-text-primary,#f4f4f6)]">
      {/* Camada de plano de fundo fixa em tela cheia (cobre 100% da viewport sem cortes durante a rolagem) */}
      <div className="gm-main-bg-layer" aria-hidden="true" />

      {/* CAMADA DINÂMICA AURORA BEAM GLOW (Quando efeito Aurora ativo na Área de Trabalho) */}
      {isEffectActiveFor("desktop", bgEffect) && getEffectFor("desktop", bgEffect) === "aurora" && (
        <div className="gm-bg-aurora-layer" />
      )}

      {/* CAMADA DINÂMICA PRISMA GLOW (Quando efeito Prisma ativo na Área de Trabalho) */}
      {isEffectActiveFor("desktop", bgEffect) && getEffectFor("desktop", bgEffect) === "prism" && (
        <div className="gm-bg-prism-layer" />
      )}

      {/* Novo componente de alarmes para orçamentos aprovados */}
      <AlarmToast />

      {/* Modal de Permissões para Smartphone (Notificações em tempo real simultâneas) */}
      <SmartphonePermissionModal />

      {/* Tutorial Onboarding do Aplicativo */}
      {showTutorial && (
        <Suspense fallback={null}>
          <AppTutorial onClose={() => setShowTutorial(false)} />
        </Suspense>
      )}

      {/* MOBILE TOP HEADER — APPLE LIQUID GLASS (VIRA CÁPSULA FLUTUANTE COM LOGO AO ROLAR PARA BAIXO) */}
      {typeof document !== "undefined" && createPortal(
        <header
          onClick={() => {
            if (mobileScrollCompact) {
              setCompactSafe(false);
              if (mainRef.current) {
                mainRef.current.scrollTo({ top: 0, behavior: "smooth" });
              }
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
          className={
            mobileScrollCompact
              ? "fixed inset-x-0 mx-auto w-fit z-[100] flex md:hidden items-center justify-center px-3.5 h-[36px] rounded-full gm-mobile-header gm-mobile-header--capsule liquid-glass select-none cursor-pointer active:scale-95"
              : "fixed top-0 left-0 right-0 w-full z-[100] flex md:hidden items-center justify-between gap-2 px-3.5 sm:px-4 gm-mobile-header liquid-glass select-none"
          }
          style={
            mobileScrollCompact
              ? {
                  zIndex: 100,
                  top: "calc(14px + env(safe-area-inset-top, 0px))",
                  left: 0,
                  right: 0,
                  marginLeft: "auto",
                  marginRight: "auto",
                }
              : {
                  zIndex: 100,
                  paddingTop: "env(safe-area-inset-top, 0px)",
                  height: "calc(56px + env(safe-area-inset-top, 0px))",
                }
          }
          title={mobileScrollCompact ? "Toque para voltar ao topo" : undefined}
        >
          <div className={`flex items-center min-w-0 ${mobileScrollCompact ? "gap-1.5" : "gap-2"}`}>
            <div className="relative flex items-center justify-center shrink-0">
              <div
                className={
                  mobileScrollCompact
                    ? "w-[22px] h-[22px] rounded-full border border-[var(--gm-primary,#FE540B)]/75 flex items-center justify-center overflow-hidden bg-white p-0 shadow-xs"
                    : "w-[28px] h-[28px] rounded-full border border-[var(--gm-primary,#FE540B)]/80 flex items-center justify-center overflow-hidden bg-white p-0 shadow-xs"
                }
              >
                {userTopLogo ? (
                  <img
                    src={userTopLogo}
                    alt={userDisplayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover block"
                  />
                ) : (
                  <span className="w-full h-full flex items-center justify-center bg-[var(--gm-primary,#FE540B)] text-white text-[10px] font-black">
                    {userInitials}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1 leading-none min-w-0">
              <span
                className={`${
                  mobileScrollCompact ? "text-[11.5px]" : "text-[13px] sm:text-[13.5px]"
                } font-extrabold tracking-[-0.02em] select-none flex items-center gap-1 truncate gm-mobile-brand-wrap`}
              >
                <span className="gm-mobile-brand-card text-white truncate max-w-[165px]">
                  {userDisplayName}
                </span>
              </span>
            </div>
            {mobileScrollCompact && (
              <ChevronDown
                size={13}
                strokeWidth={2.5}
                className="gm-mobile-brand-chevron text-white/75 shrink-0"
                aria-hidden="true"
              />
            )}
          </div>

          {/* Botões do cabeçalho mobile: ocultos suavemente quando vira cápsula no scroll para baixo */}
          {!mobileScrollCompact && renderHeaderActionButtons()}
        </header>,
        document.body
      )}

      {/* DESKTOP TOP HEADER BAR — PREMIUM LIQUID GLASS (TEMA DINÂMICO LARANJA) */}
      {typeof document !== "undefined" && createPortal(
        <header
          aria-label="Barra superior desktop"
          className="gm-desktop-topbar liquid-glass hidden md:flex fixed top-0 left-0 right-0 h-[62px] z-[95] items-center justify-between gap-4 px-5 lg:px-6 select-none"
        >
          {/* Esquerda: Logo Oficial CardDigital GM + Breadcrumb */}
          <div className="flex items-center gap-3.5 min-w-0">
            <NavLink
              to="/"
              className="flex items-center gap-2.5 shrink-0 group focus:outline-none"
              title="CardDigital GM — Ir para o Início"
            >
              {officialTopbarLogo ? (
                <img
                  src={officialTopbarLogo}
                  alt="CardDigital GM"
                  referrerPolicy="no-referrer"
                  className="h-[28px] max-w-[168px] w-auto object-contain block shrink-0 transition-opacity duration-200 group-hover:opacity-90"
                />
              ) : (
                <>
                  <span className="w-[30px] h-[30px] rounded-[9px] bg-white/[0.08] border border-[var(--gm-primary,#FE540B)]/50 flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
                    <img
                      src={officialFallbackIcon}
                      alt="CardDigital GM"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain block p-0.5"
                    />
                  </span>
                  <span className="gm-desktop-brand-name text-[14.5px] font-extrabold tracking-[-0.025em] text-white whitespace-nowrap flex items-center gap-1">
                    <span>CardDigital</span>
                    <span className="text-[var(--gm-primary,#FE540B)] font-black">GM</span>
                  </span>
                </>
              )}
            </NavLink>

            <span aria-hidden="true" className="gm-desktop-topbar-divider h-4.5 w-px bg-white/15 shrink-0" />

            <nav aria-label="Localização atual" className="flex items-center gap-2 text-[13.5px] min-w-0">
              <span className="gm-desktop-page-label font-semibold text-white truncate">
                {currentPageLabel}
              </span>
            </nav>
          </div>

          {/* Direita: Pesquisa Inteligente (Ctrl K) + CTA Primário (Tema) + Ações Rápidas */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setShowSmartSearch(true)}
              className="gm-topbar-search h-[40px] w-[250px] lg:w-[330px] px-3.5 rounded-full flex items-center justify-between gap-2 text-[13px] text-[var(--color-text-secondary,#a1a1aa)] hover:text-white transition-colors cursor-pointer"
              title="Pesquisar no app (Ctrl + K)"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Search size={16} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                <span className="truncate">Pesquisar no app...</span>
              </span>
              <kbd className="px-2 py-0.5 rounded-[7px] bg-white/[0.06] border border-white/[0.12] text-[11px] font-semibold text-[var(--color-text-secondary,#a1a1aa)] shrink-0 leading-none">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                if (location.pathname === "/budgets") {
                  window.dispatchEvent(new CustomEvent("gm:open-new-budget"));
                } else {
                  navigate("/budgets?new=true", { state: { openNew: Date.now() } });
                }
              }}
              className="gm-primary-solid-btn h-[40px] px-5 rounded-full bg-[var(--gm-primary,#FE540B)] hover:brightness-110 active:scale-[0.97] text-white font-bold text-[13.5px] tracking-[-0.01em] inline-flex items-center gap-2 transition-all cursor-pointer shrink-0"
              title="Criar novo orçamento"
            >
              <Plus size={16} strokeWidth={2.7} className="shrink-0" />
              <span>Novo orçamento</span>
            </button>

            <PWAInstallButton variant="header-icon" />
          </div>
        </header>,
        document.body
      )}

      {/* BARRA DE MENU GLASS SIDEBAR UI DESKTOP (FROSTED PILL + 2-PANE NOTIFICAÇÕES) */}
      <aside ref={sidebarRef} id="dkSidebar" className="gm-gsb-wrap">
        <nav
          className={`gm-gsb${!collapsed ? " open" : ""}${sidebarMsgsOpen ? " msgs" : ""}`}
          aria-label="Menu principal"
        >
          <div className="gm-gsb-glass liquid-glass">
            <div className="gm-gsb-views">
              {/* PANE 1: NAVEGAÇÃO PRINCIPAL */}
              <div className="gm-gsb-pane">
                <NavLink to="/" className="gm-gsb-head" title={userDisplayName}>
                  <div className="gm-gsb-logo">
                    {userTopLogo ? (
                      <img
                        src={userTopLogo}
                        alt={userDisplayName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover block"
                      />
                    ) : (
                      <span className="text-[15px] font-black text-white select-none">
                        {userInitials}
                      </span>
                    )}
                  </div>
                  <div className="gm-gsb-fade">
                    <div className="gm-gsb-head-title truncate">
                      {userDisplayName}
                    </div>
                    <p className="gm-gsb-head-sub">
                      {isSuperAdmin ? "Master" : subscription.planName || "Ativo"}
                    </p>
                  </div>
                </NavLink>

                <div
                  className="gm-gsb-nav symb-wrap symb-wrap--vertical"
                  ref={gsbNavRef}
                  onMouseMove={handleGsbNavMove}
                  onClick={handleGsbNavClick}
                  onMouseLeave={handleGsbNavLeave}
                >
                  <span className="symb-trail" aria-hidden="true" />
                  <span className="symb-pill" aria-hidden="true">
                    <span className="symb-spread" />
                  </span>
                  <div className="gm-gsb-hl" ref={gsbHlRef} aria-hidden="true" />

                  <div className="gm-gsb-main-links">
                  <div className="gm-gsb-group">
                    <div className="gm-gsb-sec">
                      <span className="gm-gsb-fade">PRINCIPAL</span>
                    </div>
                    {(() => {
                      const first = gsbPrimaryItems[0];
                      const FirstIcon = first.icon;
                      const isLocked = first.feature ? !canAccess(first.feature).allowed : false;
                      const isActive =
                        first.to === "/"
                          ? location.pathname === "/"
                          : location.pathname.startsWith(first.to);

                      return (
                        <NavLink
                          key={first.to}
                          to={first.to}
                          onPointerEnter={() => preloadRoute(first.to)}
                          onMouseEnter={(e) =>
                            handleGsbItemEnter(
                              e,
                              isLocked ? `${first.label} (Bloqueado)` : first.label
                            )
                          }
                          className={`gm-gsb-item${isActive ? " on" : ""}`}
                        >
                          <FirstIcon className="gm-gsb-ico" strokeWidth={1.85} />
                          <span className="gm-gsb-lab gm-gsb-fade">{first.label}</span>
                          {isLocked && !collapsed && (
                            <Lock size={13} className="ml-auto shrink-0 text-amber-400/90" />
                          )}
                        </NavLink>
                      );
                    })()}
                  </div>

                  {gsbPrimaryItems.slice(1).map(({ to, label, icon: Icon, feature }) => {
                    const isLocked = feature ? !canAccess(feature).allowed : false;
                    const isActive =
                      to === "/" ? location.pathname === "/" : location.pathname.startsWith(to);

                    return (
                      <NavLink
                        key={to}
                        to={to}
                        onPointerEnter={() => preloadRoute(to)}
                        onMouseEnter={(e) =>
                          handleGsbItemEnter(e, isLocked ? `${label} (Bloqueado)` : label)
                        }
                        className={`gm-gsb-item${isActive ? " on" : ""}`}
                      >
                        <Icon className="gm-gsb-ico" strokeWidth={1.85} />
                        <span className="gm-gsb-lab gm-gsb-fade">{label}</span>
                        {isLocked && !collapsed && (
                          <Lock size={13} className="ml-auto shrink-0 text-amber-400/90" />
                        )}
                      </NavLink>
                    );
                  })}

                  <div className="gm-gsb-group">
                    <div className="gm-gsb-sec">
                      <span className="gm-gsb-fade">WORKSPACE</span>
                    </div>

                    {/* Botão Notificações — desliza para o Painel 2 dentro da sidebar */}
                    <button
                      type="button"
                      onClick={() => {
                        if (collapsed) {
                          setCollapsed(false);
                          localStorage.setItem("gm.sidebar", "0");
                        }
                        setSidebarMsgsOpen(true);
                      }}
                      onMouseEnter={(e) =>
                        handleGsbItemEnter(
                          e,
                          unreadCount > 0 ? `Notificações · ${unreadCount}` : "Notificações"
                        )
                      }
                      className={`gm-gsb-item${sidebarMsgsOpen ? " on" : ""}`}
                    >
                      <MessageSquare className="gm-gsb-ico" strokeWidth={1.85} />
                      <span className="gm-gsb-lab gm-gsb-fade">Notificações</span>
                      {unreadCount > 0 && (
                        <>
                          <span className="gm-gsb-badge accent">{unreadCount}</span>
                          <i className="gm-gsb-dot" aria-hidden="true" />
                        </>
                      )}
                    </button>
                  </div>

                  {/* Acordeão Módulos (Despesas, Mercado, Notas, Minha Bio) */}
                  <div className="gm-gsb-group">
                    <button
                      type="button"
                      onClick={() => {
                        if (collapsed) {
                          setCollapsed(false);
                          localStorage.setItem("gm.sidebar", "0");
                          setModulesOpen(true);
                        } else {
                          setModulesOpen((v) => !v);
                        }
                      }}
                      onMouseEnter={(e) => handleGsbItemEnter(e, "Módulos")}
                      className={`gm-gsb-item gm-gsb-proj${!modulesOpen ? " closed" : ""}${
                        gsbModuleSubItems.some((m) => location.pathname.startsWith(m.to))
                          ? " on"
                          : ""
                      }`}
                    >
                      <Layers className="gm-gsb-ico" strokeWidth={1.85} />
                      <span className="gm-gsb-lab gm-gsb-fade">Módulos</span>
                      <ChevronUp size={17} strokeWidth={2.2} className="gm-gsb-chev" />
                    </button>

                    <div className="gm-gsb-subs">
                      <div>
                        {gsbModuleSubItems.map((sub) => {
                          const subActive = location.pathname.startsWith(sub.to);
                          const subLocked = !canAccess(sub.feature).allowed;
                          return (
                            <NavLink
                              key={sub.to}
                              to={sub.to}
                              onPointerEnter={() => preloadRoute(sub.to)}
                              onMouseEnter={(e) => handleGsbItemEnter(e, sub.label)}
                              className={`gm-gsb-sub${subActive ? " on" : ""}`}
                            >
                              <i style={{ background: sub.color }} aria-hidden="true" />
                              <span className="truncate">{sub.label}</span>
                              {subLocked && (
                                <Lock size={11.5} className="ml-auto shrink-0 text-amber-400/85" />
                              )}
                            </NavLink>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Minha Bio (abaixo de Módulos) */}
                  {(() => {
                    const bioLocked = !canAccess("bio").allowed;
                    const bioActive = location.pathname.startsWith("/minha-bio");
                    return (
                      <NavLink
                        to="/minha-bio"
                        onPointerEnter={() => preloadRoute("/minha-bio")}
                        onMouseEnter={(e) =>
                          handleGsbItemEnter(
                            e,
                            bioLocked ? "Minha Bio (Bloqueado)" : "Minha Bio"
                          )
                        }
                        className={`gm-gsb-item${bioActive ? " on" : ""}`}
                      >
                        <Smartphone className="gm-gsb-ico" strokeWidth={1.85} />
                        <span className="gm-gsb-lab gm-gsb-fade">Minha Bio</span>
                        {bioLocked && !collapsed && (
                          <Lock size={13} className="ml-auto shrink-0 text-amber-400/90" />
                        )}
                      </NavLink>
                    );
                  })()}

                  {/* Planos */}
                  <NavLink
                    to="/planos"
                    onPointerEnter={() => preloadRoute("/planos")}
                    onMouseEnter={(e) => handleGsbItemEnter(e, "Planos")}
                    className={`gm-gsb-item${location.pathname.startsWith("/planos") ? " on" : ""}`}
                  >
                    <Crown className="gm-gsb-ico" strokeWidth={1.85} />
                    <span className="gm-gsb-lab gm-gsb-fade">Planos</span>
                    {!isSuperAdmin && isExpired && (
                      <span className="gm-gsb-badge accent">!</span>
                    )}
                  </NavLink>

                  {/* Painel ADM (exclusivo SuperAdmin — logo após Planos) */}
                  {isSuperAdmin && (
                    <NavLink
                      to="/admin/usuarios"
                      onPointerEnter={() => preloadRoute("/admin/usuarios")}
                      onMouseEnter={(e) => handleGsbItemEnter(e, "Painel ADM")}
                      className={`gm-gsb-item${
                        location.pathname.startsWith("/admin") ? " on" : ""
                      }`}
                    >
                      <ShieldCheck className="gm-gsb-ico" strokeWidth={1.85} />
                      <span className="gm-gsb-lab gm-gsb-fade">Painel ADM</span>
                    </NavLink>
                  )}

                  {/* Configurações */}
                  <NavLink
                    to="/configuracoes"
                    onPointerEnter={() => preloadRoute("/configuracoes")}
                    onMouseEnter={(e) => handleGsbItemEnter(e, "Configurações")}
                    className={`gm-gsb-item${
                      location.pathname.startsWith("/configuracoes") ? " on" : ""
                    }`}
                  >
                    <Settings className="gm-gsb-ico" strokeWidth={1.85} />
                    <span className="gm-gsb-lab gm-gsb-fade">Configurações</span>
                  </NavLink>
                  </div>

                  {/* Ações do Sistema (Modo Claro/Escuro, Atualizar, Sons do app, Sair) */}
                  <div className="gm-gsb-utils">
                    <div className="gm-gsb-sec">
                      <span className="gm-gsb-fade">SISTEMA</span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={colorMode === "light"}
                      onClick={toggleColorMode}
                      onMouseEnter={(e) =>
                        handleGsbItemEnter(
                          e,
                          colorMode === "light"
                            ? "Modo Claro ativo (clique para Escuro)"
                            : "Modo Escuro ativo (clique para Claro)"
                        )
                      }
                      className="gm-gsb-item"
                    >
                      {colorMode === "light" ? (
                        <Sun className="gm-gsb-ico text-[var(--gm-primary,#FE540B)]" strokeWidth={1.95} />
                      ) : (
                        <Moon className="gm-gsb-ico" strokeWidth={1.85} />
                      )}
                      <span className="gm-gsb-lab gm-gsb-fade">
                        {colorMode === "light" ? "Modo Claro" : "Modo Escuro"}
                      </span>
                      <span
                        className={`gm-gsb-switch${colorMode === "light" ? " is-light" : ""}`}
                        aria-hidden="true"
                      >
                        <span className="gm-gsb-switch-knob" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={handleSyncClick}
                      onMouseEnter={(e) => handleGsbItemEnter(e, "Atualizar / Sincronizar")}
                      className="gm-gsb-item"
                    >
                      <RefreshCw
                        className={`gm-gsb-ico${isSyncing ? " animate-spin" : ""}`}
                        strokeWidth={1.85}
                      />
                      <span className="gm-gsb-lab gm-gsb-fade">Atualizar</span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleUiSounds}
                      onMouseEnter={(e) =>
                        handleGsbItemEnter(
                          e,
                          uiSoundsActive ? "Sons do app: Ligados" : "Sons do app: Desligados"
                        )
                      }
                      className="gm-gsb-item"
                    >
                      {uiSoundsActive ? (
                        <Volume2 className="gm-gsb-ico" strokeWidth={1.85} />
                      ) : (
                        <VolumeX className="gm-gsb-ico opacity-60" strokeWidth={1.85} />
                      )}
                      <span className="gm-gsb-lab gm-gsb-fade">Sons do app</span>
                      <span className={`gm-gsb-badge${uiSoundsActive ? " accent" : ""}`}>
                        {uiSoundsActive ? "On" : "Off"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={signOut}
                      onMouseEnter={(e) => handleGsbItemEnter(e, "Sair da conta")}
                      className="gm-gsb-item gm-gsb-item--danger"
                    >
                      <LogOut className="gm-gsb-ico" strokeWidth={1.85} />
                      <span className="gm-gsb-lab gm-gsb-fade">Sair</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* PANE 2: SUB-VIEW DE NOTIFICAÇÕES */}
              <div className="gm-gsb-pane m">
                <div className="gm-gsb-mhead">
                  <button
                    type="button"
                    onClick={() => setSidebarMsgsOpen(false)}
                    className="gm-gsb-back"
                    aria-label="Voltar ao menu"
                  >
                    <ChevronLeft size={20} strokeWidth={2.2} />
                  </button>
                  <div className="min-w-0">
                    <h2>Notificações</h2>
                    <p>
                      {unreadCount > 0
                        ? `${unreadCount} ${unreadCount === 1 ? "não lida" : "não lidas"}`
                        : "Tudo em dia"}
                    </p>
                  </div>
                </div>

                <div className="gm-gsb-msglist space-y-1">
                  {notifications.slice(0, 6).map((n, idx) => {
                    const { Icon: NotifIcon, tone } = resolveNotificationVisual(n);
                    const cleanTitle = stripLeadingNotifEmoji(n.title || "Notificação");
                    return (
                      <div
                        key={`${n.id}-${idx}`}
                        onClick={() => toggleRead(n.id)}
                        className={`gm-gsb-msg ${n.read ? "is-read" : ""}`}
                        style={{ opacity: n.read ? 0.64 : 1 }}
                        title="Clique para alternar lida/não lida"
                      >
                        <div className={`gm-gsb-ini gm-notif-glass-orb gm-notif-glass-orb--${tone}`}>
                          <NotifIcon size={18} strokeWidth={2.1} className="relative z-10" />
                          {!n.read && <span className="gm-notif-glass-dot" aria-hidden="true" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <b>{cleanTitle}</b>
                          <span>{n.message}</span>
                        </div>
                        <time>{n.time}</time>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSidebarMsgsOpen(false);
                    setShowUpdateModal(true);
                  }}
                  className="gm-gsb-new"
                >
                  Abrir central completa
                </button>
              </div>
            </div>
          </div>

          {/* Botão circular branco saliente de expandir/recolher */}
          <button
            type="button"
            id="sbToggle"
            onClick={toggleSidebar}
            className="gm-gsb-tog"
            title={collapsed ? "Expandir menu" : "Encolher menu"}
            aria-label={collapsed ? "Expandir menu" : "Encolher menu"}
          >
            <ChevronRight size={18} strokeWidth={2.6} />
          </button>
        </nav>
      </aside>

      {/* Tooltip Flutuante Frosted quando a Glass Sidebar está recolhida */}
      {typeof document !== "undefined" &&
        collapsed &&
        gsbTip.visible &&
        createPortal(
          <div
            className="gm-gsb-tip hidden md:block"
            style={{
              opacity: 1,
              transform: `translate(${gsbTip.x}px, ${gsbTip.y}px)`,
            }}
          >
            {gsbTip.text}
          </div>,
          document.body
        )}

      <main
        ref={setMainRefs}
        className="gm-main flex-1 min-w-0 flex flex-col items-center justify-start h-full min-h-0 overflow-y-auto w-full p-0 relative"
      >
        <div className="gm-container w-full max-w-[1600px] mx-auto flex flex-col items-stretch pl-[max(14px,env(safe-area-inset-left,0px))] pr-[max(14px,env(safe-area-inset-right,0px))] sm:px-5 lg:px-7 xl:px-8 pt-[calc(68px+env(safe-area-inset-top,0px))] md:pt-[76px] lg:pt-[80px] pb-[calc(124px+env(safe-area-inset-bottom,0px))] md:pb-20 relative z-10">
          {children}
          {/* Barra Oficial de Créditos consistente no final de todas as páginas no mobile */}
          <OfficialFooterBar variant="inline" className="md:hidden pt-4 pb-1" />
        </div>
      </main>
      
      {/* FLOATING ACTION & SCROLL INDICATORS */}
      {createPortal(
        <>
          {/* WHATSAPP SUPPORT BUTTON (EXCLUSIVO NA PÁGINA DO DASHBOARD NO CANTO INFERIOR DIREITO) */}
          <AnimatePresence>
            {location.pathname === "/" && (
              <motion.div
                key="dashboard-whatsapp-floating-btn"
                initial={{ scale: 0.85, opacity: 0, y: 8 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.85, opacity: 0, y: 8 }}
                transition={{ type: "spring", damping: 32, stiffness: 580, mass: 0.55 }}
                className={`fixed right-3.5 md:right-7 z-[10002] pointer-events-auto transition-[bottom] duration-250 ${
                  mobileScrollCompact
                    ? "bottom-[calc(max(env(safe-area-inset-bottom,0px),14px)+74px)] md:bottom-[68px]"
                    : "bottom-[calc(max(env(safe-area-inset-bottom,0px),14px)+86px)] md:bottom-[68px]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    openWhatsapp("5598981120686", "Olá! CardDigital GM, preciso de outras informações.");
                  }}
                  className="gm-floating-whatsapp-btn !p-0 flex items-center justify-center w-11 h-11 md:w-12 md:h-12 rounded-full md:rounded-[16px] bg-[#25D366] hover:bg-[#22c55e] text-white border border-white/20 md:border-[#16A34A] shadow-[0_10px_24px_-8px_rgba(37,211,102,0.55)] active:scale-[0.94] transition-[background-color,transform] duration-150 cursor-pointer focus:outline-none"
                  aria-label="Ajuda via WhatsApp"
                  title="Ajuda via WhatsApp"
                >
                  <WhatsAppIcon size={21} className="text-white shrink-0 pointer-events-none md:w-6 md:h-6" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* SCROLL INDICATOR ARROWS (CENTERED VERTICALLY IN THE MIDDLE OF THE SCREEN ON THE RIGHT - HIDDEN ON SMALL MOBILE TO AVOID TOUCH OVERLAP) */}
          <div 
            className="hidden sm:flex fixed right-2.5 md:right-4 top-1/2 -translate-y-1/2 z-[10001] flex-col items-center gap-2 pointer-events-none select-none" 
            style={{ zIndex: 10001 }}
          >
              {/* BACK TO TOP ARROW (PURE CHEVRON STROKE) */}
              <button
                onClick={() => {
                  const activeEl = document.querySelector('[data-active-scroll="true"]');
                  if (activeEl) {
                    activeEl.scrollTo({ top: 0, behavior: "smooth" });
                  } else {
                    const scrollableElements = document.querySelectorAll('.overflow-y-auto, .gm-main, [style*="overflow-y: auto"], [style*="overflowY: auto"]');
                    scrollableElements.forEach(el => el.scrollTo({ top: 0, behavior: "smooth" }));
                  }
                }}
                className={`transition-all duration-300 flex items-center justify-center p-1.5 bg-transparent border-0 shadow-none pointer-events-auto cursor-pointer focus:outline-none group ${
                  canScrollUp ? "opacity-85 hover:opacity-100 scale-100" : "opacity-0 scale-75 pointer-events-none"
                }`}
                aria-label="Rolar para o topo"
                title="Rolar para o topo"
              >
                <ChevronUp 
                  size={34} 
                  strokeWidth={2.8} 
                  className="text-[var(--gm-primary,#FE540B)] group-active:scale-90 transition-transform duration-150" 
                />
              </button>

              {/* SCROLL DOWN ARROW (PURE CHEVRON STROKE) */}
              {location.pathname !== '/' && (
                <button 
                  onClick={() => {
                    let target = document.querySelector('[data-active-scroll="true"]') as HTMLElement;
                    if (!target) {
                      const elements = document.querySelectorAll('.overflow-y-auto, .gm-main, [style*="overflow-y: auto"], [style*="overflowY: auto"]');
                      for (let i = elements.length - 1; i >= 0; i--) {
                        const el = elements[i] as HTMLElement;
                        if (el.scrollHeight > el.clientHeight + 10) {
                          target = el;
                          break;
                        }
                      }
                    }
                    if (target) {
                      target.scrollBy({ top: Math.min(target.clientHeight * 0.7, 320), behavior: "smooth" });
                    }
                  }}
                  className={`transition-all duration-200 flex items-center justify-center p-1.5 bg-transparent border-0 shadow-none pointer-events-auto cursor-pointer focus:outline-none group ${
                    canScrollDown ? "opacity-85 hover:opacity-100 scale-100" : "opacity-0 scale-75 pointer-events-none"
                  }`}
                  aria-label="Rolar para baixo"
                  title="Rolar para baixo"
                >
                  <ChevronDown 
                    size={34} 
                    strokeWidth={2.8} 
                    className="text-[var(--gm-primary,#FE540B)] group-active:scale-90 transition-transform duration-150" 
                  />
                </button>
              )}
            </div>

          {/* HUD TOAST INDICADOR DE TROCA DE PÁGINA */}
          <AnimatePresence>
            {pageToast && (
              <motion.div
                initial={{ opacity: 0, y: -8, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -8, scale: 0.95 }}
                transition={{ duration: 0.18 }}
                className="fixed top-[72px] left-1/2 -translate-x-1/2 z-[10000] pointer-events-none md:hidden"
              >
                <div className="gm-liquid-glass-surface flex items-center gap-2 px-4 py-1.5 rounded-full text-[var(--color-text-tertiary,#f2faf6)] text-[12px] font-semibold">
                  {pageToast.dir === "left" && <ChevronLeft size={14} className="text-[var(--color-text-inverse,#c4f5ec)]" />}
                  <span className="tracking-[-0.01em] whitespace-nowrap">{pageToast.label}</span>
                  {pageToast.dir === "right" && <ChevronRight size={14} className="text-[var(--color-text-inverse,#c4f5ec)]" />}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </>,
        document.body
      )}

      {typeof document !== "undefined" &&
        createPortal(
          <OfficialFooterBar
            sidebarWidth={sidebarWidth}
            variant="workspace"
          />,
          document.body
        )}
      <BottomNav
        compact={mobileScrollCompact}
        onExpandRequest={() => setCompactSafe(false)}
        onOpenSearch={() => setShowSmartSearch(true)}
      />
      {showSmartSearch && (
        <Suspense fallback={null}>
          <SmartSearchModal
            isOpen={showSmartSearch}
            onClose={() => setShowSmartSearch(false)}
          />
        </Suspense>
      )}
      <ToastHost />

      {/* UPDATE DIALOG MODAL (NOTIFICAÇÕES CENTER EXPANDIDO) */}
      {showUpdateModal && (
        <div 
          className="fixed inset-0 z-[1000000] flex items-center justify-center p-3 sm:p-6 bg-black/75 backdrop-blur-sm animate-fade-in" 
          style={{ zIndex: 1000000 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowUpdateModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="relative w-full max-w-2xl rounded-[24px] border border-[var(--color-border-default)] bg-[var(--color-surface-raised,#121318)] gm-modal overflow-hidden p-5 sm:p-6 flex flex-col gap-4 text-[var(--color-text-primary,#f1f7f5)] font-sans max-h-[90vh]"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 shrink-0 pb-4 border-b border-[var(--color-border-default)] relative z-10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full gm-notif-glass-orb gm-notif-glass-orb--primary flex items-center justify-center relative shrink-0">
                  <Bell size={19} strokeWidth={2.1} className="relative z-10" />
                  {unreadCount > 0 && (
                    <span className="gm-notif-glass-dot" aria-hidden="true" />
                  )}
                </div>
                <div className="text-left min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-bold text-[17px] sm:text-[18px] tracking-[-0.02em] text-[var(--color-text-tertiary,#f2faf6)] mb-0">
                      Notificações
                    </h3>
                    <span className="text-[11.36px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--color-surface-elevated,#172227)] border border-[var(--color-border-default)] text-[var(--color-text-secondary,#a2bfb7)]">
                      Central Push
                    </span>
                  </div>
                  <span className="text-[12.32px] font-normal text-[var(--color-text-secondary,#a2bfb7)]">
                    {unreadCount > 0 ? `${unreadCount} pendentes` : "Tudo em dia"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="w-9 h-9 rounded-full bg-[var(--color-surface-elevated,#172227)] hover:bg-[#1b282e] border border-[var(--color-border-default)] flex items-center justify-center transition-colors text-[var(--color-text-secondary,#a2bfb7)] hover:text-[var(--color-text-tertiary,#f2faf6)] shrink-0 cursor-pointer"
                onClick={() => setShowUpdateModal(false)}
                title="Fechar Notificações"
                aria-label="Fechar Notificações"
              >
                <X size={16} strokeWidth={2.2} />
              </button>
            </div>

            {/* Botão de Check-in de Notificações nos 4 Estados */}
            <button
              type="button"
              onClick={() => {
                setShowUpdateModal(false);
                setShowCheckinModal(true);
              }}
              className="w-full py-3 px-4 rounded-[14px] border border-[var(--gm-primary)]/30 bg-[var(--gm-primary)]/12 hover:bg-[var(--gm-primary)]/18 text-[13px] font-semibold text-[#F5F5F7] flex items-center justify-between gap-2 active:scale-[0.985] transition-[background-color,border-color,transform] duration-150 cursor-pointer shrink-0 relative z-10"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Radio size={15} className="text-[var(--gm-primary)] shrink-0" />
                <span className="tracking-[-0.01em] truncate">Check-in de Notificações (4 Estados)</span>
              </span>
              <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 font-semibold shrink-0 hidden sm:inline-block">
                Aberto · Minimizado · 2º Plano · Fechado
              </span>
            </button>

            {/* Apple iOS Segmented Control Filter Bar */}
            <div className="flex items-center gap-1 bg-white/[0.06] rounded-[12px] p-1 shrink-0 relative z-10">
              <button
                type="button"
                aria-pressed={activeTab === "todas"}
                data-selected={activeTab === "todas"}
                onClick={() => setActiveTab("todas")}
                className={`h-8 px-3 rounded-[9px] text-center text-[12.5px] font-semibold tracking-[-0.01em] transition-all flex-1 cursor-pointer whitespace-nowrap ${
                  activeTab === "todas"
                    ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                    : "text-[#A1A1A6] hover:text-[#F5F5F7]"
                }`}
              >
                Todas
              </button>
              <button
                type="button"
                aria-pressed={activeTab === "nao_lidas"}
                data-selected={activeTab === "nao_lidas"}
                onClick={() => setActiveTab("nao_lidas")}
                className={`h-8 px-3 rounded-[9px] text-center text-[12.5px] font-semibold tracking-[-0.01em] transition-all flex-1 cursor-pointer whitespace-nowrap ${
                  activeTab === "nao_lidas"
                    ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                    : "text-[#A1A1A6] hover:text-[#F5F5F7]"
                }`}
              >
                Não lidas
              </button>
              <button
                type="button"
                aria-pressed={activeTab === "diretas"}
                data-selected={activeTab === "diretas"}
                onClick={() => setActiveTab("diretas")}
                className={`h-8 px-3 rounded-[9px] text-center text-[12.5px] font-semibold tracking-[-0.01em] transition-all flex-1 cursor-pointer whitespace-nowrap ${
                  activeTab === "diretas"
                    ? "bg-[var(--gm-primary,#FE540B)] text-white shadow-sm"
                    : "text-[#A1A1A6] hover:text-[#F5F5F7]"
                }`}
              >
                Diretas
              </button>
            </div>

            {/* Marcar todas como lidas Button */}
            {unreadCount > 0 && (
              <div className="flex justify-end shrink-0 px-0.5 relative z-10">
                <button
                  type="button"
                  onClick={markAllAsRead}
                  className="text-[12.5px] font-semibold text-[var(--gm-primary)] hover:opacity-85 tracking-[-0.01em] flex items-center gap-1.5 cursor-pointer"
                >
                  <Check size={14} className="stroke-[2.5]" />
                  Marcar todas como lidas
                </button>
              </div>
            )}

            {/* Notifications Feed Viewport */}
            <div className="overflow-y-auto pr-0.5 space-y-2.5 max-h-[380px] no-scrollbar text-left flex-1 min-h-[220px] flex flex-col relative z-10">
              {filteredNotifications.length > 0 ? (
                <div className="space-y-2.5 w-full">
                  {filteredNotifications.map((noti, idx) => {
                    const { Icon: NotifIcon, tone } = resolveNotificationVisual(noti);
                    const cleanTitle = stripLeadingNotifEmoji(noti.title || "Notificação");
                    return (
                      <div
                        key={`${noti.id}-${idx}`}
                        onClick={() => toggleRead(noti.id)}
                        className={`group relative p-3.5 border rounded-[16px] hover:bg-white/[0.06] transition-colors flex gap-3.5 cursor-pointer select-none ${
                          noti.read
                            ? "bg-white/[0.02] border-white/[0.06] opacity-75"
                            : "bg-white/[0.05] border-white/[0.11] hover:border-[var(--gm-primary)]/45"
                        }`}
                      >
                        {/* Badge Icon — Círculo iOS Liquid Glass */}
                        <div className="shrink-0 mt-0.5">
                          <div
                            className={`w-10 h-10 rounded-full gm-notif-glass-orb gm-notif-glass-orb--${tone} ${
                              noti.read ? "is-read" : ""
                            }`}
                          >
                            <NotifIcon size={18} strokeWidth={2.1} className="relative z-10" />
                            {!noti.read && <span className="gm-notif-glass-dot" aria-hidden="true" />}
                          </div>
                        </div>

                        <div className="flex-1 space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 pb-1 border-b border-white/[0.07]">
                            {appSettings?.company_logo_url ? (
                              <img src={appSettings.company_logo_url} alt={appSettings?.company_name || "Empresa"} className="w-4 h-4 object-contain rounded-[4px] shrink-0" />
                            ) : (
                              <div className="w-4 h-4 rounded-[4px] bg-[var(--gm-primary)]/20 text-[var(--gm-primary)] flex items-center justify-center text-[10px] font-bold uppercase shrink-0">
                                {appSettings?.company_name ? appSettings.company_name.substring(0, 2) : "GM"}
                              </div>
                            )}
                            <span className="text-[11.5px] font-semibold text-[var(--gm-primary)] truncate">
                              {appSettings?.company_name || "GM Edificação"}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <h4 className={`text-[13.5px] font-semibold tracking-[-0.01em] ${noti.read ? "text-[#A1A1A6]" : "text-[#F5F5F7]"}`}>
                              {cleanTitle}
                            </h4>
                            <span className="text-[11px] text-[#8E8E93] shrink-0 tabular-nums">
                              {noti.time}
                            </span>
                          </div>
                          <p className={`text-[12.5px] leading-relaxed break-words pr-1 ${noti.read ? "text-[#8E8E93]" : "text-[#CBD5E1]"}`}>
                            {noti.message}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-10 px-4 text-center space-y-3 my-auto mx-auto w-full h-full min-h-[200px]">
                  <div className="w-12 h-12 rounded-[14px] bg-white/[0.06] border border-white/[0.09] flex items-center justify-center text-[#8E8E93]">
                    <Bell size={22} />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-[14px] font-semibold text-[#F5F5F7]">Tudo em dia</h4>
                    <p className="text-[12.5px] text-[#8E8E93] leading-relaxed">Você não possui notificações nesta aba.</p>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="shrink-0 border-t border-white/[0.08] pt-3.5 flex items-center justify-between text-[12px] text-[#8E8E93] relative z-10">
              <span className="flex items-center gap-1.5">
                <span className="text-[#F5F5F7] font-semibold">CardDigital</span>
                <span className="text-[var(--gm-primary)] font-bold">GM</span>
                <span aria-hidden="true">·</span>
                <span>Notificações</span>
              </span>
              <button
                type="button"
                className="h-9 px-4 bg-white/[0.08] hover:bg-white/[0.14] text-[#F5F5F7] rounded-[11px] text-[12.5px] font-semibold transition-colors shrink-0 cursor-pointer whitespace-nowrap"
                onClick={() => setShowUpdateModal(false)}
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
      <WhatsAppSelectorModal />
      {showCheckinModal && (
        <Suspense fallback={null}>
          <NotificationCheckinModal
            isOpen={showCheckinModal}
            onClose={() => setShowCheckinModal(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
