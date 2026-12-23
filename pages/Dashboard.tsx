import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Download,
  Plus,
  Users,
  ArrowUpRight,
  Loader2,
  Wallet,
  FileText,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Receipt,
  ShoppingCart,
  StickyNote,
  Smartphone,
  Crown,
  ShieldCheck,
  TrendingUp,
  Calendar,
  Camera,
  Bell,
  Settings,
  Lock,
  CheckCircle2,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import { useAuth, MASTER_TENANT_ID } from "../store/AuthContext";
import { pushToast } from "../store/toast";
import { fetchSettingsSupabase, readSettingsLocal, AppSettings } from "../lib/settings";
import { readBudgetsLocal, writeBudgetsLocal } from "../lib/budgetsCache";
import { MediaDownloader } from "../components/media/MediaDownloader";
import { usePlanAccess } from "../hooks/usePlanAccess";
import PlanLockedNotice from "../components/plans/PlanLockedNotice";
import { FeatureKey, PlanId } from "../lib/subscriptionPlans";
import { preloadRoute } from "../lib/routePreloader";
import { getPageCache, setPageCache } from "../lib/pageDataCache";
import {
  createElasticQuickSymbiosis,
  ElasticQuickSymbiosisController,
} from "../lib/liquidGlassEngine";
import {
  CarouselBannerSlotId,
  resolveBannerVariantForViewport,
} from "../lib/globalBanners";
import { useGlobalBanners } from "../store/GlobalBannersContext";
import {
  BannerEditPencilButton,
  BannerSlotIcon,
  TopBannerBackground,
} from "../components/banners/GlobalBannerOverlay";
import DashboardPlansCarousel from "../components/plans/DashboardPlansCarousel";

function formatPhoneBR(value: string) {
  const digits = (value || "").replace(/\D/g, "").slice(0, 11);
  if (!digits) return "";
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function getGreeting(d: Date) {
  const hour = d.getHours();
  if (hour < 12) return "Bom dia,";
  if (hour < 18) return "Boa tarde,";
  return "Boa noite,";
}

function formatShortDatePill(d: Date) {
  const weekday = d
    .toLocaleDateString("pt-BR", { weekday: "short" })
    .replace(/\.$/, "")
    .replace(/^(\p{L})/u, (m) => m.toUpperCase());
  const day = String(d.getDate()).padStart(2, "0");
  const month = d
    .toLocaleDateString("pt-BR", { month: "short" })
    .replace(/\.$/, "")
    .replace(/^(\p{L})/u, (m) => m.toUpperCase());
  return `${weekday}., ${day} De ${month}.`;
}

function formatWeekRangeLabel(days: Date[]) {
  if (days.length < 7) return "";
  const first = days[0];
  const last = days[6];
  const d1 = String(first.getDate()).padStart(2, "0");
  const d2 = String(last.getDate()).padStart(2, "0");
  const month = last
    .toLocaleDateString("pt-BR", { month: "long" })
    .replace(/^(\p{L})/u, (m) => m.toUpperCase());
  return `${d1} A ${d2} De ${month} De ${last.getFullYear()}`;
}

function toDayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatSelectedDayHeading(dayKey: string) {
  const [y, m, d] = dayKey.split("-").map(Number);
  if (!y || !m || !d) return dayKey;
  const dt = new Date(y, m - 1, d);
  const weekday = dt
    .toLocaleDateString("pt-BR", { weekday: "long" })
    .replace(/^(\p{L})/u, (ch) => ch.toUpperCase());
  const month = dt
    .toLocaleDateString("pt-BR", { month: "long" })
    .replace(/^(\p{L})/u, (ch) => ch.toUpperCase());
  return `${weekday}, ${String(d).padStart(2, "0")} de ${month}`;
}

function formatTimeShort(iso?: string | null) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

interface DayActivityItem {
  id: string;
  kind: "budget" | "client" | "expense" | "note";
  title: string;
  subtitle: string;
  categoryLabel: string;
  valueText?: string;
  timeText?: string;
  timestamp: number;
  to: string;
}

interface BudgetRow {
  id: string;
  client_name: string;
  service_name: string;
  total_amount: number;
  status: string;
  created_at?: string;
}

interface PendingAlert {
  kind: "expense" | "budget" | "clear";
  text: string;
  to: string;
}

const DashboardLiveClock = React.memo(function DashboardLiveClock() {
  const [timeStr, setTimeStr] = useState<string>(() =>
    new Date().toLocaleTimeString("pt-BR", { hour12: false })
  );

  useEffect(() => {
    let timerId: number | null = null;

    const updateClock = () => {
      if (document.hidden) return;
      const next = new Date().toLocaleTimeString("pt-BR", { hour12: false });
      setTimeStr((prev) => (prev === next ? prev : next));
    };

    const start = () => {
      if (timerId !== null) window.clearInterval(timerId);
      timerId = window.setInterval(updateClock, 1000);
    };

    const onVisibility = () => {
      if (!document.hidden) {
        updateClock();
      }
    };

    start();
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (timerId !== null) window.clearInterval(timerId);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return (
    <span className="gm-hero-badge-glass inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-bold tabular-nums tracking-[0.02em] leading-snug">
      {timeStr}
    </span>
  );
});

interface DashboardFinancialSlide {
  slotId: CarouselBannerSlotId;
  label: string;
  value: string;
  sub: string;
  icon: any;
  to: string;
  leftBg: string;
  rightBg: string;
  accentDark: string;
  accentLight: string;
  rgb: string;
}

const DashboardFinancialCarousel = React.memo(function DashboardFinancialCarousel({
  slides,
  globalBannerSlots,
  isMobileViewport,
  onNavigate,
  onExport,
  exporting,
  consolidatedAllowed,
}: {
  slides: DashboardFinancialSlide[];
  globalBannerSlots: Record<string, any>;
  isMobileViewport: boolean;
  onNavigate: (to: string) => void;
  onExport: () => void;
  exporting: boolean;
  consolidatedAllowed: boolean;
}) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [slideDir, setSlideDir] = useState(1);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const isDraggingSlideRef = useRef(false);

  const goToSlide = useCallback(
    (nextIdx: number, forcedDir?: number) => {
      const len = slides.length || 1;
      const normalized = ((nextIdx % len) + len) % len;
      setActiveSlide((prev) => {
        setSlideDir(forcedDir ?? (normalized >= prev ? 1 : -1));
        return normalized;
      });
    },
    [slides.length]
  );

  useEffect(() => {
    if (carouselPaused || slides.length <= 1) return;
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      setSlideDir(1);
      setActiveSlide((prev) => (prev + 1) % slides.length);
    }, 3000);
    return () => window.clearInterval(interval);
  }, [carouselPaused, slides.length]);

  const currentSlide = slides[activeSlide] || slides[0];
  if (!currentSlide) return null;

  const SlideIcon = currentSlide.icon;
  const currentSlideBanner = resolveBannerVariantForViewport(
    globalBannerSlots[currentSlide.slotId],
    isMobileViewport
  );

  return (
    <section
      aria-label="Indicadores financeiros"
      className="space-y-3.5"
      onMouseEnter={() => setCarouselPaused(true)}
      onMouseLeave={() => setCarouselPaused(false)}
      onFocus={() => setCarouselPaused(true)}
      onBlur={() => setCarouselPaused(false)}
    >
      <div className="gm-dashboard-carousel-shell relative overflow-hidden rounded-[22px] sm:rounded-[24px] border border-[var(--gm-primary,#FE540B)]/35 bg-[#111216] min-h-[156px] sm:min-h-[214px] select-none touch-pan-y">
        <AnimatePresence mode="popLayout" initial={false} custom={slideDir}>
          <motion.div
            key={currentSlide.label}
            custom={slideDir}
            initial={{ x: slideDir > 0 ? "100%" : "-100%", opacity: 0.35 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: slideDir > 0 ? "-100%" : "100%", opacity: 0.35 }}
            transition={{ duration: 0.52, ease: [0.22, 1, 0.36, 1] }}
            drag="x"
            dragDirectionLock
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.28}
            onDragStart={() => {
              isDraggingSlideRef.current = true;
              setCarouselPaused(true);
            }}
            onDragEnd={(_event, info) => {
              const swipedLeft = info.offset.x < -48 || info.velocity.x < -300;
              const swipedRight = info.offset.x > 48 || info.velocity.x > 300;
              if (swipedLeft) {
                goToSlide(activeSlide + 1, 1);
              } else if (swipedRight) {
                goToSlide(activeSlide - 1, -1);
              }
              setCarouselPaused(false);
              window.setTimeout(() => {
                isDraggingSlideRef.current = false;
              }, 120);
            }}
            onClick={() => {
              if (isDraggingSlideRef.current) return;
              onNavigate(currentSlide.to);
            }}
            role="button"
            tabIndex={0}
            data-no-scale="true"
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onNavigate(currentSlide.to);
              } else if (e.key === "ArrowRight") {
                goToSlide(activeSlide + 1, 1);
              } else if (e.key === "ArrowLeft") {
                goToSlide(activeSlide - 1, -1);
              }
            }}
            className={`gm-dashboard-carousel-slide w-full min-h-[156px] sm:min-h-[214px] ${currentSlide.leftBg} grid grid-cols-2 items-stretch cursor-grab active:cursor-grabbing select-none touch-pan-y group`}
            title="Arraste para o lado para alternar ou clique para ver detalhes"
          >
            {/* Metade Esquerda: Métrica Principal */}
            <div
              style={
                {
                  "--qa-accent": currentSlide.accentDark,
                  "--qa-accent-light": currentSlide.accentLight,
                  "--qa-rgb": currentSlide.rgb,
                } as React.CSSProperties
              }
              className="p-4 sm:p-8 flex flex-col justify-center gap-1 sm:gap-1.5 relative z-10 pointer-events-none min-w-0"
            >
              <span className="gm-semantic-label text-[11.5px] sm:text-[13.5px] font-bold tracking-[-0.01em] truncate">
                {currentSlide.label}
              </span>
              <div className="text-[clamp(1.42rem,5.8vw,2.75rem)] font-extrabold text-white tracking-[-0.032em] tabular-nums leading-[1.08] truncate">
                {currentSlide.value}
              </div>
              <span className="text-[11px] sm:text-[13px] font-medium text-white/60 mt-0.5 leading-snug line-clamp-2 sm:truncate">
                {currentSlide.sub}
              </span>
            </div>

            {/* Metade Direita: Imagem Personalizada do ADM ou Painel Visual Semântico */}
            <div
              style={
                {
                  "--qa-accent": currentSlide.accentDark,
                  "--qa-accent-light": currentSlide.accentLight,
                  "--qa-rgb": currentSlide.rgb,
                } as React.CSSProperties
              }
              className={`gm-dashboard-carousel-right ${currentSlideBanner?.url ? "has-custom-bg" : ""} relative self-stretch h-full overflow-hidden min-h-[156px] sm:min-h-[214px] flex items-center justify-center ${currentSlide.rightBg} border-l border-white/[0.08] pointer-events-none`}
            >
              {currentSlideBanner?.url ? (
                <>
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-cover bg-no-repeat will-change-transform"
                    style={{
                      backgroundImage: `url("${currentSlideBanner.url}")`,
                      backgroundPosition: `${currentSlideBanner.posX}% ${currentSlideBanner.posY}%`,
                      transform: `scale(${Math.max(1, currentSlideBanner.zoom || 1)})`,
                      transformOrigin: `${currentSlideBanner.posX}% ${currentSlideBanner.posY}%`,
                    }}
                  />
                  <img
                    src={currentSlideBanner.url}
                    alt={currentSlide.label}
                    draggable={false}
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="gm-banner-fill-img absolute inset-0 w-full h-full object-cover will-change-transform transition-transform duration-500"
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                      objectPosition: `${currentSlideBanner.posX}% ${currentSlideBanner.posY}%`,
                      transform: `scale(${Math.max(1, currentSlideBanner.zoom || 1)})`,
                      transformOrigin: `${currentSlideBanner.posX}% ${currentSlideBanner.posY}%`,
                    }}
                  />
                  <div
                    className="absolute inset-0"
                    style={{
                      background:
                        "linear-gradient(180deg, rgba(10,12,18,0.06) 0%, rgba(10,12,18,0.44) 100%)",
                    }}
                  />
                  <span className="gm-carousel-img-cta hidden sm:inline-flex absolute bottom-3.5 left-3.5 z-10 px-3.5 py-1.5 rounded-full bg-[#0B0C10]/78 border border-white/18 text-[12px] font-semibold text-white items-center gap-1.5">
                    Ver detalhes <ArrowUpRight size={13.5} className="text-[var(--gm-accent,#FF7A38)]" />
                  </span>
                </>
              ) : (
                <div className="p-3.5 sm:p-8 flex flex-col items-center gap-1.5 sm:gap-2.5">
                  <div className="gm-semantic-icon-badge w-12 h-12 sm:w-16 sm:h-16 rounded-[15px] sm:rounded-[20px] flex items-center justify-center group-hover:scale-105 transition-transform">
                    <SlideIcon size={22} strokeWidth={2} className="gm-semantic-icon sm:w-7 sm:h-7" />
                  </div>
                  <span className="text-[11.5px] sm:text-[13px] font-semibold text-white/85 group-hover:text-white inline-flex items-center gap-1 transition-colors whitespace-nowrap">
                    Ver detalhes <ArrowUpRight size={13} className="gm-semantic-icon" />
                  </span>
                </div>
              )}
            </div>
          </motion.div>
        </AnimatePresence>

        <BannerEditPencilButton
          slotId={currentSlide.slotId}
          group="carousel"
        />
      </div>

      {/* Paginação em pontos centralizada com barra de progresso 3s + botão Exportar Relatório */}
      <div className="relative flex items-center justify-between sm:justify-center gap-2.5 min-h-[34px] px-0.5 pr-[52px] sm:pr-0">
        <div className="flex items-center justify-center gap-1.5 sm:gap-2" role="tablist" aria-label="Alternar indicador">
          {slides.map((slide, idx) => {
            const active = idx === activeSlide;
            return (
              <button
                key={slide.label}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={slide.label}
                onClick={() => goToSlide(idx)}
                className={`gm-carousel-dot relative overflow-hidden h-[7px] rounded-full transition-all cursor-pointer ${
                  active
                    ? "w-7 sm:w-9 bg-white/20"
                    : "w-[7px] bg-white/20 hover:bg-[var(--gm-primary,#FE540B)]/60"
                }`}
              >
                {active && (
                  <span
                    key={`${activeSlide}-${carouselPaused ? "paused" : "run"}`}
                    className={`absolute inset-0 rounded-full bg-[var(--gm-primary,#FE540B)] ${
                      carouselPaused ? "" : "gm-carousel-progress-fill"
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onExport}
          disabled={exporting}
          className="gm-export-report-btn sm:absolute sm:right-0 h-8 sm:h-9 px-3 sm:px-4 rounded-full bg-[#16171E] hover:bg-[#1F212B] border border-[var(--color-border-default)] text-[11.5px] sm:text-[12.5px] font-semibold text-white inline-flex items-center justify-center gap-1.5 sm:gap-2 transition-colors cursor-pointer disabled:opacity-50 shrink-0 whitespace-nowrap"
          title={
            consolidatedAllowed
              ? "Exportar Relatório Consolidado em PDF"
              : "Exclusivo do Plano Profissional"
          }
        >
          {exporting ? (
            <Loader2 size={13.5} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
          ) : !consolidatedAllowed ? (
            <Lock size={13} className="text-amber-400" />
          ) : (
            <Download size={13.5} className="text-[var(--gm-primary,#FE540B)]" />
          )}
          <span>Exportar relatório</span>
        </button>
      </div>
    </section>
  );
});

export default function Dashboard() {
  const { user, tenantId } = useAuth();
  const { banners: globalBanners, isMobileViewport } = useGlobalBanners();
  const { subscription, canAccess, checkQuota, isExpired, isSuperAdmin } = usePlanAccess();
  const consolidatedAccess = canAccess("consolidated_pdf");
  const navigate = useNavigate();

  type DashboardSnapshot = {
    monthlyBudgetsCount: number;
    stats: {
      faturamentoMensal: number;
      orcametosAbertos: number;
      aguardando: number;
      ticketMedio: number;
      clientesAtivos: number;
    };
    recentBudgets: BudgetRow[];
    activitiesByDay: Record<string, DayActivityItem[]>;
    pendingAlert: PendingAlert;
  };
  const dashCacheKey = `dashboard:${tenantId || "anon"}`;
  const initialDashSnap = useMemo(
    () => getPageCache<DashboardSnapshot>(dashCacheKey),
    [dashCacheKey]
  );

  const [monthlyBudgetsCount, setMonthlyBudgetsCount] = useState(
    () => initialDashSnap?.monthlyBudgetsCount ?? 0
  );
  const [lockModal, setLockModal] = useState<{
    title: string;
    reason?: string;
    requiredPlan?: PlanId;
  } | null>(null);

  // App Settings (logo e nome da empresa)
  const [appSettings, setAppSettings] = useState<AppSettings | null>(() => readSettingsLocal());

  // Data/hora de referência (atualiza apenas quando muda hora/dia — evita re-render de toda a Dashboard a cada 1s)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const syncDateIfChanged = () => {
      if (document.hidden) return;
      const current = new Date();
      setNow((prev) =>
        prev.getHours() === current.getHours() &&
        prev.getDate() === current.getDate() &&
        prev.getMonth() === current.getMonth() &&
        prev.getFullYear() === current.getFullYear()
          ? prev
          : current
      );
    };
    const timer = window.setInterval(syncDateIfChanged, 30000);
    document.addEventListener("visibilitychange", syncDateIfChanged);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", syncDateIfChanged);
    };
  }, []);

  // Semana do calendário (offset em semanas)
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => toDayKey(new Date()));
  const [mobileCalendarOpen, setMobileCalendarOpen] = useState(false);
  const [mobileBudgetsOpen, setMobileBudgetsOpen] = useState(false);
  const [mobileQuickClientOpen, setMobileQuickClientOpen] = useState(false);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);

  // Cadastro rápido de cliente
  const [newClientName, setNewClientName] = useState("");
  const [newClientPhone, setNewClientPhone] = useState("");
  const [savingClient, setSavingClient] = useState(false);

  // Métricas reais do tenant
  const [stats, setStats] = useState(
    () =>
      initialDashSnap?.stats ?? {
        faturamentoMensal: 0,
        orcametosAbertos: 0,
        aguardando: 0,
        ticketMedio: 0,
        clientesAtivos: 0,
      }
  );

  const [recentBudgets, setRecentBudgets] = useState<BudgetRow[]>(
    () => initialDashSnap?.recentBudgets ?? []
  );
  const [activitiesByDay, setActivitiesByDay] = useState<Record<string, DayActivityItem[]>>(
    () => initialDashSnap?.activitiesByDay ?? {}
  );
  const [pendingAlert, setPendingAlert] = useState<PendingAlert>(
    () =>
      initialDashSnap?.pendingAlert ?? {
        kind: "clear",
        text: "Tudo em dia · Nenhum orçamento ou despesa em atraso hoje",
        to: "/financial",
      }
  );
  const [exporting, setExporting] = useState(false);

  // Dias da semana exibidos no card Calendário da Semana
  const weekDays = useMemo(() => {
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek = new Date(base);
    startOfWeek.setDate(base.getDate() - base.getDay() + weekOffset * 7);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(startOfWeek);
      d.setDate(startOfWeek.getDate() + i);
      return d;
    });
  }, [now.getFullYear(), now.getMonth(), now.getDate(), weekOffset]);

  const todayKey = toDayKey(now);
  const selectedDayActivities = useMemo(
    () => activitiesByDay[selectedDayKey] || [],
    [activitiesByDay, selectedDayKey]
  );

  useEffect(() => {
    async function loadDashboardData() {
      if (!tenantId) return;

      try {
        fetchSettingsSupabase(tenantId).then((s) => {
          if (s) setAppSettings(s);
        });

        const [budgetsRes, clientsRes, recentClientsRes, expensesRes, notesRes] = await Promise.all([
          supabase
            .from("budgets")
            .select("*")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          supabase
            .from("clients")
            .select("id", { count: "exact", head: true })
            .eq("tenant_id", tenantId)
            .is("deleted_at", null),
          supabase
            .from("clients")
            .select("id, name, phone, created_at, deleted_at")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(80),
          supabase
            .from("expenses")
            .select("id, description, amount, paid, due_date, created_at, deleted_at")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(80),
          supabase
            .from("notes")
            .select("id, title, content, created_at, deleted_at")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false })
            .limit(60),
        ]);

        let rawBudgets = budgetsRes.data;
        if (!rawBudgets || budgetsRes.error) {
          rawBudgets = readBudgetsLocal(tenantId) || [];
        } else {
          writeBudgetsLocal(rawBudgets, tenantId);
        }

        const seenBudgetIds = new Set<string>();
        const allBudgets = (rawBudgets || []).filter((b: any) => {
          if (!b || b.deleted_at || b.is_deleted === true) return false;
          if (String(b.status || "").toLowerCase() === "lixeira") return false;
          const bid = String(b.id || "");
          if (bid && seenBudgetIds.has(bid)) return false;
          if (bid) seenBudgetIds.add(bid);
          return true;
        });
        const nowDate = new Date();
        const curMonth = nowDate.getMonth();
        const curYear = nowDate.getFullYear();

        const curMonthCount = allBudgets.filter((b: any) => {
          const d = b.created_at ? new Date(b.created_at) : nowDate;
          return d.getMonth() === curMonth && d.getFullYear() === curYear;
        }).length;
        setMonthlyBudgetsCount(curMonthCount);

        // Constrói o histórico diário real (Orçamentos, Clientes, Despesas e Notas)
        const dayMap: Record<string, DayActivityItem[]> = {};
        const seenActivityIds = new Set<string>();
        const pushActivity = (iso: string | null | undefined, item: Omit<DayActivityItem, "timeText" | "timestamp">) => {
          if (!iso) return;
          if (seenActivityIds.has(item.id)) return;
          const d = new Date(iso);
          if (Number.isNaN(d.getTime())) return;
          seenActivityIds.add(item.id);
          const key = toDayKey(d);
          if (!dayMap[key]) dayMap[key] = [];
          dayMap[key].push({
            ...item,
            timeText: formatTimeShort(iso),
            timestamp: d.getTime(),
          });
        };

        allBudgets.forEach((b: any) => {
          const amount = Number(b.total_amount || b.total || 0);
          const statusRaw = String(b.status || "AGUARDANDO").toUpperCase();
          const statusLabel = statusRaw.includes("CONCL")
            ? "Concluído"
            : statusRaw.includes("APROV")
              ? "Aprovado"
              : statusRaw.includes("CANC")
                ? "Cancelado"
                : "Aguardando";
          pushActivity(b.created_at, {
            id: `budget-${b.id}`,
            kind: "budget",
            title: b.client_name || b.title || "Orçamento",
            subtitle: `Orçamento · ${statusLabel}`,
            categoryLabel: "Orçamento",
            valueText: amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
            to: `/budgets?highlight=${b.id}`,
          });
        });

        (recentClientsRes.data || [])
          .filter((c: any) => c && !c.deleted_at)
          .forEach((c: any) => {
            pushActivity(c.created_at, {
              id: `client-${c.id}`,
              kind: "client",
              title: c.name || "Novo cliente",
              subtitle: c.phone ? `Cliente cadastrado · ${formatPhoneBR(c.phone)}` : "Cliente cadastrado no CRM",
              categoryLabel: "Cliente",
              to: "/clients",
            });
          });

        (expensesRes.data || []).forEach((e: any) => {
          if (!e) return;
          const amount = Number(e.amount || 0);
          pushActivity(e.created_at || e.due_date, {
            id: `expense-${e.id}`,
            kind: "expense",
            title: e.description || "Despesa lançada",
            subtitle: e.paid ? "Despesa paga" : "Despesa pendente",
            categoryLabel: "Despesa",
            valueText: amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
            to: "/expenses",
          });
        });

        (notesRes.data || [])
          .filter((n: any) => n && !n.deleted_at)
          .forEach((n: any) => {
            const preview = String(n.content || "").replace(/<[^>]*>/g, "").trim();
            pushActivity(n.created_at, {
              id: `note-${n.id}`,
              kind: "note",
              title: n.title || preview.slice(0, 46) || "Anotação registrada",
              subtitle: preview ? preview.slice(0, 64) : "Nota registrada no workspace",
              categoryLabel: "Nota",
              to: "/notes",
            });
          });

        Object.keys(dayMap).forEach((k) => {
          dayMap[k].sort((a, b) => b.timestamp - a.timestamp);
        });
        setActivitiesByDay(dayMap);

        const mapped: BudgetRow[] = allBudgets.slice(0, 5).map((b: any) => ({
          id: b.id,
          client_name: b.client_name || b.title || b.customer_name || "Cliente",
          service_name:
            b.service_name ||
            b.category ||
            b.items?.[0]?.description ||
            b.items?.[0]?.name ||
            "Orçamento",
          total_amount: Number(b.total_amount || b.total || 0),
          status: (b.status || "AGUARDANDO").toUpperCase(),
          created_at: b.created_at,
        }));
        setRecentBudgets(mapped);

        let faturamento = 0;
        let abertos = 0;
        let aguardando = 0;
        let countAprovados = 0;
        let totalGeral = 0;
        let valorAguardando = 0;

        for (const b of allBudgets) {
          const status = (b.status || "").toString().toUpperCase().trim();
          const valor = Number(b.total_amount || b.total || 0);
          totalGeral += valor;

          if (
            status.includes("APROV") ||
            status.includes("CONCL") ||
            status.includes("FINAL") ||
            status.includes("PROD") ||
            status.includes("PRONTO")
          ) {
            faturamento += valor;
            countAprovados += 1;
          } else if (status.includes("AGUAR") || status.includes("ENVI")) {
            aguardando += 1;
            valorAguardando += valor;
          } else if (!status.includes("CANC")) {
            abertos += 1;
            valorAguardando += valor;
          }
        }

        const displayFaturamento =
          faturamento > 0
            ? faturamento
            : countAprovados === 0 && allBudgets.length > 0
              ? totalGeral
              : faturamento;
        const divisor = countAprovados > 0 ? countAprovados : allBudgets.length;
        const ticketMedio = divisor > 0 ? Math.round(displayFaturamento / divisor) : 0;
        const totalClientes = clientsRes.count || 0;

        const nextStats = {
          faturamentoMensal: displayFaturamento,
          orcametosAbertos: abertos,
          aguardando,
          ticketMedio,
          clientesAtivos: totalClientes,
        };
        setStats(nextStats);

        // Constrói o alerta inteligente real (despesas pendentes -> orçamentos aguardando -> tudo em dia)
        const unpaidExpenses = (expensesRes.data || []).filter((e: any) => e && e.paid === false);
        let nextPendingAlert: PendingAlert;
        if (unpaidExpenses.length > 0) {
          const first = unpaidExpenses[0];
          const amountText = Number(first.amount || 0).toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          });
          const extra =
            unpaidExpenses.length > 1
              ? ` · +${unpaidExpenses.length - 1} pendente(s)`
              : " · em aberto";
          nextPendingAlert = {
            kind: "expense",
            text: `Pagar: ${first.description || "Despesa"} · ${amountText}${extra}`,
            to: "/expenses",
          };
        } else if (aguardando + abertos > 0) {
          const totalPendText = valorAguardando.toLocaleString("pt-BR", {
            style: "currency",
            currency: "BRL",
          });
          nextPendingAlert = {
            kind: "budget",
            text: `Orçamentos aguardando aprovação: ${aguardando + abertos} · ${totalPendText}`,
            to: "/budgets",
          };
        } else {
          nextPendingAlert = {
            kind: "clear",
            text: "Tudo em dia · Nenhuma despesa atrasada ou pendência urgente hoje",
            to: "/financial",
          };
        }
        setPendingAlert(nextPendingAlert);

        setPageCache<DashboardSnapshot>(dashCacheKey, {
          monthlyBudgetsCount: curMonthCount,
          stats: nextStats,
          recentBudgets: mapped,
          activitiesByDay: dayMap,
          pendingAlert: nextPendingAlert,
        });
      } catch (err: any) {
        const errorMsg = err?.message || String(err);
        const isQuiet =
          errorMsg.includes("Failed to fetch") ||
          errorMsg.includes("tenant_memberships") ||
          errorMsg.includes("42501");
        if (!isQuiet) {
          console.warn("Aviso ao carregar dados do dashboard:", errorMsg);
        }
      }
    }

    loadDashboardData();

    const handleSettingsUpdate = (e: any) => {
      if (e?.detail) {
        setAppSettings(e.detail);
      } else if (tenantId) {
        fetchSettingsSupabase(tenantId).then((s) => {
          if (s) setAppSettings(s);
        });
      }
    };

    window.addEventListener("gm_settings_updated", handleSettingsUpdate);
    window.addEventListener("gm_theme_updated", handleSettingsUpdate);
    return () => {
      window.removeEventListener("gm_settings_updated", handleSettingsUpdate);
      window.removeEventListener("gm_theme_updated", handleSettingsUpdate);
    };
  }, [tenantId]);

  const handleOpenNewBudget = () => {
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove para criar novos orçamentos.",
        requiredPlan: "basico",
      });
      return;
    }
    const bQuota = checkQuota("budgets_monthly", monthlyBudgetsCount);
    if (!bQuota.allowed) {
      setLockModal({
        title: "Limite Mensal de Orçamentos Atingido",
        reason: bQuota.reason,
        requiredPlan: bQuota.requiredPlan || "intermediario",
      });
      return;
    }
    navigate("/budgets?new=true", { state: { openNew: Date.now() } });
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isExpired) {
      setLockModal({
        title: "Assinatura Expirada",
        reason: "Seu período de teste ou assinatura expirou. Renove para cadastrar novos clientes.",
        requiredPlan: "basico",
      });
      return;
    }
    const cQuota = checkQuota("clients", stats.clientesAtivos);
    if (!cQuota.allowed) {
      setLockModal({
        title: "Limite de Clientes Atingido",
        reason: cQuota.reason,
        requiredPlan: cQuota.requiredPlan || "intermediario",
      });
      return;
    }
    if (!newClientName.trim()) {
      pushToast({ title: "Informe o nome do cliente", type: "error" });
      return;
    }

    try {
      setSavingClient(true);
      if (tenantId) {
        let activeUserId = user?.id;
        try {
          const { data: authRes } = await supabase.auth.getUser();
          if (authRes?.user?.id) activeUserId = authRes.user.id;
        } catch {}

        if (!activeUserId) activeUserId = user?.id || tenantId || MASTER_TENANT_ID;

        const cleanPhone = newClientPhone.replace(/\D/g, "");
        const { error } = await supabase.from("clients").insert({
          tenant_id: tenantId,
          user_id: activeUserId,
          name: newClientName.trim(),
          phone: cleanPhone || newClientPhone.trim() || null,
        });
        if (error) throw error;
      }

      pushToast({ title: "Cliente cadastrado com sucesso!", type: "success" });
      setStats((prev) => ({ ...prev, clientesAtivos: prev.clientesAtivos + 1 }));
      setNewClientName("");
      setNewClientPhone("");
    } catch (err: any) {
      pushToast({ title: err.message || "Erro ao salvar cliente", type: "error" });
    } finally {
      setSavingClient(false);
    }
  };

  const handleExport = async () => {
    if (!consolidatedAccess.allowed) {
      setLockModal({
        title: "Exportação Consolidada PDF (Multi-Módulo)",
        reason: consolidatedAccess.reason,
        requiredPlan: consolidatedAccess.requiredPlan || "avancado",
      });
      return;
    }
    if (!tenantId) {
      pushToast({ title: "Sessão não identificada", type: "error" });
      return;
    }

    try {
      setExporting(true);
      pushToast({ title: "Gerando relatório completo em PDF com Timbrado...", type: "info" });

      const [settingsData, budgetsRes, clientsRes, notesRes, expensesRes, marketRes] =
        await Promise.all([
          fetchSettingsSupabase(tenantId),
          supabase
            .from("budgets")
            .select("*")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          supabase
            .from("clients")
            .select("*")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          supabase
            .from("notes")
            .select("*")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          supabase
            .from("expenses")
            .select("*")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
          supabase
            .from("shopping_items")
            .select("*")
            .eq("tenant_id", tenantId)
            .is("deleted_at", null)
            .order("created_at", { ascending: false }),
        ]);

      const settings = settingsData || (appSettings as AppSettings) || { company_name: "CardDigital GM" };

      const activeBudgetsForPdf = (budgetsRes.data || []).filter(
        (b: any) => b && !b.deleted_at && b.is_deleted !== true && String(b.status || "").toLowerCase() !== "lixeira"
      );

      const { generateFullAppSummaryPdf } = await import("../services/pdfService");
      await generateFullAppSummaryPdf({
        settings,
        budgets: activeBudgetsForPdf,
        clients: clientsRes.data || [],
        notes: notesRes.data || [],
        expenses: expensesRes.data || [],
        marketItems: marketRes.data || [],
      });

      pushToast({ title: "Relatório Timbrado exportado com sucesso!", type: "success" });
    } catch (err: any) {
      console.error("Erro na exportação do relatório:", err);
      pushToast({ title: err.message || "Falha ao gerar o relatório em PDF", type: "error" });
    } finally {
      setExporting(false);
    }
  };

  const formatCurrency = (val: number) =>
    val.toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const getStatusBadge = (status: string) => {
    const s = status.toUpperCase();
    if (s.includes("APROV") || s.includes("CONCLU")) {
      return (
        <span className="forge-badge forge-badge-nominal">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--gm-primary,#FE540B)]" />
          Aprovado
        </span>
      );
    }
    if (s.includes("RECUS") || s.includes("CANCEL")) {
      return (
        <span className="forge-badge forge-badge-failed">
          <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
          Recusado
        </span>
      );
    }
    return (
      <span className="forge-badge forge-badge-live">
        <span className="w-1.5 h-1.5 rounded-full bg-[var(--gm-primary,#FE540B)]" />
        Na Fila
      </span>
    );
  };

  const displayName =
    appSettings?.company_name?.trim() ||
    user?.full_name?.trim() ||
    (user?.email ? user.email.split("@")[0] : "CardDigital GM");

  const financialSlides = useMemo(
    () => [
      {
        slotId: "carousel_faturado" as CarouselBannerSlotId,
        label: "Faturado no mês",
        value: formatCurrency(stats.faturamentoMensal),
        sub: "Saldo aprovado e concluído",
        icon: Wallet,
        to: "/financial",
        leftBg: "bg-[#131419]",
        rightBg: "bg-[#181920]",
        accentDark: "#34D399",
        accentLight: "#059669",
        rgb: "16, 185, 129",
      },
      {
        slotId: "carousel_orcamentos" as CarouselBannerSlotId,
        label: "Orçamentos abertos",
        value: String(stats.orcametosAbertos),
        sub: `${stats.aguardando} em análise / aguardando`,
        icon: FileText,
        to: "/budgets",
        leftBg: "bg-[#131419]",
        rightBg: "bg-[#181920]",
        accentDark: "#FF7828",
        accentLight: "#EA580C",
        rgb: "254, 102, 24",
      },
      {
        slotId: "carousel_ticket" as CarouselBannerSlotId,
        label: "Ticket médio",
        value: formatCurrency(stats.ticketMedio),
        sub: "Média por cliente atendido",
        icon: TrendingUp,
        to: "/financial",
        leftBg: "bg-[#131419]",
        rightBg: "bg-[#181920]",
        accentDark: "#C084FC",
        accentLight: "#7C3AED",
        rgb: "168, 85, 247",
      },
      {
        slotId: "carousel_clientes" as CarouselBannerSlotId,
        label: "Clientes ativos",
        value: String(stats.clientesAtivos),
        sub: "Base cadastrada no CRM",
        icon: Users,
        to: "/clients",
        leftBg: "bg-[#131419]",
        rightBg: "bg-[#181920]",
        accentDark: "#38BDF8",
        accentLight: "#0284C7",
        rgb: "14, 165, 233",
      },
    ],
    [stats]
  );

  const quickShortcuts: Array<{
    to: string;
    label: string;
    icon: any;
    feature?: FeatureKey;
    accentDark: string;
    accentLight: string;
    rgb: string;
    toneClass: string;
  }> = [
    {
      to: "/budgets",
      label: "Orçamentos",
      icon: FileText,
      feature: "budgets",
      accentDark: "#FF7828",
      accentLight: "#EA580C",
      rgb: "254, 102, 24",
      toneClass: "gm-qa-orange",
    },
    {
      to: "/clients",
      label: "Clientes",
      icon: Users,
      feature: "clients",
      accentDark: "#38BDF8",
      accentLight: "#0284C7",
      rgb: "14, 165, 233",
      toneClass: "gm-qa-sky",
    },
    {
      to: "/expenses",
      label: "Despesas",
      icon: Receipt,
      feature: "expenses",
      accentDark: "#FB7185",
      accentLight: "#E11D48",
      rgb: "244, 63, 94",
      toneClass: "gm-qa-rose",
    },
    {
      to: "/market",
      label: "Mercado",
      icon: ShoppingCart,
      feature: "market",
      accentDark: "#FBBF24",
      accentLight: "#D97706",
      rgb: "245, 158, 11",
      toneClass: "gm-qa-amber",
    },
    {
      to: "/notes",
      label: "Notas",
      icon: StickyNote,
      feature: "notes",
      accentDark: "#C084FC",
      accentLight: "#7C3AED",
      rgb: "168, 85, 247",
      toneClass: "gm-qa-violet",
    },
    {
      to: "/financial",
      label: "Financeiro",
      icon: Wallet,
      feature: "financial",
      accentDark: "#34D399",
      accentLight: "#059669",
      rgb: "16, 185, 129",
      toneClass: "gm-qa-emerald",
    },
    {
      to: "/minha-bio",
      label: "Minha Bio",
      icon: Smartphone,
      feature: "bio",
      accentDark: "#22D3EE",
      accentLight: "#0891B2",
      rgb: "6, 182, 212",
      toneClass: "gm-qa-cyan",
    },
    {
      to: "/planos",
      label: "Planos",
      icon: Crown,
      accentDark: "#FDE047",
      accentLight: "#CA8A04",
      rgb: "234, 179, 8",
      toneClass: "gm-qa-gold",
    },
    ...(isSuperAdmin
      ? [
          {
            to: "/admin/usuarios",
            label: "Painel ADM",
            icon: ShieldCheck,
            accentDark: "#818CF8",
            accentLight: "#4F46E5",
            rgb: "99, 102, 241",
            toneClass: "gm-qa-indigo",
          },
        ]
      : [
          {
            to: "/configuracoes",
            label: "Ajustes",
            icon: Settings,
            accentDark: "#F472B6",
            accentLight: "#DB2777",
            rgb: "236, 72, 153",
            toneClass: "gm-qa-pink",
          },
        ]),
  ];

  // Controlador de Simbiose Elástica em Tempo Real no Acesso Rápido (quadrado arredondado + puxão elástico)
  const quickGridRef = useRef<HTMLDivElement | null>(null);
  const quickSymbRef = useRef<ElasticQuickSymbiosisController | null>(null);
  const [activeQuickIdx, setActiveQuickIdx] = useState<number>(0);

  useEffect(() => {
    const gridEl = quickGridRef.current;
    if (!gridEl) return;
    const ctrl = createElasticQuickSymbiosis(gridEl);
    quickSymbRef.current = ctrl;

    const syncInitial = () => {
      const targetTile =
        gridEl.querySelector<HTMLElement>(".gm-quick-item.is-symb-active .gm-quick-tile-box") ||
        gridEl.querySelector<HTMLElement>(".gm-quick-item .gm-quick-tile-box");
      ctrl.snapTo(targetTile, false);
    };

    const rafId = window.requestAnimationFrame(syncInitial);
    window.addEventListener("resize", syncInitial, { passive: true });
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", syncInitial);
      ctrl.destroy();
      quickSymbRef.current = null;
    };
  }, []);

  const handleQuickSymbMove = (idx: number, itemEl: HTMLElement) => {
    setActiveQuickIdx(idx);
    const tileEl = itemEl.querySelector<HTMLElement>(".gm-quick-tile-box") || itemEl;
    quickSymbRef.current?.snapTo(tileEl, true);
  };

  const handleQuickGridPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const targetNode = e.target as HTMLElement | null;
    const tileEl = targetNode?.closest<HTMLElement>(".gm-quick-tile-box") || null;
    if (tileEl) {
      const itemEl = tileEl.closest<HTMLElement>(".gm-quick-item");
      const idxAttr = itemEl?.getAttribute("data-quick-idx");
      if (idxAttr != null) {
        const parsedIdx = Number(idxAttr);
        if (Number.isFinite(parsedIdx) && parsedIdx !== activeQuickIdx) {
          setActiveQuickIdx(parsedIdx);
        }
      }
    }
    quickSymbRef.current?.handlePointerMove(e.clientX, e.clientY, tileEl);
  };

  const handleQuickGridPointerLeave = () => {
    quickSymbRef.current?.handlePointerLeave();
  };

  return (
    <div className="w-full bg-transparent text-[var(--color-text-primary,#f4f4f6)] space-y-4 sm:space-y-6">
      {/* 1. BANNER HERO DE BOAS-VINDAS (LARANJA VIBRANTE SÓLIDO + INVERSÃO INTELIGENTE) */}
      <section
        aria-label="Resumo do perfil"
        className="gm-enf-hero gm-page-hero relative overflow-hidden"
      >
        <TopBannerBackground slotId="hero_dashboard" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-5 w-full">
          <div className="flex items-center gap-3.5 sm:gap-5 min-w-0">
            <Link
              to="/configuracoes"
              title="Alterar logo ou perfil da empresa"
              className="relative shrink-0 group focus:outline-none"
            >
              <div className="gm-hero-avatar-glass w-[54px] h-[54px] sm:w-[72px] sm:h-[72px] rounded-full overflow-hidden flex items-center justify-center">
                <BannerSlotIcon
                  slotId="hero_dashboard"
                  alt={displayName}
                  fallback={
                    appSettings?.company_logo_url ? (
                      <img
                        src={appSettings.company_logo_url}
                        alt={displayName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xl sm:text-2xl font-extrabold text-white tracking-[-0.02em]">
                        {displayName.substring(0, 2).toUpperCase()}
                      </span>
                    )
                  }
                />
              </div>
              <span className="gm-hero-avatar-cam absolute -bottom-0.5 -right-0.5 w-6 h-6 sm:w-7 sm:h-7 rounded-full text-white flex items-center justify-center group-hover:scale-105 transition-transform">
                <Camera size={12} strokeWidth={2.2} />
              </span>
            </Link>

            <div className="min-w-0 flex-1 flex flex-col items-start justify-center text-left">
              <h1 className="truncate max-w-full">
                {displayName}
              </h1>
              <span className="gm-hero-kicker leading-tight mt-0.5">
                {getGreeting(now)}
              </span>
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-2 sm:mt-2.5">
                <span className="gm-hero-badge-dark inline-flex items-center px-3 sm:px-3.5 py-0.5 rounded-full text-[11px] sm:text-[11.5px] font-extrabold tracking-[-0.01em] leading-snug">
                  {isSuperAdmin ? "Master" : subscription.planName || "Ativo"}
                </span>
                <DashboardLiveClock />
              </div>
            </div>
          </div>

          <div className="hidden sm:flex sm:flex-col items-end justify-center gap-2 shrink-0">
            <span className="gm-hero-badge-white inline-flex items-center px-4 py-1.5 rounded-[12px] text-[12.5px] font-bold tabular-nums whitespace-nowrap">
              {formatShortDatePill(now)}
            </span>
            <span className="gm-hero-protected-badge inline-flex items-center gap-1.5 text-[12.5px] font-semibold whitespace-nowrap">
              <ShieldCheck size={14} className="shrink-0" />
              <span>Conta protegida</span>
            </span>
          </div>
        </div>
      </section>

      {isExpired && (
        <PlanLockedNotice
          variant="inline"
          title="Assinatura ou Período de Teste Expirado"
          reason="Os módulos e ações de criação, edição, status e exportação estão bloqueados. Renove ou escolha um plano na tela de Planos."
          requiredPlan="intermediario"
          currentPlanName={subscription.planName}
          isExpired={true}
        />
      )}

      {/* 2. CALENDÁRIO DA SEMANA — INTERATIVO COM TIMELINE E ATALHOS DIÁRIOS */}
      <section
        aria-label="Calendário da semana"
        className="gm-week-calendar-card rounded-[20px] sm:rounded-[24px] bg-[#111216] border border-[var(--color-border-default)] p-3.5 sm:p-6 space-y-3 sm:space-y-5"
      >
        <div className="flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-[11px] sm:rounded-[14px] bg-[var(--gm-primary,#FE540B)]/12 border border-[var(--gm-primary,#FE540B)]/32 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
              <Calendar size={17} strokeWidth={2.1} className="sm:w-[19px] sm:h-[19px]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[14.5px] sm:text-[16.5px] font-bold text-white tracking-[-0.02em] leading-tight">
                Calendário da semana
              </h2>
              <p className="text-[11px] sm:text-[12.5px] text-[var(--color-text-secondary,#a1a1aa)] mt-0.5 leading-snug">
                {formatWeekRangeLabel(weekDays)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {(weekOffset !== 0 || selectedDayKey !== todayKey) && (
              <button
                type="button"
                onClick={() => {
                  setWeekOffset(0);
                  setSelectedDayKey(todayKey);
                }}
                className="px-2.5 sm:px-3.5 h-7 sm:h-9 rounded-full bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/38 text-[11px] sm:text-[12.5px] font-bold text-[var(--gm-primary,#FE540B)] hover:bg-[var(--gm-primary,#FE540B)] hover:text-white transition-colors cursor-pointer"
              >
                Hoje
              </button>
            )}
            <div className="flex items-center gap-0.5 sm:gap-1 sm:p-1 sm:rounded-full sm:bg-white/[0.04] sm:border sm:border-[var(--color-border-default)]">
              <button
                type="button"
                onClick={() => setWeekOffset((w) => w - 1)}
                aria-label="Semana anterior"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full hover:bg-[var(--gm-primary,#FE540B)]/15 text-[var(--gm-primary,#FE540B)] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronLeft size={16} strokeWidth={2.3} />
              </button>
              <button
                type="button"
                onClick={() => setWeekOffset((w) => w + 1)}
                aria-label="Próxima semana"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full hover:bg-[var(--gm-primary,#FE540B)]/15 text-[var(--gm-primary,#FE540B)] flex items-center justify-center transition-colors cursor-pointer"
              >
                <ChevronRight size={16} strokeWidth={2.3} />
              </button>
            </div>
          </div>
        </div>

        {/* Grade 7 colunas 100% visível no smartphone — squircles equilibrados sem quebrar linha */}
        <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5 w-full">
          {weekDays.map((dayDate) => {
            const key = toDayKey(dayDate);
            const isToday = key === todayKey;
            const isSelected = key === selectedDayKey;
            const dayCount = activitiesByDay[key]?.length || 0;
            const weekdayShort = dayDate
              .toLocaleDateString("pt-BR", { weekday: "short" })
              .replace(/\.$/, "")
              .toUpperCase();

            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  if (key === selectedDayKey) {
                    setMobileCalendarOpen((prev) => !prev);
                  } else {
                    setSelectedDayKey(key);
                    setMobileCalendarOpen(true);
                  }
                }}
                aria-pressed={isSelected}
                title={`Ver atividades de ${dayDate.toLocaleDateString("pt-BR")} (${dayCount} ${dayCount === 1 ? "ação" : "ações"})`}
                className={`gm-week-day-btn min-w-0 min-h-[60px] sm:min-h-[78px] py-2 px-0.5 sm:py-3.5 sm:px-2 rounded-[13px] sm:rounded-[18px] border flex flex-col items-center justify-center gap-1 sm:gap-1.5 transition-all duration-150 cursor-pointer select-none ${
                  isSelected
                    ? "is-selected bg-[var(--gm-primary,#FE540B)] border-[var(--gm-primary,#FE540B)] text-white"
                    : isToday
                      ? "is-today bg-[var(--gm-primary,#FE540B)]/12 border-[var(--gm-primary,#FE540B)]/55 text-white"
                      : "bg-[#0d0e12] border-[var(--color-border-default)] hover:bg-[#171820] hover:border-[var(--gm-primary,#FE540B)]/45"
                }`}
              >
                <span
                  className={`text-[9px] sm:text-[11px] font-bold tracking-[0.02em] sm:tracking-[0.06em] leading-none ${
                    isSelected
                      ? "text-white/90"
                      : isToday
                        ? "text-[var(--gm-primary,#FE540B)]"
                        : "text-[var(--color-text-secondary,#a1a1aa)]"
                  }`}
                >
                  {weekdayShort.slice(0, 3)}
                </span>
                <span className="text-[14.5px] sm:text-[20px] font-extrabold tabular-nums leading-none text-white">
                  {String(dayDate.getDate()).padStart(2, "0")}
                </span>

                {/* Mobile: estritamente em 1 linha, sem quebra de +N */}
                <div className="flex sm:hidden items-center justify-center flex-nowrap gap-[3px] h-[10px] whitespace-nowrap">
                  {dayCount > 0 ? (
                    <>
                      {Array.from({ length: Math.min(dayCount, 2) }).map((_, dotIdx) => (
                        <span
                          key={dotIdx}
                          className={`w-[5px] h-[5px] rounded-full shrink-0 ${
                            isSelected ? "bg-white" : "bg-[var(--gm-primary,#FE540B)]"
                          }`}
                        />
                      ))}
                      {dayCount > 2 && (
                        <span
                          className={`text-[8.5px] font-extrabold tabular-nums leading-none shrink-0 ${
                            isSelected ? "text-white/95" : "text-[var(--gm-primary,#FE540B)]"
                          }`}
                        >
                          +{dayCount - 2}
                        </span>
                      )}
                    </>
                  ) : (
                    <span
                      className={`w-[4px] h-[4px] rounded-full shrink-0 ${
                        isSelected
                          ? "bg-white/55"
                          : isToday
                            ? "bg-[var(--gm-primary,#FE540B)]/55"
                            : "bg-white/18"
                      }`}
                    />
                  )}
                </div>

                {/* Desktop: até 3 pontos + contador */}
                <div className="hidden sm:flex items-center justify-center flex-nowrap gap-1 min-h-[14px] whitespace-nowrap">
                  {dayCount > 0 ? (
                    <>
                      {Array.from({ length: Math.min(dayCount, 3) }).map((_, dotIdx) => (
                        <span
                          key={dotIdx}
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isSelected ? "bg-white" : "bg-[var(--gm-primary,#FE540B)]"
                          }`}
                        />
                      ))}
                      {dayCount > 3 && (
                        <span
                          className={`text-[10px] font-extrabold tabular-nums leading-none shrink-0 ${
                            isSelected ? "text-white/95" : "text-[var(--gm-primary,#FE540B)]"
                          }`}
                        >
                          +{dayCount - 3}
                        </span>
                      )}
                    </>
                  ) : (
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        isSelected
                          ? "bg-white/50"
                          : isToday
                            ? "bg-[var(--gm-primary,#FE540B)]/50"
                            : "bg-white/15"
                      }`}
                    />
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Rodapé minimalista mobile para expandir/recolher detalhes do dia (estilo Anexo 2) */}
        <button
          type="button"
          onClick={() => setMobileCalendarOpen((prev) => !prev)}
          aria-expanded={mobileCalendarOpen}
          className="sm:hidden w-full pt-2.5 border-t border-[var(--color-border-default)] flex items-center justify-between gap-2 text-left cursor-pointer select-none"
        >
          <span className="text-[11.5px] text-[var(--color-text-secondary,#a1a1aa)] truncate">
            {selectedDayActivities.length > 0
              ? `${selectedDayActivities.length} ${selectedDayActivities.length === 1 ? "atividade" : "atividades"} em ${selectedDayKey.split("-").reverse().slice(0, 2).join("/")}`
              : "Toque em um dia para ver ou lançar atividades"}
          </span>
          <ChevronDown
            size={15}
            strokeWidth={2.2}
            className={`text-[var(--color-text-secondary,#a1a1aa)] shrink-0 transition-transform duration-200 ${
              mobileCalendarOpen ? "rotate-180 text-[var(--gm-primary,#FE540B)]" : ""
            }`}
          />
        </button>

        {/* Painel de Atividades e Atalhos do Dia Selecionado (sempre aberto no desktop, sob demanda no mobile) */}
        <div
          className={`gm-week-day-panel ${
            mobileCalendarOpen ? "block pt-2" : "hidden"
          } sm:block sm:pt-4 sm:border-t sm:border-[var(--color-border-default)] space-y-3`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13.5px] sm:text-[14px] font-bold text-white tracking-[-0.015em] truncate">
                {formatSelectedDayHeading(selectedDayKey)}
              </span>
              {selectedDayKey === todayKey && (
                <span className="text-[11px] sm:text-[11.5px] font-bold text-[var(--gm-primary,#FE540B)]">
                  · Hoje
                </span>
              )}
            </div>
            <span className="text-[12px] sm:text-[12.5px] font-semibold text-[var(--color-text-secondary,#a1a1aa)] tabular-nums">
              {selectedDayActivities.length === 0
                ? "Sem registros neste dia"
                : `${selectedDayActivities.length} ${selectedDayActivities.length === 1 ? "ação registrada" : "ações registradas"}`}
            </span>
          </div>

          {selectedDayActivities.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {selectedDayActivities.slice(0, 6).map((act) => {
                const ActIcon =
                  act.kind === "budget"
                    ? FileText
                    : act.kind === "client"
                      ? Users
                      : act.kind === "expense"
                        ? Receipt
                        : StickyNote;
                const actPalette =
                  act.kind === "budget"
                    ? { dark: "#FF7828", light: "#EA580C", rgb: "254, 102, 24" }
                    : act.kind === "client"
                      ? { dark: "#38BDF8", light: "#0284C7", rgb: "14, 165, 233" }
                      : act.kind === "expense"
                        ? { dark: "#FB7185", light: "#E11D48", rgb: "244, 63, 94" }
                        : { dark: "#C084FC", light: "#7C3AED", rgb: "168, 85, 247" };

                return (
                  <Link
                    key={act.id}
                    to={act.to}
                    onPointerEnter={() => preloadRoute(act.to.split("?")[0])}
                    style={
                      {
                        "--qa-accent": actPalette.dark,
                        "--qa-accent-light": actPalette.light,
                        "--qa-rgb": actPalette.rgb,
                      } as React.CSSProperties
                    }
                    className="gm-week-activity-row flex items-center justify-between gap-3 px-3.5 py-2.5 sm:py-3 rounded-[14px] sm:rounded-[15px] bg-[#0d0e12] border border-[var(--color-border-default)] hover:border-[var(--gm-primary,#FE540B)]/55 transition-all group"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="gm-semantic-icon-badge w-8 h-8 sm:w-9 sm:h-9 rounded-[10px] sm:rounded-[11px] flex items-center justify-center shrink-0">
                        <ActIcon size={15} strokeWidth={2.1} className="gm-semantic-icon" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[13px] sm:text-[13.5px] font-bold text-white truncate leading-snug">
                          {act.title}
                        </div>
                        <div className="text-[11.5px] sm:text-[12px] text-[var(--color-text-secondary,#a1a1aa)] truncate flex items-center gap-1.5 mt-0.5">
                          <span>{act.subtitle}</span>
                          {act.timeText && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{act.timeText}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {act.valueText && (
                        <span className="text-[12.5px] sm:text-[13px] font-extrabold text-[var(--gm-primary,#FE540B)] tabular-nums whitespace-nowrap">
                          {act.valueText}
                        </span>
                      )}
                      <ArrowUpRight
                        size={15}
                        className="text-[var(--color-text-secondary,#a1a1aa)] group-hover:text-[var(--gm-primary,#FE540B)] group-hover:translate-x-0.5 transition-all shrink-0"
                      />
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-3.5 sm:px-4 py-3 sm:py-3.5 rounded-[15px] sm:rounded-[16px] bg-white/[0.025] border border-dashed border-[var(--color-border-default)]">
              <p className="text-[12px] sm:text-[13px] text-[var(--color-text-secondary,#a1a1aa)] leading-snug">
                Nenhuma atividade registrada neste dia. Use um atalho rápido para lançar agora:
              </p>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleOpenNewBudget}
                  className="col-span-2 sm:col-span-1 px-3.5 h-9 rounded-full bg-[var(--gm-primary,#FE540B)] text-white text-[12px] sm:text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-92 transition-opacity cursor-pointer"
                >
                  <Plus size={14} strokeWidth={2.4} />
                  <span>Novo Orçamento</span>
                </button>
                <Link
                  to="/clients"
                  onPointerEnter={() => preloadRoute("/clients")}
                  className="gm-week-shortcut-btn px-3.5 h-9 rounded-full border border-[var(--color-border-default)] text-[12px] sm:text-[12.5px] font-semibold text-white inline-flex items-center justify-center gap-1.5 hover:border-[var(--gm-primary,#FE540B)]/55 transition-colors"
                >
                  <Users size={14} />
                  <span>Clientes</span>
                </Link>
                <Link
                  to="/expenses"
                  onPointerEnter={() => preloadRoute("/expenses")}
                  className="gm-week-shortcut-btn px-3.5 h-9 rounded-full border border-[var(--color-border-default)] text-[12px] sm:text-[12.5px] font-semibold text-white inline-flex items-center justify-center gap-1.5 hover:border-[var(--gm-primary,#FE540B)]/55 transition-colors"
                >
                  <Receipt size={14} />
                  <span>Despesas</span>
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 3. BARRA DE ALERTA / PENDÊNCIAS INTELIGENTES */}
      <Link
        to={pendingAlert.to}
        onPointerEnter={() => preloadRoute(pendingAlert.to)}
        className={`w-full px-4 sm:px-5 py-3 sm:py-3.5 rounded-[16px] flex items-center justify-between gap-2.5 sm:gap-3 transition-colors select-none group ${
          pendingAlert.kind === "clear" ? "gm-alert-bar--clear" : "gm-alert-bar"
        }`}
      >
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          {pendingAlert.kind === "clear" ? (
            <CheckCircle2 size={17} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
          ) : (
            <Bell size={17} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
          )}
          <span className="text-[12.5px] sm:text-[13.5px] font-semibold tracking-[-0.01em] truncate">
            {pendingAlert.text}
          </span>
        </div>
        <ArrowUpRight
          size={15}
          className="shrink-0 text-[var(--gm-primary,#FE540B)] opacity-80 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all"
        />
      </Link>

      {/* 4. BANNER CARROSSEL FINANCEIRO ISOLADO (EVITA RE-RENDER DO DASHBOARD A CADA 3s) */}
      <DashboardFinancialCarousel
        slides={financialSlides}
        globalBannerSlots={globalBanners.slots}
        isMobileViewport={isMobileViewport}
        onNavigate={navigate}
        onExport={handleExport}
        exporting={exporting}
        consolidatedAllowed={consolidatedAccess.allowed}
      />

      {/* 5. WORKSPACE PRINCIPAL EM 2 COLUNAS: ACESSO RÁPIDO + ORÇAMENTOS RECENTES */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 items-stretch">
        {/* Esquerda: Acesso Rápido (Sem caixas externas, cor sólida no contêiner) */}
        <div className="gm-bg-glass-card rounded-[22px] sm:rounded-[24px] bg-[#111216] border border-[var(--color-border-default)] p-4 sm:p-6 flex flex-col gap-4 sm:gap-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
              <h2 className="text-[16px] sm:text-[17px] font-bold text-white tracking-[-0.02em] truncate">
                Acesso Rápido
              </h2>
            </div>
            <Link
              to="/configuracoes"
              onPointerEnter={() => preloadRoute("/configuracoes")}
              className="px-3.5 sm:px-4 py-1.5 rounded-full bg-[#181920] hover:bg-[#222430] border border-[var(--color-border-default)] text-[12px] sm:text-[12.5px] font-semibold text-white transition-colors shrink-0"
            >
              Ajustes
            </Link>
          </div>

          <div
            ref={quickGridRef}
            onPointerMove={handleQuickGridPointerMove}
            onPointerLeave={handleQuickGridPointerLeave}
            className="symb-wrap symb-wrap--quick grid grid-cols-3 gap-y-3.5 gap-x-2 sm:gap-y-5 sm:gap-x-4 my-auto py-1 relative"
          >
            <span className="symb-trail" aria-hidden="true" />
            <span className="symb-pill" aria-hidden="true">
              <span className="symb-spread" />
            </span>

            {quickShortcuts.map((item, idx) => {
              const Icon = item.icon;
              const locked = item.feature ? !canAccess(item.feature).allowed : false;
              const isSymbActive = activeQuickIdx === idx;

              return (
                <Link
                  key={item.to}
                  to={item.to}
                  data-quick-idx={idx}
                  onPointerEnter={() => preloadRoute(item.to)}
                  onFocus={(e) => handleQuickSymbMove(idx, e.currentTarget)}
                  onTouchStart={(e) => {
                    preloadRoute(item.to);
                    handleQuickSymbMove(idx, e.currentTarget);
                  }}
                  className={`gm-quick-item relative z-[12] flex flex-col items-center justify-center gap-2 sm:gap-2.5 py-2 sm:py-2.5 px-1 sm:px-2 rounded-[20px] sm:rounded-[22px] bg-transparent border-0 group select-none focus:outline-none transition-transform duration-200 active:scale-[0.94] ${
                    isSymbActive ? "is-symb-active" : ""
                  }`}
                >
                  <div
                    onPointerEnter={(e) => {
                      const parentItem = e.currentTarget.closest<HTMLElement>(".gm-quick-item");
                      if (parentItem) handleQuickSymbMove(idx, parentItem);
                    }}
                    className="gm-quick-tile-box relative w-[58px] h-[58px] sm:w-[72px] sm:h-[72px] rounded-[19px] sm:rounded-[22px] flex items-center justify-center transition-all duration-200"
                  >
                    {locked && (
                      <Lock
                        size={11}
                        strokeWidth={2.4}
                        className="absolute top-1.5 right-1.5 text-amber-400/95 pointer-events-none z-10"
                      />
                    )}
                    <Icon
                      size={26}
                      strokeWidth={2}
                      className={`gm-quick-tile-icon sm:w-[29px] sm:h-[29px] transition-transform duration-200 group-hover:scale-110 ${locked ? "opacity-55" : "opacity-100"}`}
                    />
                  </div>
                  <span className="gm-quick-tile-label text-[12px] sm:text-[13.5px] font-bold tracking-[-0.012em] text-center leading-tight truncate max-w-full transition-colors">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Atalhos Destaque Mobile: Painel ADM + Minha Bio logo abaixo do Acesso Rápido */}
        <div className="flex flex-col gap-2.5 lg:hidden">
          {isSuperAdmin && (
            <Link
              to="/admin/usuarios"
              onPointerEnter={() => preloadRoute("/admin/usuarios")}
              className="gm-mobile-feature-cta w-full h-[54px] px-4 rounded-[16px] bg-[var(--gm-primary,#FE540B)] text-white flex items-center justify-center gap-3 font-extrabold text-[14.5px] tracking-[-0.015em] active:scale-[0.98] transition-all select-none"
            >
              <span className="w-8 h-8 rounded-[10px] bg-black/22 flex items-center justify-center shrink-0">
                <Users size={17} strokeWidth={2.2} className="text-white" />
              </span>
              <span>Painel ADM</span>
            </Link>
          )}

          <Link
            to="/minha-bio"
            onPointerEnter={() => preloadRoute("/minha-bio")}
            className="gm-mobile-feature-outline w-full h-[54px] px-4 rounded-[16px] bg-[#14151B] border border-[var(--gm-primary,#FE540B)]/45 text-white flex items-center justify-center gap-3 font-bold text-[14.5px] tracking-[-0.015em] active:scale-[0.98] transition-all select-none"
          >
            <span className="w-8 h-8 rounded-[10px] bg-[var(--gm-primary,#FE540B)]/14 border border-[var(--gm-primary,#FE540B)]/32 text-[var(--gm-primary,#FE540B)] flex items-center justify-center shrink-0">
              <Smartphone size={17} strokeWidth={2.1} />
            </span>
            <span>Minha Bio</span>
          </Link>
        </div>

        {/* Direita: Orçamentos Recentes (Cápsula expansível no mobile, sempre aberta no desktop) */}
        <div className="gm-bg-glass-card rounded-[20px] sm:rounded-[24px] bg-[#111216] border border-[var(--color-border-default)] p-3.5 sm:p-6 flex flex-col">
          <div
            role="button"
            tabIndex={0}
            aria-expanded={mobileBudgetsOpen}
            onClick={() => setMobileBudgetsOpen((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setMobileBudgetsOpen((prev) => !prev);
              }
            }}
            className="flex items-center justify-between gap-2 cursor-pointer lg:cursor-default select-none"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-[15.5px] sm:text-[17px] font-bold text-white tracking-[-0.02em] truncate">
                  Orçamentos Recentes
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleOpenNewBudget();
                }}
                className="h-8 sm:h-9 px-3 sm:px-4 rounded-full bg-[var(--gm-primary,#FE540B)]/15 hover:bg-[var(--gm-primary,#FE540B)]/25 border border-[var(--gm-primary,#FE540B)]/45 text-[11.5px] sm:text-[12.5px] font-bold text-[var(--gm-primary,#FE540B)] inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer whitespace-nowrap"
              >
                + Novo
              </button>
              <span
                aria-hidden="true"
                className="lg:hidden w-8 h-8 rounded-full bg-white/[0.04] border border-[var(--color-border-default)] flex items-center justify-center text-[var(--color-text-secondary,#a1a1aa)] shrink-0"
              >
                <ChevronDown
                  size={16}
                  strokeWidth={2.2}
                  className={`transition-transform duration-200 ${
                    mobileBudgetsOpen ? "rotate-180 text-[var(--gm-primary,#FE540B)]" : ""
                  }`}
                />
              </span>
            </div>
          </div>

          <div
            className={`${
              mobileBudgetsOpen ? "flex mt-3.5 pt-3 border-t border-white/[0.07]" : "hidden"
            } lg:flex lg:mt-4 lg:pt-0 lg:border-t-0 flex-1 flex-col`}
          >
            {recentBudgets.length === 0 ? (
              <p className="text-[13px] sm:text-[13.5px] text-[var(--color-text-secondary,#a1a1aa)] pt-2">
                Nenhum orçamento registrado nos próximos dias.
              </p>
            ) : (
              <div className="divide-y divide-white/[0.07] -mx-1">
                {recentBudgets.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    onClick={() => navigate("/budgets")}
                    className="px-2 sm:px-2.5 py-2.5 sm:py-3 rounded-[14px] flex items-center justify-between gap-2.5 sm:gap-3 hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] sm:text-[14px] font-semibold text-white truncate tracking-[-0.01em]">
                        {item.client_name}
                      </div>
                      <div className="text-[11.5px] sm:text-[12px] text-[var(--color-text-secondary,#a1a1aa)] truncate mt-0.5">
                        {item.service_name}
                      </div>
                    </div>
                    <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1 sm:gap-2.5 shrink-0">
                      <span className="text-[13px] sm:text-[13.5px] font-bold tabular-nums text-white whitespace-nowrap">
                        {formatCurrency(item.total_amount)}
                      </span>
                      {getStatusBadge(item.status)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-auto pt-3.5 border-t border-white/[0.08] flex items-center justify-between gap-2">
              <span className="text-[12px] sm:text-[12.5px] text-[var(--color-text-secondary,#a1a1aa)] tabular-nums truncate">
                {monthlyBudgetsCount} {monthlyBudgetsCount === 1 ? "orçamento" : "orçamentos"} este mês
              </span>
              <Link
                to="/budgets"
                onPointerEnter={() => preloadRoute("/budgets")}
                className="text-[12.5px] sm:text-[13px] font-semibold text-[var(--gm-accent,#FF7A38)] hover:text-white inline-flex items-center gap-1 transition-colors shrink-0"
              >
                Ver todos <ArrowUpRight size={14} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 6. MOTOR UNIVERSAL DE DOWNLOAD (PRESERVADO E SIMPLIFICADO NO MOBILE) */}
      <MediaDownloader />

      {/* 7. CADASTRO RÁPIDO & PALETA OFICIAL (CÁPSULAS MINIMALISTAS NO MOBILE, SEMPRE ABERTAS NO DESKTOP) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 sm:gap-5 items-stretch pb-2">
        <div className="gm-bg-glass-card rounded-[20px] sm:rounded-[24px] bg-[#111216] border border-[var(--color-border-default)] h-full flex flex-col overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            aria-expanded={mobileQuickClientOpen}
            onClick={() => setMobileQuickClientOpen((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setMobileQuickClientOpen((prev) => !prev);
              }
            }}
            className={`px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-2.5 cursor-pointer lg:cursor-default select-none ${
              mobileQuickClientOpen ? "border-b border-[var(--color-border-default)]" : "lg:border-b lg:border-[var(--color-border-default)]"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-[15px] sm:text-[16px] font-bold text-white tracking-[-0.02em] truncate">
                  Novo Cliente
                </h2>
                <p className="hidden md:block text-[12.5px] text-[var(--color-text-secondary,#a1a1aa)] mt-0.5 truncate">
                  Cadastro rápido direto na base
                </p>
              </div>
            </div>
            <span
              aria-hidden="true"
              className="lg:hidden w-8 h-8 rounded-full bg-white/[0.04] border border-[var(--color-border-default)] flex items-center justify-center text-[var(--color-text-secondary,#a1a1aa)] shrink-0"
            >
              <ChevronDown
                size={16}
                strokeWidth={2.2}
                className={`transition-transform duration-200 ${
                  mobileQuickClientOpen ? "rotate-180 text-[var(--gm-primary,#FE540B)]" : ""
                }`}
              />
            </span>
          </div>
          <div className={`${mobileQuickClientOpen ? "flex" : "hidden"} lg:flex p-4 sm:p-6 flex-1 flex-col`}>
            <form onSubmit={handleCreateClient} className="space-y-4 flex-1 flex flex-col">
              <div className="flex flex-col gap-1.5">
                <label className="text-[12.5px] font-semibold text-white/85">Nome do cliente</label>
                <input
                  type="text"
                  placeholder="Ex: Nome ou empresa"
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  className="gm-input w-full h-11 px-4 rounded-[14px]"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-[12.5px] font-semibold text-white/85">WhatsApp / Telefone</label>
                <input
                  type="text"
                  placeholder="(00) 90000-0000"
                  value={newClientPhone}
                  onChange={(e) => setNewClientPhone(formatPhoneBR(e.target.value))}
                  inputMode="tel"
                  className="gm-input w-full h-11 px-4 rounded-[14px]"
                />
              </div>

              <div className="pt-2 mt-auto">
                <button
                  type="submit"
                  disabled={savingClient}
                  className="gm-primary-solid-btn w-full h-11 min-h-[44px] px-5 rounded-full bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-white text-[14px] font-bold tracking-[-0.012em] inline-flex items-center justify-center gap-2 active:scale-[0.975] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none"
                >
                  {savingClient ? (
                    <>
                      <Loader2 size={16} className="animate-spin shrink-0" />
                      <span>Cadastrando...</span>
                    </>
                  ) : (
                    <>
                      <Plus size={18} strokeWidth={2.4} className="shrink-0" />
                      <span>Cadastrar Cliente</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>

        <div className="gm-bg-glass-card rounded-[20px] sm:rounded-[24px] bg-[#14151B] border border-[var(--color-border-default)] h-full flex flex-col overflow-hidden">
          <div
            role="button"
            tabIndex={0}
            aria-expanded={mobilePaletteOpen}
            onClick={() => setMobilePaletteOpen((prev) => !prev)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setMobilePaletteOpen((prev) => !prev);
              }
            }}
            className={`px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-2.5 cursor-pointer lg:cursor-default select-none ${
              mobilePaletteOpen ? "border-b border-[var(--color-border-default)]" : "lg:border-b lg:border-[var(--color-border-default)]"
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-[3.5px] h-5 rounded-full bg-[var(--gm-primary,#FE540B)] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-[15px] sm:text-[16px] font-bold text-white tracking-[-0.02em] truncate">
                  Paleta Oficial
                </h2>
                <p className="hidden md:block text-[12.5px] text-[var(--color-text-secondary,#a1a1aa)] mt-0.5 truncate">
                  Toque em qualquer cor para copiar o HEX
                </p>
              </div>
            </div>
            <span
              aria-hidden="true"
              className="lg:hidden w-8 h-8 rounded-full bg-white/[0.04] border border-[var(--color-border-default)] flex items-center justify-center text-[var(--color-text-secondary,#a1a1aa)] shrink-0"
            >
              <ChevronDown
                size={16}
                strokeWidth={2.2}
                className={`transition-transform duration-200 ${
                  mobilePaletteOpen ? "rotate-180 text-[var(--gm-primary,#FE540B)]" : ""
                }`}
              />
            </span>
          </div>
          <div className={`${mobilePaletteOpen ? "flex" : "hidden"} lg:flex p-4 sm:p-6 flex-1 flex-col justify-center`}>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 my-auto">
              {[
                { name: "Base", hex: "#09090B" },
                { name: "Muted", hex: "#050507" },
                { name: "Raised", hex: "#111216" },
                { name: "Elevated", hex: "#181920" },
                {
                  name: "Destaque",
                  hex:
                    appSettings?.brand_primary ||
                    (typeof window !== "undefined"
                      ? getComputedStyle(document.documentElement).getPropertyValue("--gm-primary").trim()
                      : "") ||
                    "#FE540B",
                },
                { name: "Accent", hex: appSettings?.brand_accent || "#FF7A38" },
                { name: "Primary", hex: "#F4F4F6" },
                { name: "Slate", hex: "#A1A1AA" },
              ].map((color) => (
                <div
                  key={color.name}
                  onClick={() => {
                    try {
                      navigator.clipboard.writeText(color.hex);
                      pushToast({
                        title: "Cor copiada",
                        message: `Cor ${color.name} (${color.hex}) copiada!`,
                        type: "success",
                      });
                    } catch {}
                  }}
                  className="rounded-[14px] overflow-hidden hover:border-[var(--gm-primary,#FE540B)]/65 active:scale-[0.96] transition-[transform,border-color] duration-150 cursor-pointer group flex flex-col border border-[var(--color-border-default)] bg-[#111216] select-none"
                  title={`Clique para copiar ${color.hex}`}
                >
                  <div
                    className="gm-swatch-exact h-12 sm:h-14 w-full transition-transform duration-300 group-hover:scale-[1.03] relative"
                    style={{ backgroundColor: color.hex }}
                  >
                    {color.hex === "#F4F4F6" && (
                      <div className="absolute inset-0 border border-black/15 pointer-events-none" />
                    )}
                  </div>

                  <div className="p-2.5 bg-[#111216] flex flex-col justify-center border-t border-[var(--color-border-default)]">
                    <h4 className="text-[12px] font-semibold text-white group-hover:text-[var(--gm-accent,#FF7A38)] transition-colors leading-tight tracking-[-0.01em]">
                      {color.name}
                    </h4>
                    <p className="text-[11px] text-[var(--color-text-secondary,#a1a1aa)] uppercase mt-0.5 tracking-wider font-medium tabular-nums">
                      {color.hex}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 8. CARROSSEL ANIMADO DE MINIATURAS DOS PLANOS (ANEXO 3) */}
      <DashboardPlansCarousel />

      <PlanLockedNotice
        variant="modal"
        isOpen={Boolean(lockModal)}
        onClose={() => setLockModal(null)}
        title={lockModal?.title || "Recurso Bloqueado no Plano Atual"}
        reason={lockModal?.reason}
        requiredPlan={lockModal?.requiredPlan || "avancado"}
        currentPlanName={subscription.planName}
        isExpired={isExpired}
      />
    </div>
  );
}
