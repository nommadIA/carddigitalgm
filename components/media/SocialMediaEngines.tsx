import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music,
  Play,
  Sparkles,
  Trash2,
  UserCircle2,
  Video,
  X,
} from "lucide-react";
import {
  detectSocialPlatformFromInput,
  extractSocialMedia,
  type SocialEngineMode,
  type SocialExtractResult,
  type SocialPlatform,
  type SocialStoryItem,
  type SocialThumbnailVariant,
} from "../../lib/socialMediaClient";
import {
  downloadMediaItem,
  getProxiedThumbnailUrl,
  saveBlobToDevice,
  type BatchDownloadTask,
  type MediaCarouselItem,
  type MediaFormatOption,
  type MediaMetadata,
} from "../../lib/mediaExtractor";
import {
  LOCAL_SOCIAL_ENGINE_ICONS,
  fetchSocialEngineIconsFromCloud,
  loadCachedSocialEngineIcons,
  syncOfficialSocialIconsToDatabase,
  type SocialEngineIconsMap,
} from "../../lib/socialEngineIcons";
import { useGlobalBanners } from "../../store/GlobalBannersContext";

interface SocialMediaEnginesProps {
  connections: number;
  onRecordCompletedTask?: (task: BatchDownloadTask) => void;
  savedTasks?: BatchDownloadTask[];
  onRemoveSavedTask?: (task: BatchDownloadTask) => void;
}

interface SubModeConfig {
  id: SocialEngineMode;
  label: string;
  headline: string;
  subtitle: string;
  placeholder: string;
  ctaLabel: string;
  isHandleInput?: boolean;
  icon: "video" | "audio" | "thumbnail" | "story" | "avatar" | "carousel" | "all" | "photo";
}

interface PlatformConfig {
  id: SocialPlatform;
  name: string;
  tagline: string;
  accentHex: string;
  accentRing: string;
  ctaClass: string;
  subTabActiveClass: string;
  defaultMode: SocialEngineMode;
  modes: SubModeConfig[];
}

interface ActiveDownloadState {
  status: "downloading" | "completed" | "error";
  percentage: number;
  speed: string;
  downloadedSize: string;
  totalSize: string;
  statusText: string;
  error?: string;
  filename?: string;
}

const PLATFORM_CONFIGS: PlatformConfig[] = [
  {
    id: "youtube",
    name: "YouTube",
    tagline: "Vídeos HD · Áudio · Thumbnail",
    accentHex: "#EF4444",
    accentRing: "rgba(239, 68, 68, 0.30)",
    ctaClass:
      "gm-se-cta bg-red-600 hover:bg-red-500 text-white shadow-[0_10px_24px_-12px_rgba(239,68,68,0.65)]",
    subTabActiveClass: "gm-se-subtab--active bg-red-600 text-white shadow-sm",
    defaultMode: "video",
    modes: [
      {
        id: "video",
        label: "Vídeo HD",
        headline: "Baixar Vídeos do YouTube em Alta Resolução",
        subtitle: "4K, Full HD 1080p, 720p e Shorts com áudio sincronizado",
        placeholder: "Cole o link do vídeo ou YouTube Shorts...",
        ctaLabel: "Analisar vídeo",
        icon: "video",
      },
      {
        id: "audio",
        label: "Extrair Áudio",
        headline: "Extrair Áudio do YouTube em MP3 HQ",
        subtitle: "Conversão limpa em 320 kbps, 256 kbps ou 192 kbps",
        placeholder: "Cole o link do vídeo ou música do YouTube...",
        ctaLabel: "Extrair áudio",
        icon: "audio",
      },
      {
        id: "thumbnail",
        label: "Thumbnail HD",
        headline: "Baixar Thumbnail Original do YouTube",
        subtitle: "Detecta todas as resoluções disponíveis no formato real",
        placeholder: "Cole o link do vídeo do YouTube...",
        ctaLabel: "Buscar thumbnails",
        icon: "thumbnail",
      },
    ],
  },
  {
    id: "instagram",
    name: "Instagram",
    tagline: "Vídeos · Stories · Perfil HD · Carrossel",
    accentHex: "#E1306C",
    accentRing: "rgba(225, 48, 108, 0.30)",
    ctaClass:
      "gm-se-cta bg-rose-600 hover:bg-rose-500 text-white shadow-[0_10px_24px_-12px_rgba(225,48,108,0.65)]",
    subTabActiveClass: "gm-se-subtab--active bg-rose-600 text-white shadow-sm",
    defaultMode: "video",
    modes: [
      {
        id: "video",
        label: "Vídeo / Reels",
        headline: "Baixar Vídeos e Reels do Instagram em HD",
        subtitle: "Salve Reels, vídeos do feed, IGTV ou informe @usuario público",
        placeholder: "Cole o link do Reel, vídeo ou @usuario do Instagram...",
        ctaLabel: "Analisar vídeo",
        icon: "video",
      },
      {
        id: "story",
        label: "Stories Públicos",
        headline: "Listar e Baixar Todos os Stories Públicos",
        subtitle: "Informe o @usuario ou link para ver todas as fotos e vídeos ativos",
        placeholder: "Digite @usuario ou cole o link do perfil / story...",
        ctaLabel: "Listar stories",
        isHandleInput: true,
        icon: "story",
      },
      {
        id: "avatar",
        label: "Perfil Full HD",
        headline: "Baixar Foto de Perfil em Full HD Original",
        subtitle: "Extrai a foto de perfil no tamanho máximo original sem cortes",
        placeholder: "Digite @usuario ou cole o link do perfil do Instagram...",
        ctaLabel: "Buscar perfil HD",
        isHandleInput: true,
        icon: "avatar",
      },
      {
        id: "carousel",
        label: "Carrossel",
        headline: "Baixar Carrossel Completo do Instagram",
        subtitle: "Separa todas as fotos e vídeos no formato real para baixar",
        placeholder: "Cole o link do post carrossel ou @usuario do Instagram...",
        ctaLabel: "Abrir carrossel",
        icon: "carousel",
      },
    ],
  },
  {
    id: "facebook",
    name: "Facebook",
    tagline: "Vídeos HD · Reels · Fotos · Áudio",
    accentHex: "#2563EB",
    accentRing: "rgba(37, 99, 235, 0.30)",
    ctaClass:
      "gm-se-cta bg-blue-600 hover:bg-blue-500 text-white shadow-[0_10px_24px_-12px_rgba(37,99,235,0.65)]",
    subTabActiveClass: "gm-se-subtab--active bg-blue-600 text-white shadow-sm",
    defaultMode: "all",
    modes: [
      {
        id: "all",
        label: "Tudo em HD",
        headline: "Baixar Tudo do Facebook em Alta Resolução",
        subtitle: "Detecta automaticamente vídeos HD, Reels, Watch, fotos e áudio",
        placeholder: "Cole qualquer link público do Facebook ou fb.watch...",
        ctaLabel: "Extrair tudo",
        icon: "all",
      },
      {
        id: "video",
        label: "Vídeos & Reels",
        headline: "Baixar Vídeos e Reels do Facebook HD",
        subtitle: "Prioriza o stream nativo em Full HD 1080p / 720p",
        placeholder: "Cole o link do vídeo, Reel ou Watch do Facebook...",
        ctaLabel: "Analisar vídeo",
        icon: "video",
      },
      {
        id: "photo",
        label: "Fotos HD",
        headline: "Baixar Fotos e Álbuns do Facebook",
        subtitle: "Extrai a foto original em alta resolução e álbuns públicos",
        placeholder: "Cole o link da foto ou publicação do Facebook...",
        ctaLabel: "Buscar foto HD",
        icon: "photo",
      },
      {
        id: "audio",
        label: "Áudio MP3",
        headline: "Extrair Áudio de Vídeos do Facebook",
        subtitle: "Salva a trilha sonora original em alta qualidade",
        placeholder: "Cole o link do vídeo ou Reel do Facebook...",
        ctaLabel: "Extrair áudio",
        icon: "audio",
      },
    ],
  },
  {
    id: "tiktok",
    name: "TikTok",
    tagline: "Sem Marca HD · Áudio · Slides",
    accentHex: "#0891B2",
    accentRing: "rgba(8, 145, 178, 0.30)",
    ctaClass:
      "gm-se-cta bg-cyan-600 hover:bg-cyan-500 text-white shadow-[0_10px_24px_-12px_rgba(8,145,178,0.58)]",
    subTabActiveClass: "gm-se-subtab--active bg-cyan-600 text-white shadow-sm",
    defaultMode: "all",
    modes: [
      {
        id: "all",
        label: "Tudo em HD",
        headline: "Baixar Tudo do TikTok Sem Marca d'Água",
        subtitle: "Vídeo Full HD sem marca d'água, música original MP3, slides e capa",
        placeholder: "Cole o link do vídeo, slide ou perfil do TikTok...",
        ctaLabel: "Extrair tudo",
        icon: "all",
      },
      {
        id: "video",
        label: "Vídeo s/ Marca",
        headline: "Baixar Vídeo do TikTok HD Sem Marca d'Água",
        subtitle: "Qualidade máxima original (1080p Full HD quando disponível)",
        placeholder: "Cole o link do vídeo do TikTok...",
        ctaLabel: "Analisar vídeo",
        icon: "video",
      },
      {
        id: "audio",
        label: "Áudio Original",
        headline: "Extrair Música e Áudio Original do TikTok",
        subtitle: "Baixe o som original em MP3 pronto para edição",
        placeholder: "Cole o link do TikTok com o áudio desejado...",
        ctaLabel: "Extrair áudio",
        icon: "audio",
      },
      {
        id: "carousel",
        label: "Slides / Fotos",
        headline: "Baixar Carrossel de Fotos (Slides) do TikTok",
        subtitle: "Separa todas as imagens do modo foto em resolução original",
        placeholder: "Cole o link do carrossel de fotos do TikTok...",
        ctaLabel: "Abrir slides",
        icon: "carousel",
      },
    ],
  },
];

function SubModeIcon({ icon, size = 14 }: { icon: SubModeConfig["icon"]; size?: number }) {
  switch (icon) {
    case "video":
      return <Video size={size} strokeWidth={2.2} className="shrink-0" />;
    case "audio":
      return <Music size={size} strokeWidth={2.2} className="shrink-0" />;
    case "thumbnail":
    case "photo":
      return <ImageIcon size={size} strokeWidth={2.2} className="shrink-0" />;
    case "story":
      return <Clock size={size} strokeWidth={2.2} className="shrink-0" />;
    case "avatar":
      return <UserCircle2 size={size} strokeWidth={2.2} className="shrink-0" />;
    case "carousel":
      return <Layers size={size} strokeWidth={2.2} className="shrink-0" />;
    default:
      return <Sparkles size={size} strokeWidth={2.2} className="shrink-0" />;
  }
}

function formatCompactNumber(n?: number): string | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(".", ",")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(".", ",")}K`;
  return n.toLocaleString("pt-BR");
}

function formatRelativeTime(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^(agora|h[aá]\s)/i.test(trimmed)) return trimmed;
  const ts = Date.parse(trimmed);
  if (!Number.isFinite(ts)) return trimmed;
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMin < 1) return "agora";
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return `há ${diffH}h`;
  return new Date(ts).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function describeRealAspect(w?: number, h?: number): string | null {
  if (!w || !h || w <= 0 || h <= 0) return null;
  const ratio = w / h;
  const candidates: Array<{ label: string; r: number }> = [
    { label: "9:16", r: 9 / 16 },
    { label: "2:3", r: 2 / 3 },
    { label: "3:4", r: 3 / 4 },
    { label: "4:5", r: 4 / 5 },
    { label: "1:1", r: 1 },
    { label: "5:4", r: 5 / 4 },
    { label: "4:3", r: 4 / 3 },
    { label: "3:2", r: 3 / 2 },
    { label: "16:9", r: 16 / 9 },
    { label: "21:9", r: 21 / 9 },
  ];
  let best = candidates[0];
  let bestDiff = Math.abs(ratio - best.r);
  for (const c of candidates) {
    const diff = Math.abs(ratio - c.r);
    if (diff < bestDiff) {
      best = c;
      bestDiff = diff;
    }
  }
  return bestDiff <= 0.12 ? best.label : `${w}×${h}`;
}

export const SocialMediaEngines: React.FC<SocialMediaEnginesProps> = ({
  connections,
  onRecordCompletedTask,
  savedTasks = [],
  onRemoveSavedTask,
}) => {
  const { canEditBanners } = useGlobalBanners();
  const [platform, setPlatform] = useState<SocialPlatform>("youtube");
  const [mode, setMode] = useState<SocialEngineMode>("video");
  const [inputValue, setInputValue] = useState<string>("");
  const [isExtracting, setIsExtracting] = useState<boolean>(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [result, setResult] = useState<SocialExtractResult | null>(null);
  const [batchBusy, setBatchBusy] = useState<boolean>(false);
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [naturalDims, setNaturalDims] = useState<Record<string, { w: number; h: number }>>({});
  const [downloads, setDownloads] = useState<Record<string, ActiveDownloadState>>({});
  const [showSavedHistory, setShowSavedHistory] = useState<boolean>(false);
  const [engineIcons, setEngineIcons] = useState<SocialEngineIconsMap>(() =>
    loadCachedSocialEngineIcons()
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 639px)").matches : false
  );
  const [mobileExpandedPlatform, setMobileExpandedPlatform] = useState<SocialPlatform | null>(null);

  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const blobsRef = useRef<Map<string, { blob: Blob; filename: string }>>(new Map());
  const platformCardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 639px)");
    const sync = () => setIsMobileViewport(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Carrega ícones oficiais do banco/Storage e sincroniza automaticamente quando ADM acessa
  useEffect(() => {
    let active = true;
    void fetchSocialEngineIconsFromCloud().then((cloudIcons) => {
      if (active && cloudIcons) {
        setEngineIcons(cloudIcons);
      }
      if (active && canEditBanners && !cloudIcons) {
        void syncOfficialSocialIconsToDatabase().then((synced) => {
          if (active && synced) {
            setEngineIcons(synced);
          }
        });
      }
    });
    return () => {
      active = false;
    };
  }, [canEditBanners]);

  useEffect(() => {
    const controllers = controllersRef.current;
    return () => {
      controllers.forEach((ctrl) => {
        try {
          ctrl.abort();
        } catch {}
      });
      controllers.clear();
    };
  }, []);

  const currentPlatform = useMemo(
    () => PLATFORM_CONFIGS.find((p) => p.id === platform) || PLATFORM_CONFIGS[0],
    [platform]
  );

  const currentMode = useMemo(
    () => currentPlatform.modes.find((m) => m.id === mode) || currentPlatform.modes[0],
    [currentPlatform, mode]
  );

  const detectedOtherPlatform = useMemo(() => {
    const detected = detectSocialPlatformFromInput(inputValue);
    if (detected && detected !== platform) return detected;
    return null;
  }, [inputValue, platform]);

  const recordNaturalSize = (key: string, img: HTMLImageElement) => {
    const w = img.naturalWidth || 0;
    const h = img.naturalHeight || 0;
    if (w > 0 && h > 0) {
      setNaturalDims((prev) => {
        const cur = prev[key];
        if (cur && cur.w === w && cur.h === h) return prev;
        return { ...prev, [key]: { w, h } };
      });
    }
  };

  const handleSelectPlatform = (nextPlatform: SocialPlatform, keepInput = false) => {
    if (isMobileViewport && !keepInput && mobileExpandedPlatform === nextPlatform) {
      setMobileExpandedPlatform(null);
      return;
    }
    const cfg = PLATFORM_CONFIGS.find((p) => p.id === nextPlatform) || PLATFORM_CONFIGS[0];
    setPlatform(nextPlatform);
    setMode(cfg.defaultMode);
    setMobileExpandedPlatform(nextPlatform);
    setExtractError(null);
    setResult(null);
    setNaturalDims({});
    if (!keepInput) {
      setInputValue("");
    }
    if (isMobileViewport) {
      window.requestAnimationFrame(() => {
        platformCardRefs.current[nextPlatform]?.scrollIntoView({
          behavior: "smooth",
          block: "nearest",
        });
      });
    }
  };

  const handleSelectMode = (nextMode: SocialEngineMode) => {
    setMode(nextMode);
    setExtractError(null);
    if (result && result.mode !== nextMode) {
      setResult(null);
      setNaturalDims({});
      if (inputValue.trim()) {
        void handleExtract(platform, nextMode);
      }
    }
  };

  const handleExtract = async (
    overridePlatform?: SocialPlatform,
    overrideMode?: SocialEngineMode
  ) => {
    const targetPlatform = overridePlatform || platform;
    const targetMode = overrideMode || mode;
    const trimmed = inputValue.trim();
    if (!trimmed) {
      setExtractError(
        currentMode.isHandleInput
          ? "Digite um @usuario ou cole o link público do Instagram."
          : `Cole um link válido do ${currentPlatform.name} para analisar.`
      );
      return;
    }

    setIsExtracting(true);
    setExtractError(null);
    setBrokenImages({});
    setNaturalDims({});

    try {
      const data = await extractSocialMedia({
        platform: targetPlatform,
        mode: targetMode,
        input: trimmed,
      });
      setResult(data);
    } catch (err: any) {
      setResult(null);
      setExtractError(
        err?.message || "Não foi possível analisar este conteúdo. Verifique se ele é público."
      );
    } finally {
      setIsExtracting(false);
    }
  };

  const triggerDownloadAsset = async (params: {
    key: string;
    title: string;
    author: string;
    thumbnail: string;
    sourceUrl: string;
    directUrl: string;
    type: "video" | "audio" | "image";
    quality: string;
    resolution: string;
    extension: "mp4" | "webm" | "mp3" | "m4a" | "jpg" | "png";
    platformLabel: string;
  }): Promise<boolean> => {
    const cached = blobsRef.current.get(params.key);
    if (cached) {
      saveBlobToDevice(cached.blob, cached.filename);
      return true;
    }

    const existingCtrl = controllersRef.current.get(params.key);
    if (existingCtrl) {
      try {
        existingCtrl.abort();
      } catch {}
    }

    const controller = new AbortController();
    controllersRef.current.set(params.key, controller);

    setDownloads((prev) => ({
      ...prev,
      [params.key]: {
        status: "downloading",
        percentage: 4,
        speed: "0.0 MB/s",
        downloadedSize: "0.0 MB",
        totalSize: "--",
        statusText: "Conectando em alta resolução...",
      },
    }));

    const meta: MediaMetadata = {
      url: params.sourceUrl,
      platform,
      platformLabel: params.platformLabel,
      detectedMediaKind: params.type,
      title: params.title,
      author: params.author,
      thumbnail: params.thumbnail,
      formats: [],
    };

    const format: MediaFormatOption = {
      id: params.key,
      type: params.type,
      quality: params.quality,
      resolution: params.resolution,
      extension: params.extension,
      label: `${params.extension.toUpperCase()} · ${params.resolution}`,
      badge: params.resolution,
      directUrl: params.directUrl,
    };

    try {
      const dl = await downloadMediaItem(
        meta,
        format,
        (report) => {
          if (controller.signal.aborted) return;
          setDownloads((prev) => ({
            ...prev,
            [params.key]: {
              status: "downloading",
              percentage: Math.max(4, Math.min(99, report.percentage || 0)),
              speed: report.transferRate || "0.0 MB/s",
              downloadedSize: report.downloadedSize || "0.0 MB",
              totalSize: report.totalSize || "--",
              statusText: report.statusText || "Baixando mídia...",
            },
          }));
        },
        controller.signal,
        { connections }
      );

      if (dl.success && dl.blob) {
        blobsRef.current.set(params.key, { blob: dl.blob, filename: dl.filename });
        saveBlobToDevice(dl.blob, dl.filename);

        setDownloads((prev) => ({
          ...prev,
          [params.key]: {
            status: "completed",
            percentage: 100,
            speed: "0.0 MB/s",
            downloadedSize: prev[params.key]?.totalSize || "Concluído",
            totalSize: prev[params.key]?.totalSize || "Concluído",
            statusText: "Salvo na pasta Downloads",
            filename: dl.filename,
          },
        }));

        if (onRecordCompletedTask) {
          onRecordCompletedTask({
            id: `soc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            url: params.sourceUrl,
            directUrl: params.directUrl,
            title: params.title,
            author: params.author,
            thumbnail: params.thumbnail,
            platform,
            platformLabel: params.platformLabel,
            formatId: params.key,
            formatType: params.type,
            quality: params.quality,
            resolution: params.resolution,
            extension: params.extension,
            filesizeApprox:
              dl.blob.size > 0
                ? `${(dl.blob.size / (1024 * 1024)).toFixed(1)} MB`
                : "-- MB",
            percentage: 100,
            status: "completed",
            statusText: "Salvo na conta",
            transferRate: "0.0 MB/s",
            downloadedSize:
              dl.blob.size > 0 ? `${(dl.blob.size / (1024 * 1024)).toFixed(1)} MB` : "100%",
            totalSize:
              dl.blob.size > 0 ? `${(dl.blob.size / (1024 * 1024)).toFixed(1)} MB` : "100%",
            completedAt: new Date().toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          });
        }
        return true;
      }

      const errMsg = controller.signal.aborted
        ? "Download cancelado."
        : dl.error || "Falha ao baixar mídia em alta resolução.";
      setDownloads((prev) => ({
        ...prev,
        [params.key]: {
          status: "error",
          percentage: 0,
          speed: "0.0 MB/s",
          downloadedSize: "0.0 MB",
          totalSize: "--",
          statusText: errMsg,
          error: errMsg,
        },
      }));
      return false;
    } catch (err: any) {
      const errMsg = controller.signal.aborted
        ? "Download cancelado."
        : err?.message || "Erro ao transferir arquivo.";
      setDownloads((prev) => ({
        ...prev,
        [params.key]: {
          status: "error",
          percentage: 0,
          speed: "0.0 MB/s",
          downloadedSize: "0.0 MB",
          totalSize: "--",
          statusText: errMsg,
          error: errMsg,
        },
      }));
      return false;
    } finally {
      controllersRef.current.delete(params.key);
    }
  };

  const handleCancelDownload = (key: string) => {
    const ctrl = controllersRef.current.get(key);
    if (ctrl) {
      try {
        ctrl.abort();
      } catch {}
      controllersRef.current.delete(key);
    }
  };

  const handleBatchDownloadStories = async (stories: SocialStoryItem[]) => {
    if (!result || stories.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < stories.length) {
          const item = stories[cursor++];
          if (!item) break;
          await triggerDownloadAsset({
            key: `story_${item.id}`,
            title: item.title,
            author: result.author,
            thumbnail: item.thumbnail,
            sourceUrl: result.sourceUrl,
            directUrl: item.directUrl,
            type: item.type === "video" ? "video" : "image",
            quality: "1080p",
            resolution: item.type === "video" ? "Story Vídeo HD" : "Story Foto HD",
            extension: item.extension,
            platformLabel: "Instagram Stories",
          });
        }
      };
      await Promise.all([runWorker(), runWorker()]);
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchDownloadCarousel = async (items: MediaCarouselItem[]) => {
    if (!result || items.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < items.length) {
          const slide = items[cursor++];
          if (!slide) break;
          await triggerDownloadAsset({
            key: `slide_${slide.index}_${slide.type}`,
            title: slide.title,
            author: result.author,
            thumbnail: slide.thumbnail,
            sourceUrl: result.sourceUrl,
            directUrl: slide.directUrl,
            type: slide.type === "video" ? "video" : "image",
            quality: "original",
            resolution:
              slide.width && slide.height
                ? `${slide.width}×${slide.height}`
                : slide.type === "video"
                ? "Vídeo HD"
                : "Foto Original",
            extension: slide.extension,
            platformLabel: result.platformLabel,
          });
        }
      };
      await Promise.all([runWorker(), runWorker()]);
    } finally {
      setBatchBusy(false);
    }
  };

  const videoFormats = useMemo(
    () => (result?.formats || []).filter((f) => f.type === "video"),
    [result]
  );
  const audioFormats = useMemo(
    () => (result?.formats || []).filter((f) => f.type === "audio"),
    [result]
  );
  const imageFormats = useMemo(
    () => (result?.formats || []).filter((f) => f.type === "image"),
    [result]
  );

  const visibleVideoFormats = useMemo(() => {
    if (!result) return [];
    if (
      result.mode === "audio" ||
      result.mode === "thumbnail" ||
      result.mode === "avatar" ||
      result.mode === "photo"
    ) {
      return [];
    }
    return videoFormats;
  }, [result, videoFormats]);

  const visibleAudioFormats = useMemo(() => {
    if (!result) return [];
    if (
      result.mode === "thumbnail" ||
      result.mode === "avatar" ||
      result.mode === "photo" ||
      result.mode === "carousel"
    ) {
      return [];
    }
    if (result.mode === "video" && result.platform === "youtube") return [];
    return audioFormats;
  }, [result, audioFormats]);

  const visibleImageFormats = useMemo(() => {
    if (!result) return [];
    if (result.thumbnails && result.thumbnails.length > 0 && result.mode === "thumbnail") return [];
    if (result.carouselItems && result.carouselItems.length > 1) return [];
    if (result.profile && result.mode === "avatar") return [];
    if (result.mode === "audio") return [];
    return imageFormats;
  }, [result, imageFormats]);

  // Exibe prévia grande no formato real quando o resultado é uma mídia individual (YouTube, TikTok, Facebook ou Post único IG)
  const shouldShowRealFormatHeroPreview = Boolean(
    result &&
      result.thumbnail &&
      !brokenImages["hero_real_thumb"] &&
      result.mode !== "avatar" &&
      result.mode !== "thumbnail" &&
      !(result.stories && result.stories.length > 0) &&
      !(result.carouselItems && result.carouselItems.length > 1)
  );

  const renderFormatRow = (fmt: MediaFormatOption, idx: number) => {
    const key = `fmt_${fmt.id}_${idx}`;
    const dl = downloads[key];
    const isDownloading = dl?.status === "downloading";
    const isDone = dl?.status === "completed";
    const isErr = dl?.status === "error";

    return (
      <div
        key={key}
        className="gm-se-card gm-se-card-hover rounded-2xl p-3.5 transition-all"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                fmt.type === "video"
                  ? "gm-se-format-ico"
                  : fmt.type === "audio"
                  ? "bg-emerald-500/12 text-emerald-500"
                  : "bg-sky-500/12 text-sky-500"
              }`}
            >
              {fmt.type === "video" ? (
                <Film size={18} strokeWidth={2.1} />
              ) : fmt.type === "audio" ? (
                <Music size={18} strokeWidth={2.1} />
              ) : (
                <ImageIcon size={18} strokeWidth={2.1} />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="gm-se-title text-[13.5px] font-bold truncate">
                  {fmt.label}
                </span>
                {fmt.isPopular && (
                  <span className="gm-se-pill-soft text-[10.5px] font-bold uppercase tracking-[0.04em] px-2 py-0.5 rounded-md">
                    Máxima HD
                  </span>
                )}
              </div>
              <div className="gm-se-muted text-[12px] flex items-center gap-2 mt-0.5 tabular-nums">
                <span className="uppercase font-semibold">{fmt.extension}</span>
                {fmt.resolution && (
                  <>
                    <span className="opacity-40">·</span>
                    <span>{fmt.resolution}</span>
                  </>
                )}
                {fmt.bitrate && (
                  <>
                    <span className="opacity-40">·</span>
                    <span>{fmt.bitrate}</span>
                  </>
                )}
                {fmt.filesizeApprox && (
                  <>
                    <span className="opacity-40">·</span>
                    <span>{fmt.filesizeApprox}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDownloading ? (
              <button
                type="button"
                onClick={() => handleCancelDownload(key)}
                className="gm-se-cancel-btn h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
              >
                <X size={13} />
                <span>Cancelar</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (!result) return;
                  void triggerDownloadAsset({
                    key,
                    title: result.title,
                    author: result.author,
                    thumbnail: result.thumbnail,
                    sourceUrl: result.sourceUrl,
                    directUrl: fmt.directUrl || result.sourceUrl,
                    type: fmt.type,
                    quality: fmt.quality,
                    resolution: fmt.resolution || fmt.bitrate || fmt.quality,
                    extension: fmt.extension,
                    platformLabel: result.platformLabel,
                  });
                }}
                className={`h-9 px-4 rounded-xl text-[12.5px] font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all active:scale-[0.98] ${
                  isDone
                    ? "gm-se-cta bg-emerald-600 hover:bg-emerald-500 text-white"
                    : currentPlatform.ctaClass
                }`}
              >
                {isDone ? (
                  <>
                    <Check size={14} strokeWidth={2.6} />
                    <span>Salvar novamente</span>
                  </>
                ) : (
                  <>
                    <Download size={14} strokeWidth={2.3} />
                    <span>{fmt.type === "audio" ? "Extrair MP3" : "Baixar HD"}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {(isDownloading || isErr) && (
          <div className="mt-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11.5px] tabular-nums">
              <span
                className={`truncate font-medium ${
                  isErr ? "text-rose-500" : "gm-se-muted"
                }`}
              >
                {dl.statusText}
              </span>
              {isDownloading && (
                <span className="gm-se-title font-bold shrink-0">
                  {dl.percentage}% · {dl.speed}
                </span>
              )}
            </div>
            {isDownloading && (
              <div className="gm-se-progress-track h-1.5 w-full rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{
                    width: `${Math.max(4, dl.percentage)}%`,
                    backgroundColor: currentPlatform.accentHex,
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const heroDims = naturalDims["hero_real_thumb"];
  const heroAspectLabel = describeRealAspect(heroDims?.w, heroDims?.h);

  const renderPlatformCard = (cfg: PlatformConfig, isSelected: boolean) => {
    const iconSrc = engineIcons[cfg.id] || LOCAL_SOCIAL_ENGINE_ICONS[cfg.id];
    return (
      <button
        type="button"
        onClick={() => handleSelectPlatform(cfg.id)}
        aria-pressed={isSelected}
        aria-expanded={isMobileViewport ? isSelected : undefined}
        className={`gm-social-card group w-full text-left rounded-[18px] px-3.5 py-3.5 transition-all duration-300 cursor-pointer flex items-center gap-3.5 ${
          isSelected
            ? `gm-social-card--active gm-social-liquid--${cfg.id}`
            : "gm-social-card--idle"
        }`}
      >
        {/* Logo 3D PNG posicionado estrategicamente à esquerda */}
        <div className="relative w-12 h-12 sm:w-[52px] sm:h-[52px] shrink-0 flex items-center justify-center">
          <img
            src={iconSrc}
            alt={cfg.name}
            loading="eager"
            decoding="async"
            draggable={false}
            onError={(e) => {
              const fallback = LOCAL_SOCIAL_ENGINE_ICONS[cfg.id];
              if (
                e.currentTarget.src !== fallback &&
                !e.currentTarget.src.endsWith(fallback)
              ) {
                e.currentTarget.src = fallback;
              }
            }}
            className={`w-full h-full object-contain select-none pointer-events-none transition-all duration-300 ${
              isSelected
                ? "scale-[1.07] drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
                : "opacity-92 group-hover:opacity-100 group-hover:scale-[1.04] drop-shadow-[0_6px_12px_rgba(0,0,0,0.22)]"
            }`}
          />
        </div>

        {/* Nome da rede + legenda das funcionalidades abaixo */}
        <div className="min-w-0 flex-1">
          <div className="gm-social-card-title text-[15px] sm:text-[15.5px] font-extrabold tracking-[-0.02em] leading-tight truncate transition-colors">
            {cfg.name}
          </div>
          <div className="gm-social-card-sub text-[11.5px] font-medium mt-1 leading-snug line-clamp-2 transition-colors">
            {cfg.tagline}
          </div>
        </div>

        {/* Indicador minimalista de expansão no mobile (sem caixa ao redor do ícone) */}
        {isMobileViewport && (
          <ChevronDown
            size={18}
            strokeWidth={2.2}
            className={`shrink-0 transition-transform duration-200 ${
              isSelected ? "rotate-180 !text-white" : "gm-se-muted opacity-65"
            }`}
          />
        )}
      </button>
    );
  };

  const renderEngineWorkspace = () => (
    <div className="space-y-3 sm:space-y-4 animate-fadeIn">
      {/* 2. PAINEL MINIMALISTA DE SESSÕES + CAMPO DE LINK */}
      <div className="gm-se-panel rounded-[20px] sm:rounded-[22px] p-3 sm:p-3.5 space-y-3.5">
        <div className="gm-se-subbar rounded-[14px] p-1">
          {isMobileViewport ? (
            /* Mobile App Premium: sessões empilhadas, tipografia limpa, sem caixas ou legendas redundantes */
            <div className="flex flex-col gap-1">
              {currentPlatform.modes.map((m) => {
                const isSelected = currentMode.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMode(m.id)}
                    aria-pressed={isSelected}
                    className={`w-full min-h-[44px] px-4 py-2.5 rounded-[11px] flex items-center justify-between gap-3 text-left transition-all duration-150 cursor-pointer ${
                      isSelected ? currentPlatform.subTabActiveClass : "gm-se-subtab"
                    }`}
                  >
                    <span className="text-[13.5px] font-bold tracking-[-0.01em] truncate">
                      {m.label}
                    </span>
                    {isSelected && (
                      <Check size={15} strokeWidth={2.6} className="shrink-0 !text-white" />
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            /* Desktop: barra segmentada horizontal limpa e minimalista */
            <div
              className="grid gap-1"
              style={{
                gridTemplateColumns: `repeat(${currentPlatform.modes.length}, minmax(0, 1fr))`,
              }}
            >
              {currentPlatform.modes.map((m) => {
                const isSelected = currentMode.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMode(m.id)}
                    aria-pressed={isSelected}
                    className={`h-10 px-3 rounded-[10px] text-[12.5px] font-bold inline-flex items-center justify-center transition-all duration-150 cursor-pointer whitespace-nowrap min-w-0 ${
                      isSelected ? currentPlatform.subTabActiveClass : "gm-se-subtab"
                    }`}
                  >
                    <span className="truncate">{m.label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 3. ÁREA DE ENTRADA ULTRA-MINIMALISTA (DIRETO AO PONTO) */}
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="gm-se-input-wrap relative flex-1 min-w-0 flex items-center rounded-[14px]">
              <input
                type="text"
                value={inputValue}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  if (extractError) setExtractError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    void handleExtract();
                  }
                }}
                placeholder={currentMode.placeholder}
                className="gm-se-input w-full h-12 bg-transparent text-[14px] font-medium focus:outline-none pl-4 pr-3"
              />
              {inputValue && (
                <button
                  type="button"
                  onClick={() => {
                    setInputValue("");
                    setExtractError(null);
                    setResult(null);
                    setNaturalDims({});
                  }}
                  aria-label="Limpar campo"
                  className="gm-se-clear-btn mr-2 w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer shrink-0"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleExtract()}
              disabled={isExtracting}
              className={`h-12 px-5 sm:px-6 rounded-[14px] text-[14px] font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-all active:scale-[0.985] disabled:opacity-65 disabled:cursor-wait shrink-0 ${currentPlatform.ctaClass}`}
            >
              {isExtracting ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  <span>Analisando...</span>
                </>
              ) : (
                <span>{currentMode.ctaLabel}</span>
              )}
            </button>
          </div>

          {/* Sugestão inteligente quando o usuário cola link de outra rede */}
          {detectedOtherPlatform && (
            <div className="gm-se-alert-warn flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-[12.5px]">
              <span className="font-medium">
                Link do{" "}
                <strong className="font-extrabold">
                  {PLATFORM_CONFIGS.find((p) => p.id === detectedOtherPlatform)?.name}
                </strong>{" "}
                detectado. Deseja abrir no motor dedicado?
              </span>
              <button
                type="button"
                onClick={() => {
                  const nextCfg = PLATFORM_CONFIGS.find(
                    (p) => p.id === detectedOtherPlatform
                  )!;
                  handleSelectPlatform(detectedOtherPlatform, true);
                  void handleExtract(detectedOtherPlatform, nextCfg.defaultMode);
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 !text-slate-950 font-extrabold text-[11.5px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer shrink-0 transition-colors"
              >
                <span>Trocar e analisar</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}

          {/* Mensagem de erro clara */}
          {extractError && (
            <div className="gm-se-alert-err flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-[12.5px]">
              <AlertCircle size={16} className="text-rose-500 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{extractError}</span>
            </div>
          )}
        </div>
      </div>

      {/* 4. RESULTADO EXTRAÍDO DO MOTOR DEDICADO */}
      {result && (
        <div className="gm-se-panel rounded-[22px] p-4 sm:p-5 space-y-5 animate-fadeIn">
          {/* Cabeçalho da Mídia (exceto modo Avatar que tem spotlight próprio) */}
          {!(result.mode === "avatar" && result.profile) && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  {/* Avatar / Miniatura compacta no cabeçalho apenas quando houver galeria/stories ou sem prévia grande */}
                  {!shouldShowRealFormatHeroPreview && (
                    <div className="gm-se-media-stage w-14 h-14 rounded-2xl overflow-hidden shrink-0 flex items-center justify-center">
                      {result.thumbnail && !brokenImages["header_thumb"] ? (
                        <img
                          src={getProxiedThumbnailUrl(result.thumbnail)}
                          alt={result.title}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, header_thumb: true }))
                          }
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <img
                          src={
                            engineIcons[result.platform] ||
                            LOCAL_SOCIAL_ENGINE_ICONS[result.platform]
                          }
                          alt={result.platformLabel}
                          className="w-9 h-9 object-contain"
                        />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-[11px] font-extrabold uppercase tracking-[0.05em]"
                        style={{ color: currentPlatform.accentHex }}
                      >
                        {result.platformLabel}
                      </span>
                      {result.duration && (
                        <>
                          <span className="gm-se-muted opacity-50">·</span>
                          <span className="gm-se-muted text-[11.5px] font-semibold tabular-nums">
                            {result.duration}
                          </span>
                        </>
                      )}
                      {result.profile?.followersCount && (
                        <>
                          <span className="gm-se-muted opacity-50">·</span>
                          <span className="gm-se-muted text-[11.5px] font-semibold tabular-nums">
                            {formatCompactNumber(result.profile.followersCount)} seguidores
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="gm-se-title text-[15px] sm:text-[16px] font-extrabold leading-snug line-clamp-2 mt-0.5">
                      {result.title}
                    </h4>
                    {result.author && (
                      <p className="gm-se-muted text-[12px] truncate mt-0.5">
                        {result.author}
                      </p>
                    )}
                    {result.profile?.biography && (
                      <p className="gm-se-muted text-[11.5px] line-clamp-2 mt-1 opacity-90">
                        {result.profile.biography}
                      </p>
                    )}
                  </div>
                </div>

                {/* Ação rápida em lote quando houver Stories ou Carrossel */}
                {result.stories && result.stories.length > 0 && (
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatchDownloadStories(result.stories!)}
                    className={`h-10 px-4 rounded-xl text-[12.5px] font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer shrink-0 disabled:opacity-60 ${currentPlatform.ctaClass}`}
                  >
                    {batchBusy ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Baixando Stories...</span>
                      </>
                    ) : (
                      <>
                        <Download size={14} strokeWidth={2.4} />
                        <span>Baixar todos os {result.stories.length} Stories</span>
                      </>
                    )}
                  </button>
                )}

                {result.carouselItems && result.carouselItems.length > 1 && (
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={() => void handleBatchDownloadCarousel(result.carouselItems!)}
                    className={`h-10 px-4 rounded-xl text-[12.5px] font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer shrink-0 disabled:opacity-60 ${currentPlatform.ctaClass}`}
                  >
                    {batchBusy ? (
                      <>
                        <Loader2 size={14} className="animate-spin" />
                        <span>Baixando itens...</span>
                      </>
                    ) : (
                      <>
                        <Download size={14} strokeWidth={2.4} />
                        <span>Baixar todos ({result.carouselItems.length} itens)</span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* PRÉVIA EM FORMATO REAL (YouTube 16:9 / Shorts 9:16, TikTok 9:16, Facebook real, Instagram 4:5 / 9:16 / 1:1) */}
              {shouldShowRealFormatHeroPreview && (
                <div className="gm-se-media-stage relative rounded-2xl p-3 sm:p-4 flex flex-col items-center justify-center overflow-hidden">
                  <div className="relative inline-flex items-center justify-center max-w-full">
                    <img
                      src={getProxiedThumbnailUrl(result.thumbnail)}
                      alt={result.title}
                      referrerPolicy="no-referrer"
                      onLoad={(e) => recordNaturalSize("hero_real_thumb", e.currentTarget)}
                      onError={() =>
                        setBrokenImages((prev) => ({ ...prev, hero_real_thumb: true }))
                      }
                      className="block w-auto h-auto max-w-full max-h-[380px] rounded-xl object-contain shadow-[0_14px_34px_-16px_rgba(0,0,0,0.45)]"
                    />
                    {(heroAspectLabel || heroDims) && (
                      <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/75 !text-white text-[10.5px] font-extrabold tracking-[0.03em] tabular-nums backdrop-blur-sm">
                        {heroAspectLabel}
                        {heroDims ? ` · ${heroDims.w}×${heroDims.h}` : ""}
                      </span>
                    )}
                    {result.duration && (
                      <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/75 !text-white text-[11px] font-bold tabular-nums backdrop-blur-sm">
                        {result.duration}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="gm-se-divider h-px w-full" />
            </div>
          )}

          {/* Nota informativa (ex.: conta privada ou sem stories ativos) */}
          {result.note && (
            <div className="gm-se-alert-warn flex items-start gap-2.5 rounded-xl px-3.5 py-3 text-[12.5px]">
              <AlertCircle size={16} className="text-amber-500 shrink-0 mt-0.5" />
              <span className="font-medium leading-relaxed">{result.note}</span>
            </div>
          )}

          {/* A. INSTAGRAM FOTO DE PERFIL EM FULL HD ORIGINAL (FORMATO REAL SEM CORTES) */}
          {result.profile &&
            (result.mode === "avatar" ||
              (result.mode === "story" && (!result.stories || result.stories.length === 0))) && (
              <div className="gm-se-card rounded-2xl p-4 sm:p-5">
                <div className="flex flex-col md:flex-row items-center md:items-start gap-5">
                  <div className="gm-se-media-stage relative rounded-2xl overflow-hidden shrink-0 max-w-[220px]">
                    {result.profile.avatarHdUrl && !brokenImages["ig_avatar_hd"] ? (
                      <img
                        src={getProxiedThumbnailUrl(result.profile.avatarHdUrl)}
                        alt={`Foto de perfil @${result.profile.username}`}
                        referrerPolicy="no-referrer"
                        onLoad={(e) => recordNaturalSize("ig_avatar_hd", e.currentTarget)}
                        onError={() =>
                          setBrokenImages((prev) => ({ ...prev, ig_avatar_hd: true }))
                        }
                        className="block w-auto h-auto max-w-[220px] max-h-[220px] object-contain"
                      />
                    ) : (
                      <div className="w-40 h-40 flex items-center justify-center gm-se-muted">
                        <UserCircle2 size={48} />
                      </div>
                    )}
                    {naturalDims["ig_avatar_hd"] && (
                      <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded-md bg-black/75 !text-white text-[10px] font-bold tabular-nums">
                        {naturalDims["ig_avatar_hd"].w}×{naturalDims["ig_avatar_hd"].h}
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 text-center md:text-left space-y-3">
                    <div>
                      <div className="flex items-center justify-center md:justify-start gap-2 flex-wrap">
                        <h4 className="gm-se-title text-[18px] font-extrabold tracking-[-0.02em]">
                          @{result.profile.username}
                        </h4>
                        {result.profile.isVerified && (
                          <CheckCircle2 size={16} className="text-sky-500 shrink-0" />
                        )}
                        {result.profile.isPrivate && (
                          <span className="gm-se-alert-warn text-[11px] font-bold px-2 py-0.5 rounded-md">
                            Perfil privado
                          </span>
                        )}
                      </div>
                      {result.profile.fullName && (
                        <p className="gm-se-muted text-[13.5px] font-semibold mt-0.5">
                          {result.profile.fullName}
                        </p>
                      )}
                      {formatCompactNumber(result.profile.followersCount) && (
                        <p className="gm-se-muted text-[12px] font-semibold mt-1 tabular-nums">
                          {formatCompactNumber(result.profile.followersCount)} seguidores
                        </p>
                      )}
                    </div>

                    {result.profile.biography && (
                      <p className="gm-se-muted text-[12.5px] leading-relaxed max-w-xl whitespace-pre-line line-clamp-3">
                        {result.profile.biography}
                      </p>
                    )}

                    {result.profile.avatarHdUrl &&
                      (() => {
                        const avatarKey = `avatar_${result.profile!.username}`;
                        const dl = downloads[avatarKey];
                        const isDownloading = dl?.status === "downloading";
                        const isDone = dl?.status === "completed";
                        return (
                          <div className="pt-1 space-y-2">
                            <button
                              type="button"
                              disabled={isDownloading}
                              onClick={() =>
                                void triggerDownloadAsset({
                                  key: avatarKey,
                                  title: `Foto Perfil Full HD @${result.profile!.username}`,
                                  author: `@${result.profile!.username}`,
                                  thumbnail: result.profile!.avatarHdUrl,
                                  sourceUrl: result.sourceUrl,
                                  directUrl: result.profile!.avatarHdUrl,
                                  type: "image",
                                  quality: "original",
                                  resolution: "Full HD Original",
                                  extension: "jpg",
                                  platformLabel: "Instagram · Perfil Full HD",
                                })
                              }
                              className={`h-11 px-5 rounded-xl text-[13px] font-extrabold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-all active:scale-[0.98] ${
                                isDone
                                  ? "gm-se-cta bg-emerald-600 hover:bg-emerald-500 text-white"
                                  : currentPlatform.ctaClass
                              }`}
                            >
                              {isDownloading ? (
                                <>
                                  <Loader2 size={15} className="animate-spin" />
                                  <span>Baixando Full HD ({dl.percentage}%)...</span>
                                </>
                              ) : isDone ? (
                                <>
                                  <Check size={15} strokeWidth={2.6} />
                                  <span>Salvo em Full HD · Baixar novamente</span>
                                </>
                              ) : (
                                <>
                                  <Download size={15} strokeWidth={2.4} />
                                  <span>Baixar Foto de Perfil em Full HD</span>
                                </>
                              )}
                            </button>
                            {dl?.status === "error" && (
                              <p className="text-[12px] text-rose-500 font-medium">
                                {dl.error}
                              </p>
                            )}
                          </div>
                        );
                      })()}
                  </div>
                </div>
              </div>
            )}

          {/* B. INSTAGRAM STORIES PÚBLICOS — GALERIA NO FORMATO REAL */}
          {result.stories && result.stories.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h5 className="gm-se-kicker text-[12.5px] font-extrabold uppercase tracking-[0.05em] tabular-nums">
                  Stories Públicos Encontrados ({result.stories.length})
                </h5>
                <span className="gm-se-muted text-[11.5px] font-medium">
                  Formato real · Alta resolução
                </span>
              </div>

              <div className="columns-2 sm:columns-3 lg:columns-4 gap-3.5">
                {result.stories.map((story) => {
                  const key = `story_${story.id}`;
                  const dl = downloads[key];
                  const isDownloading = dl?.status === "downloading";
                  const isDone = dl?.status === "completed";
                  const isErr = dl?.status === "error";
                  const relTime = formatRelativeTime(story.takenAt);
                  const dims = naturalDims[key];
                  const ratioTag = describeRealAspect(
                    dims?.w || story.width,
                    dims?.h || story.height
                  );

                  return (
                    <div
                      key={story.id}
                      className="gm-se-card break-inside-avoid mb-3.5 rounded-2xl overflow-hidden flex flex-col"
                    >
                      <div className="gm-se-media-stage relative overflow-hidden">
                        {story.thumbnail && !brokenImages[key] ? (
                          <img
                            src={getProxiedThumbnailUrl(story.thumbnail)}
                            alt={story.title}
                            referrerPolicy="no-referrer"
                            onLoad={(e) => recordNaturalSize(key, e.currentTarget)}
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [key]: true }))
                            }
                            className="block w-full h-auto max-h-[420px] object-contain"
                          />
                        ) : (
                          <div className="aspect-[9/16] w-full flex items-center justify-center gm-se-muted">
                            {story.type === "video" ? (
                              <Film size={28} />
                            ) : (
                              <ImageIcon size={28} />
                            )}
                          </div>
                        )}

                        <div className="absolute inset-x-0 top-0 p-2 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent">
                          <span className="text-[10px] font-extrabold uppercase tracking-[0.05em] px-2 py-0.5 rounded-md bg-black/70 !text-white inline-flex items-center gap-1">
                            {story.type === "video" ? (
                              <>
                                <Play size={9} fill="currentColor" />
                                <span>Vídeo</span>
                              </>
                            ) : (
                              <>
                                <ImageIcon size={9} />
                                <span>Foto</span>
                              </>
                            )}
                          </span>
                          <span className="text-[10.5px] font-bold !text-white/95 tabular-nums bg-black/60 px-1.5 py-0.5 rounded-md">
                            #{String(story.index).padStart(2, "0")}
                          </span>
                        </div>

                        {(relTime || story.duration || ratioTag) && (
                          <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between text-[10px] font-semibold !text-white/95 tabular-nums">
                            <span>{relTime || ratioTag || ""}</span>
                            <span>{story.duration || ""}</span>
                          </div>
                        )}
                      </div>

                      <div className="p-2.5 space-y-2">
                        {isDownloading && (
                          <div className="space-y-1">
                            <div className="gm-se-title flex items-center justify-between text-[10.5px] font-bold tabular-nums">
                              <span>Baixando...</span>
                              <span>{dl.percentage}%</span>
                            </div>
                            <div className="gm-se-progress-track h-1 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-200"
                                style={{
                                  width: `${Math.max(5, dl.percentage)}%`,
                                  backgroundColor: currentPlatform.accentHex,
                                }}
                              />
                            </div>
                          </div>
                        )}

                        {isErr && (
                          <p className="text-[11px] text-rose-500 font-medium leading-snug">
                            {dl.error}
                          </p>
                        )}

                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={() =>
                            void triggerDownloadAsset({
                              key,
                              title: story.title,
                              author: result.author,
                              thumbnail: story.thumbnail,
                              sourceUrl: result.sourceUrl,
                              directUrl: story.directUrl,
                              type: story.type === "video" ? "video" : "image",
                              quality: "1080p",
                              resolution:
                                story.type === "video" ? "Story Vídeo HD" : "Story Foto HD",
                              extension: story.extension,
                              platformLabel: "Instagram Stories",
                            })
                          }
                          className={`w-full h-9 rounded-xl text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-60 ${
                            isDone
                              ? "gm-se-cta bg-emerald-600 hover:bg-emerald-500 text-white"
                              : currentPlatform.ctaClass
                          }`}
                        >
                          {isDownloading ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : isDone ? (
                            <>
                              <Check size={13} strokeWidth={2.6} />
                              <span>Salvo HD</span>
                            </>
                          ) : (
                            <>
                              <Download size={13} strokeWidth={2.4} />
                              <span>Baixar HD</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* C. YOUTUBE THUMBNAILS — TODAS AS RESOLUÇÕES NO FORMATO REAL (16:9 e 4:3 SEM CORTES) */}
          {result.thumbnails && result.thumbnails.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h5 className="gm-se-kicker text-[12.5px] font-extrabold uppercase tracking-[0.05em] tabular-nums">
                  Thumbnails Oficiais ({result.thumbnails.length} resoluções)
                </h5>
                <span className="gm-se-muted text-[11.5px] font-medium">
                  Proporção real original
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start">
                {result.thumbnails.map((thumb: SocialThumbnailVariant, idx: number) => {
                  const key = `yt_thumb_${thumb.id}`;
                  const dl = downloads[key];
                  const isDownloading = dl?.status === "downloading";
                  const isDone = dl?.status === "completed";
                  const dims = naturalDims[key];
                  const realW = dims?.w || thumb.width;
                  const realH = dims?.h || thumb.height;
                  const aspectTag = describeRealAspect(realW, realH);

                  return (
                    <div
                      key={thumb.id}
                      className="gm-se-card rounded-2xl overflow-hidden flex flex-col"
                    >
                      <div
                        className="gm-se-media-stage relative w-full overflow-hidden flex items-center justify-center"
                        style={{ aspectRatio: `${realW} / ${realH}` }}
                      >
                        <img
                          src={getProxiedThumbnailUrl(thumb.url)}
                          alt={`${result.title} ${thumb.resolution}`}
                          referrerPolicy="no-referrer"
                          onLoad={(e) => recordNaturalSize(key, e.currentTarget)}
                          className="w-full h-full object-contain"
                        />
                        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-black/75 !text-white text-[11px] font-extrabold tabular-nums">
                            {aspectTag ? `${aspectTag} · ` : ""}
                            {realW}×{realH}
                          </span>
                          {idx === 0 && (
                            <span className="px-2 py-0.5 rounded-md bg-red-600 !text-white text-[10px] font-extrabold uppercase tracking-[0.04em]">
                              Máxima
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="gm-se-title text-[13px] font-bold truncate">
                            {thumb.label}
                          </div>
                          <div className="gm-se-muted text-[11.5px] tabular-nums">
                            JPG · {realW} × {realH} px
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={() =>
                            void triggerDownloadAsset({
                              key,
                              title: `${result.title} Thumbnail ${thumb.resolution}`,
                              author: result.author,
                              thumbnail: thumb.url,
                              sourceUrl: result.sourceUrl,
                              directUrl: thumb.url,
                              type: "image",
                              quality: thumb.id,
                              resolution: thumb.resolution,
                              extension: thumb.extension,
                              platformLabel: "YouTube · Thumbnail",
                            })
                          }
                          className={`h-9 px-3.5 rounded-xl text-[12px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 transition-all active:scale-[0.98] ${
                            isDone
                              ? "gm-se-cta bg-emerald-600 hover:bg-emerald-500 text-white"
                              : currentPlatform.ctaClass
                          }`}
                        >
                          {isDownloading ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : isDone ? (
                            <>
                              <Check size={13} strokeWidth={2.6} />
                              <span>Salvo</span>
                            </>
                          ) : (
                            <>
                              <Download size={13} strokeWidth={2.4} />
                              <span>Baixar JPG</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* D. CARROSSEL / GALERIA / SLIDES NO FORMATO REAL (ZERO CORTE) */}
          {result.carouselItems && result.carouselItems.length > 1 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h5 className="gm-se-kicker text-[12.5px] font-extrabold uppercase tracking-[0.05em] tabular-nums">
                  Galeria Completa ({result.carouselItems.length} mídias)
                </h5>
                <span className="gm-se-muted text-[11.5px] font-medium">
                  Miniaturas na proporção real
                </span>
              </div>

              <div className="columns-2 sm:columns-3 lg:columns-4 gap-3.5">
                {result.carouselItems.map((slide) => {
                  const key = `slide_${slide.index}_${slide.type}`;
                  const dl = downloads[key];
                  const isDownloading = dl?.status === "downloading";
                  const isDone = dl?.status === "completed";
                  const isErr = dl?.status === "error";
                  const dims = naturalDims[key];
                  const realW = dims?.w || slide.width;
                  const realH = dims?.h || slide.height;
                  const ratioTag = describeRealAspect(realW, realH);

                  return (
                    <div
                      key={key}
                      className="gm-se-card break-inside-avoid mb-3.5 rounded-2xl overflow-hidden flex flex-col"
                    >
                      <div className="gm-se-media-stage relative overflow-hidden">
                        {slide.thumbnail && !brokenImages[key] ? (
                          <img
                            src={getProxiedThumbnailUrl(slide.thumbnail)}
                            alt={slide.title}
                            referrerPolicy="no-referrer"
                            onLoad={(e) => recordNaturalSize(key, e.currentTarget)}
                            onError={() =>
                              setBrokenImages((prev) => ({ ...prev, [key]: true }))
                            }
                            className="block w-full h-auto max-h-[420px] object-contain"
                          />
                        ) : (
                          <div className="aspect-square w-full flex items-center justify-center gm-se-muted">
                            {slide.type === "video" ? (
                              <Film size={26} />
                            ) : (
                              <ImageIcon size={26} />
                            )}
                          </div>
                        )}
                        <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1">
                          <span className="px-2 py-0.5 rounded-md bg-black/75 !text-white text-[10px] font-extrabold uppercase inline-flex items-center gap-1">
                            {slide.type === "video" ? (
                              <>
                                <Play size={9} fill="currentColor" />
                                <span>Vídeo</span>
                              </>
                            ) : (
                              <span>Foto</span>
                            )}
                          </span>
                          <span className="px-1.5 py-0.5 rounded-md bg-black/75 !text-white text-[10.5px] font-bold tabular-nums">
                            {String(slide.index).padStart(2, "0")}
                          </span>
                        </div>
                        {ratioTag && (
                          <span className="absolute bottom-2 left-2 px-1.5 py-0.5 rounded-md bg-black/70 !text-white text-[10px] font-bold tabular-nums">
                            {ratioTag}
                          </span>
                        )}
                      </div>

                      <div className="p-2.5 space-y-2">
                        {realW && realH && (
                          <div className="gm-se-muted text-[11px] font-medium tabular-nums">
                            {realW} × {realH} px
                          </div>
                        )}
                        {isErr && (
                          <p className="text-[11px] text-rose-500 font-medium leading-snug">
                            {dl.error}
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={isDownloading}
                          onClick={() =>
                            void triggerDownloadAsset({
                              key,
                              title: slide.title,
                              author: result.author,
                              thumbnail: slide.thumbnail,
                              sourceUrl: result.sourceUrl,
                              directUrl: slide.directUrl,
                              type: slide.type === "video" ? "video" : "image",
                              quality: "original",
                              resolution:
                                realW && realH
                                  ? `${realW}×${realH}`
                                  : slide.type === "video"
                                  ? "Vídeo HD"
                                  : "Foto Original",
                              extension: slide.extension,
                              platformLabel: result.platformLabel,
                            })
                          }
                          className={`w-full h-9 rounded-xl text-[12px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-60 ${
                            isDone
                              ? "gm-se-cta bg-emerald-600 hover:bg-emerald-500 text-white"
                              : currentPlatform.ctaClass
                          }`}
                        >
                          {isDownloading ? (
                            <>
                              <Loader2 size={13} className="animate-spin" />
                              <span className="tabular-nums">{dl.percentage}%</span>
                            </>
                          ) : isDone ? (
                            <>
                              <Check size={13} strokeWidth={2.6} />
                              <span>Salvo HD</span>
                            </>
                          ) : (
                            <>
                              <Download size={13} strokeWidth={2.4} />
                              <span>Baixar HD</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* E. VÍDEOS EM ALTA RESOLUÇÃO */}
          {visibleVideoFormats.length > 0 && (
            <div className="space-y-2.5">
              <h5 className="gm-se-kicker text-[12.5px] font-extrabold uppercase tracking-[0.05em]">
                Vídeos em Alta Resolução ({visibleVideoFormats.length})
              </h5>
              <div className="space-y-2">
                {visibleVideoFormats.map((fmt, idx) => renderFormatRow(fmt, idx))}
              </div>
            </div>
          )}

          {/* F. ÁUDIO / MÚSICA ORIGINAL */}
          {visibleAudioFormats.length > 0 && (
            <div className="space-y-2.5">
              <h5 className="gm-se-kicker text-[12.5px] font-extrabold uppercase tracking-[0.05em]">
                Áudio e Música Original ({visibleAudioFormats.length})
              </h5>
              <div className="space-y-2">
                {visibleAudioFormats.map((fmt, idx) => renderFormatRow(fmt, idx + 100))}
              </div>
            </div>
          )}

          {/* G. FOTOS / CAPAS EM ALTA RESOLUÇÃO */}
          {visibleImageFormats.length > 0 && (
            <div className="space-y-2.5">
              <h5 className="gm-se-kicker text-[12.5px] font-extrabold uppercase tracking-[0.05em]">
                Fotos e Capas em Alta Resolução ({visibleImageFormats.length})
              </h5>
              <div className="space-y-2">
                {visibleImageFormats.map((fmt, idx) => renderFormatRow(fmt, idx + 200))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className="space-y-3.5 sm:space-y-4"
      style={{ ["--se-accent-ring" as any]: currentPlatform.accentRing }}
    >
      {/* 1. SELETOR DE MOTORES DEDICADOS POR REDE SOCIAL */}
      {isMobileViewport ? (
        /* Versão Mobile App Premium: ao tocar em YouTube/Instagram/Facebook/TikTok, abre imediatamente abaixo do card selecionado */
        <div className="flex flex-col gap-2.5">
          {PLATFORM_CONFIGS.map((cfg) => {
            const isExpandedCard = mobileExpandedPlatform === cfg.id;
            return (
              <div
                key={cfg.id}
                ref={(el) => {
                  platformCardRefs.current[cfg.id] = el;
                }}
                className="space-y-2.5"
              >
                {renderPlatformCard(cfg, isExpandedCard)}
                {isExpandedCard && renderEngineWorkspace()}
              </div>
            );
          })}
        </div>
      ) : (
        /* Versão Desktop: 4 cards lado a lado + área de trabalho completa abaixo */
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {PLATFORM_CONFIGS.map((cfg) => (
              <React.Fragment key={cfg.id}>
                {renderPlatformCard(cfg, cfg.id === platform)}
              </React.Fragment>
            ))}
          </div>
          {renderEngineWorkspace()}
        </>
      )}

      {/* 5. HISTÓRICO PRIVADO SALVO NA CONTA DO USUÁRIO (EXCLUSÃO APENAS MANUAL) */}
      {savedTasks.length > 0 && (
        <div className="gm-se-panel rounded-[18px] px-4 py-3.5 space-y-3">
          <button
            type="button"
            onClick={() => setShowSavedHistory((v) => !v)}
            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="gm-se-title text-[13.5px] font-bold tracking-[-0.01em] truncate">
              Downloads salvos ({savedTasks.length})
            </span>
            <ChevronDown
              size={16}
              className={`gm-se-muted shrink-0 transition-transform duration-200 ${
                showSavedHistory ? "rotate-180" : ""
              }`}
            />
          </button>

          {showSavedHistory && (
            <div className="space-y-2 pt-1">
              {savedTasks.slice(0, 30).map((task) => (
                <div
                  key={task.id}
                  className="gm-se-card rounded-xl p-2.5 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {task.thumbnail ? (
                      <div className="gm-se-media-stage w-10 h-10 rounded-lg overflow-hidden shrink-0 flex items-center justify-center">
                        <img
                          src={getProxiedThumbnailUrl(task.thumbnail)}
                          alt={task.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    ) : (
                      <div className="gm-se-format-ico w-10 h-10 rounded-lg flex items-center justify-center shrink-0">
                        {task.formatType === "audio" ? (
                          <Music size={15} />
                        ) : task.formatType === "image" ? (
                          <ImageIcon size={15} />
                        ) : (
                          <Film size={15} />
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="gm-se-title text-[12.5px] font-bold truncate">
                        {task.title}
                      </div>
                      <div className="gm-se-muted text-[11px] flex items-center gap-1.5 tabular-nums truncate">
                        <span className="uppercase font-semibold">{task.extension}</span>
                        <span>·</span>
                        <span>{task.platformLabel}</span>
                        {task.filesizeApprox && task.filesizeApprox !== "-- MB" && (
                          <>
                            <span>·</span>
                            <span>{task.filesizeApprox}</span>
                          </>
                        )}
                        {task.completedAt && (
                          <>
                            <span>·</span>
                            <span>{task.completedAt}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {onRemoveSavedTask && (
                    <button
                      type="button"
                      onClick={() => onRemoveSavedTask(task)}
                      aria-label="Apagar registro"
                      className="gm-se-clear-btn w-8 h-8 rounded-lg flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
