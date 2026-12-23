import React, { useState, useEffect, useRef } from "react";
import {
  Download,
  Video,
  Music,
  Check,
  Film,
  Trash2,
  Loader2,
  CheckCircle2,
  Play,
  Pause,
  RotateCcw,
  Plus,
  Zap,
  Image as ImageIcon,
  HardDriveDownload,
  ChevronDown,
  ArrowRightLeft,
  Globe,
  Share2,
  Lock,
} from "lucide-react";
import {
  fetchMediaMetadata,
  downloadMediaItem,
  pauseServerJob,
  saveBlobToDevice,
  getProxiedThumbnailUrl,
  detectPlatform,
  MediaMetadata,
  MediaCarouselItem,
  MediaFormatOption,
  getPlatformBadge,
  BatchDownloadTask,
} from "../../lib/mediaExtractor";
import { resolveBannerVariantForViewport } from "../../lib/globalBanners";
import { useGlobalBanners } from "../../store/GlobalBannersContext";
import { useAuth } from "../../store/AuthContext";
import {
  createEmptyMediaState,
  fetchPrivateMediaStateFromCloud,
  loadPrivateMediaStateLocal,
  resolveHydratedMediaState,
  savePrivateMediaStateLocal,
  savePrivateMediaStateToCloud,
  type PrivateMediaState,
} from "../../lib/mediaUserStorage";
import {
  BannerEditPencilButton,
  BannerSlotIcon,
  TopBannerBackground,
} from "../banners/GlobalBannerOverlay";
import { SocialMediaEngines } from "./SocialMediaEngines";
import { usePlanAccess } from "../../hooks/usePlanAccess";
import PlanLockedNotice from "../plans/PlanLockedNotice";

type MediaSection = "video" | "audio" | "image";
type EngineFamily = "universal" | "social";

const CONNECTION_PRESETS = [4, 8, 12, 16] as const;

const QUALITY_OPTIONS: Record<
  MediaSection,
  { key: string; label: string; shortDesc: string }[]
> = {
  video: [
    { key: "best", label: "Máxima (Auto)", shortDesc: "Máxima Auto" },
    { key: "4k", label: "4K Ultra HD", shortDesc: "2160p" },
    { key: "1080p", label: "1080p Full HD", shortDesc: "1080p" },
    { key: "720p", label: "720p HD", shortDesc: "720p" },
    { key: "480p", label: "480p SD", shortDesc: "480p" },
  ],
  audio: [
    { key: "320k", label: "320 kbps · Máxima", shortDesc: "320 kbps HQ" },
    { key: "256k", label: "256 kbps · Alta", shortDesc: "256 kbps" },
    { key: "192k", label: "192 kbps · Padrão", shortDesc: "192 kbps" },
    { key: "128k", label: "128 kbps · Leve", shortDesc: "128 kbps" },
  ],
  image: [
    { key: "8k", label: "8K Ultra HD", shortDesc: "8K Master HQ" },
    { key: "4k", label: "4K Original", shortDesc: "4K Original" },
    { key: "1080p", label: "Full HD", shortDesc: "1080p HD" },
    { key: "png", label: "PNG Lossless", shortDesc: "PNG Original" },
  ],
};



function getDetectedKindLabel(meta?: MediaMetadata): string | null {
  if (!meta) return null;
  if (meta.detectedMediaKind === "image") return "Imagem Original";
  if (meta.detectedMediaKind === "audio") return "Áudio Original";
  if (meta.detectedMediaKind === "video") return "Vídeo Original";
  const hasVid = meta.formats.some((f) => f.type === "video");
  const hasAud = meta.formats.some((f) => f.type === "audio");
  const hasImg = meta.formats.some((f) => f.type === "image");
  if (hasVid) return "Vídeo Original";
  if (hasAud) return "Áudio Original";
  if (hasImg) return "Imagem Original";
  return null;
}

function getEffectiveMediaKind(meta?: MediaMetadata): MediaSection | null {
  if (!meta) return null;
  if (meta.detectedMediaKind) return meta.detectedMediaKind;
  if (meta.formats.some((f) => f.type === "video")) return "video";
  if (meta.formats.some((f) => f.type === "audio")) return "audio";
  if (meta.formats.some((f) => f.type === "image")) return "image";
  return null;
}

function formatQualityDisplay(section: MediaSection, quality: string): string {
  const found = QUALITY_OPTIONS[section].find((q) => q.key === quality);
  return found ? found.shortDesc : quality.toUpperCase();
}

export const MediaDownloader: React.FC = React.memo(() => {
  const { user, tenantId } = useAuth();
  const userScopeId = user?.id || tenantId || null;

  const { banners, isMobileViewport, canEditBanners } = useGlobalBanners();
  const downloaderBannerVariant = resolveBannerVariantForViewport(
    banners.slots.motor_download,
    isMobileViewport
  );
  const hasCustomBanner = Boolean(downloaderBannerVariant?.url);

  const { subscription, canAccess, isExpired } = usePlanAccess();
  const downloaderAccess = canAccess("media_downloader");
  const [showLockedModal, setShowLockedModal] = useState<boolean>(false);

  // Painel recolhível: clicar em "Motor de Download" expande os motores (Universal e Redes Sociais)
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [engineFamily, setEngineFamily] = useState<EngineFamily>("universal");
  const [activeSection, setActiveSection] = useState<MediaSection>("video");

  // Estado 100% PRIVADO por conta de usuário (Links, Qualidades, Filas persistentes e Conexões MDM)
  const initialPrivateState = React.useMemo(
    () => (userScopeId ? loadPrivateMediaStateLocal(userScopeId) : createEmptyMediaState()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const [urlsBySection, setUrlsBySection] = useState<Record<MediaSection, string[]>>(
    () => initialPrivateState.urls
  );
  const [qualityBySection, setQualityBySection] = useState<Record<MediaSection, string>>(
    () => initialPrivateState.qualities
  );
  const [queuesBySection, setQueuesBySection] = useState<Record<MediaSection, BatchDownloadTask[]>>(
    () => initialPrivateState.queues
  );
  const [mdmConnections, setMdmConnections] = useState<number>(
    () => initialPrivateState.mdmConnections
  );

  const hydratedScopeRef = useRef<string | null>(null);
  const cloudReadyScopeRef = useRef<string | null>(null);
  const skipNextPersistRef = useRef<boolean>(true);
  const mutatedDuringHydrationRef = useRef<boolean>(false);
  const cloudSyncTimerRef = useRef<number | null>(null);
  const pendingCloudSyncRef = useRef<{
    userId: string;
    tenantId?: string | null;
    userEmail?: string | null;
    state: PrivateMediaState;
  } | null>(null);

  const flushPendingCloudSync = () => {
    if (cloudSyncTimerRef.current) {
      window.clearTimeout(cloudSyncTimerRef.current);
      cloudSyncTimerRef.current = null;
    }
    const pending = pendingCloudSyncRef.current;
    if (pending) {
      pendingCloudSyncRef.current = null;
      void savePrivateMediaStateToCloud(pending);
    }
  };

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [startingSection, setStartingSection] = useState<MediaSection | null>(null);
  const [justCompletedSection, setJustCompletedSection] = useState<Record<MediaSection, boolean>>({
    video: false,
    audio: false,
    image: false,
  });
  const completionTimersRef = useRef<Partial<Record<MediaSection, number>>>({});
  const activeControllers = useRef<Map<string, AbortController>>(new Map());
  const activeBlobs = useRef<Map<string, Blob>>(new Map());

  useEffect(() => {
    const timers = completionTimersRef.current;
    const handlePageHide = () => flushPendingCloudSync();
    window.addEventListener("pagehide", handlePageHide);
    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      flushPendingCloudSync();
      (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
        if (timers[sec]) window.clearTimeout(timers[sec]);
      });
    };
  }, []);

  const markSectionCompleted = (sec: MediaSection) => {
    setJustCompletedSection((prev) => ({ ...prev, [sec]: true }));
    if (completionTimersRef.current[sec]) {
      window.clearTimeout(completionTimersRef.current[sec]);
    }
    completionTimersRef.current[sec] = window.setTimeout(() => {
      setJustCompletedSection((prev) => ({ ...prev, [sec]: false }));
    }, 2600);
  };

  // Cache de miniaturas e metadados detectados automaticamente por URL
  const [linkPreviews, setLinkPreviews] = useState<
    Record<string, { loading: boolean; metadata?: MediaMetadata; error?: string }>
  >({});
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  // Ao abrir ou trocar de conta: NUNCA apaga os registros salvos da conta anterior no armazenamento;
  // apenas carrega os registros preservados da conta ativa (local + nuvem privada).
  useEffect(() => {
    let cancelled = false;

    // Salva imediatamente qualquer sincronização pendente da conta anterior antes de alternar
    if (hydratedScopeRef.current && hydratedScopeRef.current !== userScopeId) {
      flushPendingCloudSync();
      activeControllers.current.forEach((ctrl) => {
        try {
          ctrl.abort();
        } catch {}
      });
      activeControllers.current.clear();
      activeBlobs.current.clear();
      setLinkPreviews({});
      setBrokenThumbs({});
    }

    if (!userScopeId) {
      // Ao sair da conta, preserva intactos todos os registros gravados em localStorage e no Supabase
      hydratedScopeRef.current = null;
      cloudReadyScopeRef.current = null;
      skipNextPersistRef.current = true;
      mutatedDuringHydrationRef.current = false;
      return;
    }

    const localState = loadPrivateMediaStateLocal(userScopeId);
    mutatedDuringHydrationRef.current = false;
    skipNextPersistRef.current = true;
    setUrlsBySection(localState.urls);
    setQualityBySection(localState.qualities);
    setQueuesBySection(localState.queues);
    setMdmConnections(localState.mdmConnections);
    hydratedScopeRef.current = userScopeId;

    // Hidrata os registros preservados na conta do usuário no Supabase sem sobrescrever com vazio
    if (user?.id) {
      cloudReadyScopeRef.current = null;
      void fetchPrivateMediaStateFromCloud(user.id).then((cloudState) => {
        if (cancelled) return;
        const { state: resolved, shouldPushLocalToCloud } = resolveHydratedMediaState(
          localState,
          cloudState
        );

        if (!mutatedDuringHydrationRef.current && resolved !== localState) {
          skipNextPersistRef.current = true;
          setUrlsBySection(resolved.urls);
          setQualityBySection(resolved.qualities);
          setQueuesBySection(resolved.queues);
          setMdmConnections(resolved.mdmConnections);
          if (resolved.updatedAt) {
            savePrivateMediaStateLocal(userScopeId, resolved);
          }
        }
        cloudReadyScopeRef.current = userScopeId;

        if (shouldPushLocalToCloud && !mutatedDuringHydrationRef.current) {
          void savePrivateMediaStateToCloud({
            userId: user.id,
            tenantId,
            userEmail: user.email,
            state: resolved,
          });
        }
      });
    } else {
      cloudReadyScopeRef.current = userScopeId;
    }

    return () => {
      cancelled = true;
    };
  }, [userScopeId, user?.id]);

  // Persiste alterações reais do usuário (novos downloads, pausas, links e exclusões manuais)
  // mantendo os registros salvos permanentemente na conta até que o usuário apague manualmente.
  useEffect(() => {
    if (!userScopeId || hydratedScopeRef.current !== userScopeId) return;
    if (skipNextPersistRef.current) {
      skipNextPersistRef.current = false;
      return;
    }

    if (cloudReadyScopeRef.current !== userScopeId) {
      mutatedDuringHydrationRef.current = true;
    }

    const snapshot: PrivateMediaState = {
      queues: queuesBySection,
      urls: urlsBySection,
      qualities: qualityBySection,
      mdmConnections,
      updatedAt: new Date().toISOString(),
    };

    savePrivateMediaStateLocal(userScopeId, snapshot);

    if (user?.id && cloudReadyScopeRef.current === userScopeId) {
      pendingCloudSyncRef.current = {
        userId: user.id,
        tenantId,
        userEmail: user.email,
        state: snapshot,
      };
      if (cloudSyncTimerRef.current) {
        window.clearTimeout(cloudSyncTimerRef.current);
      }
      cloudSyncTimerRef.current = window.setTimeout(() => {
        flushPendingCloudSync();
      }, 600);
    }
  }, [queuesBySection, urlsBySection, qualityBySection, mdmConnections, userScopeId, user?.id, user?.email, tenantId]);

  useEffect(() => {
    if (toastMessage) {
      const timer = setTimeout(() => setToastMessage(null), 5000);
      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  const currentUrlList = urlsBySection[activeSection];
  const currentQuality = qualityBySection[activeSection];
  const currentQueue = queuesBySection[activeSection];

  // Auto-leitura dos links inseridos na seção ativa (identifica automaticamente se é vídeo ou imagem + miniatura real)
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];

    currentUrlList.forEach((url) => {
      const cleanUrl = url.trim();
      if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) return;
      if (linkPreviews[cleanUrl]) return;

      const timer = setTimeout(() => {
        setLinkPreviews((prev) => {
          if (prev[cleanUrl]) return prev;
          return { ...prev, [cleanUrl]: { loading: true } };
        });

        fetchMediaMetadata(cleanUrl)
          .then((meta) => {
            setLinkPreviews((prev) => ({
              ...prev,
              [cleanUrl]: { loading: false, metadata: meta },
            }));
          })
          .catch((err: any) => {
            setLinkPreviews((prev) => ({
              ...prev,
              [cleanUrl]: {
                loading: false,
                error: err?.message || "Não foi possível extrair prévia deste link.",
              },
            }));
          });
      }, 320);

      timers.push(timer);
    });

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [currentUrlList, linkPreviews]);

  // --- Manipulação dos links dentro da seção ativa ---
  const setSectionUrls = (sec: MediaSection, updater: (prev: string[]) => string[]) => {
    setUrlsBySection((prev) => ({
      ...prev,
      [sec]: updater(prev[sec]),
    }));
  };

  const handleUpdateLink = (index: number, value: string) => {
    setSectionUrls(activeSection, (prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
  };

  const handleAddLinkRow = () => {
    setSectionUrls(activeSection, (prev) => [...prev, ""]);
  };

  const handleRemoveLinkRow = (index: number) => {
    setSectionUrls(activeSection, (prev) => {
      if (prev.length <= 1) return [""];
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleClearSectionFields = () => {
    setSectionUrls(activeSection, () => [""]);
  };

  const handlePasteClipboardAll = async () => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          const urls = text
            .split(/[\r\n\s]+/)
            .map((u) => u.trim())
            .filter((u) => u.startsWith("http://") || u.startsWith("https://"));

          if (urls.length > 0) {
            setSectionUrls(activeSection, () => urls);
            setToastMessage(
              `${urls.length} link(s) colado(s) na seção ${activeSection.toUpperCase()}!`
            );
          } else {
            handleUpdateLink(0, text.trim());
          }
        }
      }
    } catch {}
  };

  const handlePasteSingleRow = async (index: number) => {
    try {
      if (navigator.clipboard && navigator.clipboard.readText) {
        const text = await navigator.clipboard.readText();
        if (text) {
          handleUpdateLink(index, text.trim());
        }
      }
    } catch {}
  };

  // Move um link detectado para a seção correta (ex.: foto colada na seção Vídeo -> seção Imagem)
  const handleMoveLinkToSection = (url: string, targetSection: MediaSection, rowIndex: number) => {
    setUrlsBySection((prev) => {
      const sourceFiltered = prev[activeSection].filter((_, i) => i !== rowIndex);
      const nextSource = sourceFiltered.length > 0 ? sourceFiltered : [""];
      const existingTarget = prev[targetSection].filter((u) => u.trim() !== "");
      const nextTarget = existingTarget.includes(url) ? existingTarget : [...existingTarget, url];
      return {
        ...prev,
        [activeSection]: nextSource,
        [targetSection]: nextTarget.length > 0 ? nextTarget : [""],
      };
    });
    setActiveSection(targetSection);
    setToastMessage(`Link movido para a seção ${targetSection.toUpperCase()} automaticamente.`);
  };

  const updateTask = (sec: MediaSection, id: string, updates: Partial<BatchDownloadTask>) => {
    setQueuesBySection((prev) => ({
      ...prev,
      [sec]: prev[sec].map((item) => (item.id === id ? { ...item, ...updates } : item)),
    }));
  };

  // Registra downloads concluídos no Motor de Redes Sociais na fila privada e permanente da conta
  const handleRecordSocialCompletedTask = (task: BatchDownloadTask) => {
    const targetSec: MediaSection =
      task.formatType === "audio"
        ? "audio"
        : task.formatType === "image"
        ? "image"
        : "video";
    setQueuesBySection((prev) => ({
      ...prev,
      [targetSec]: [task, ...prev[targetSec]],
    }));
  };

  const resolveTaskSectionAndQuality = (
    requestedSection: MediaSection,
    url: string,
    previewMeta?: MediaMetadata
  ): { targetSection: MediaSection; targetQuality: string } => {
    const effective = getEffectiveMediaKind(previewMeta);
    // Se post é somente imagem e o usuário clicou baixar em vídeo/áudio, registra na seção IMAGEM automaticamente
    if (effective === "image" && requestedSection !== "image") {
      return {
        targetSection: "image",
        targetQuality: qualityBySection.image,
      };
    }
    // Se link é somente áudio (SoundCloud, MP3 direto etc.) na aba Vídeo, roteia para ÁUDIO automaticamente
    if (effective === "audio" && requestedSection === "video") {
      return {
        targetSection: "audio",
        targetQuality: qualityBySection.audio,
      };
    }
    return {
      targetSection: requestedSection,
      targetQuality: qualityBySection[requestedSection],
    };
  };

  const getCarouselImageSlides = (meta?: MediaMetadata): MediaCarouselItem[] => {
    if (!meta?.carouselItems || meta.carouselItems.length <= 1) return [];
    return meta.carouselItems.filter((item) => {
      const candidate = item.imageUrl || (item.type === "image" ? item.directUrl : item.thumbnail);
      return Boolean(candidate && /^https?:\/\//i.test(candidate));
    });
  };

  const createTaskObject = (
    sec: MediaSection,
    quality: string,
    url: string,
    indexSuffix: string,
    previewMeta?: MediaMetadata,
    slideOverride?: {
      slide: MediaCarouselItem;
      total: number;
    }
  ): BatchDownloadTask => {
    const ext: BatchDownloadTask["extension"] =
      sec === "image"
        ? quality === "png"
          ? "png"
          : "jpg"
        : sec === "audio"
        ? "mp3"
        : "mp4";

    const detectedPlat = previewMeta?.platform || detectPlatform(url);
    const platBadge = getPlatformBadge(detectedPlat);

    if (slideOverride) {
      const { slide, total } = slideOverride;
      const baseTitle = (previewMeta?.title || "Carrossel").slice(0, 48).trim();
      const slideDirectUrl =
        sec === "image"
          ? slide.imageUrl || (slide.type === "image" ? slide.directUrl : slide.thumbnail)
          : slide.directUrl;
      return {
        id: `${Date.now()}_${indexSuffix}_s${slide.index}_${Math.random().toString(36).substring(2, 6)}`,
        url,
        directUrl: slideDirectUrl,
        carouselIndex: slide.index,
        carouselTotal: total,
        title: `${baseTitle} - Foto ${String(slide.index).padStart(2, "0")}`,
        author: previewMeta?.author || platBadge.label,
        thumbnail: slide.thumbnail || slide.imageUrl || slideDirectUrl,
        platform: detectedPlat,
        platformLabel: previewMeta?.platformLabel || platBadge.label,
        formatId: `${sec}_${quality}`,
        formatType: sec,
        quality,
        resolution:
          slide.width && slide.height
            ? `${slide.width}x${slide.height}`
            : formatQualityDisplay(sec, quality),
        extension: ext,
        filesizeApprox: "-- MB",
        percentage: 0,
        status: "queued",
        statusText: `Na fila · Imagem ${slide.index} de ${total}...`,
        transferRate: "0.0 MB/s",
        downloadedSize: "0.0 MB",
        totalSize: "-- MB",
      };
    }

    return {
      id: `${Date.now()}_${indexSuffix}_${Math.random().toString(36).substring(2, 6)}`,
      url,
      title: previewMeta?.title || "Identificando mídia original...",
      author: previewMeta?.author || "Carregando...",
      thumbnail: previewMeta?.thumbnail || "",
      platform: detectedPlat,
      platformLabel: previewMeta?.platformLabel || platBadge.label,
      formatId: `${sec}_${quality}`,
      formatType: sec,
      quality,
      resolution: formatQualityDisplay(sec, quality),
      extension: ext,
      filesizeApprox: "-- MB",
      percentage: 0,
      status: "queued",
      statusText: "Iniciando download do link...",
      transferRate: "0.0 MB/s",
      downloadedSize: "0.0 MB",
      totalSize: "-- MB",
    };
  };

  // Executa fila de tarefas com concorrência controlada (mantém velocidade sem sobrecarregar)
  const runTasksWithConcurrency = (sec: MediaSection, tasks: BatchDownloadTask[], concurrency = 3) => {
    if (tasks.length <= concurrency) {
      tasks.forEach((t) => {
        void executeTaskDownload(sec, t);
      });
      return;
    }
    let cursor = 0;
    const spawnNext = async () => {
      while (cursor < tasks.length) {
        const nextTask = tasks[cursor++];
        if (!nextTask) break;
        await executeTaskDownload(sec, nextTask);
      }
    };
    const workers = Math.min(concurrency, tasks.length);
    for (let w = 0; w < workers; w++) {
      void spawnNext();
    }
  };

  // --- Baixar Uma Imagem Específica de um Carrossel ---
  const handleDownloadCarouselSlide = (
    pageUrl: string,
    meta: MediaMetadata,
    slide: MediaCarouselItem,
    totalSlides: number
  ) => {
    const imgQuality = qualityBySection.image || "8k";
    const slideTask = createTaskObject("image", imgQuality, pageUrl, `slide${slide.index}`, meta, {
      slide,
      total: totalSlides,
    });

    setQueuesBySection((prev) => ({
      ...prev,
      image: [slideTask, ...prev.image],
    }));

    if (activeSection !== "image") {
      setActiveSection("image");
    }
    setToastMessage(`Baixando imagem ${slide.index} de ${totalSlides} separadamente!`);
    void executeTaskDownload("image", slideTask);
  };

  // --- Baixar Todas as Imagens de um Carrossel Separadamente ---
  const handleDownloadAllCarouselImages = (pageUrl: string, meta: MediaMetadata) => {
    const slides = getCarouselImageSlides(meta);
    if (slides.length <= 1) {
      void handleDownloadSingleItem(pageUrl, meta);
      return;
    }

    const imgQuality = qualityBySection.image || "8k";
    const slideTasks = slides.map((slide) =>
      createTaskObject("image", imgQuality, pageUrl, `car${slide.index}`, meta, {
        slide,
        total: slides.length,
      })
    );

    setQueuesBySection((prev) => ({
      ...prev,
      image: [...slideTasks, ...prev.image],
    }));

    if (activeSection !== "image") {
      setActiveSection("image");
    }
    setToastMessage(
      `${slideTasks.length} imagens do carrossel iniciadas para download separado!`
    );
    runTasksWithConcurrency("image", slideTasks, 3);
  };

  // --- Baixar Item Único (ou Carrossel Completo) Diretamente da Prévia ---
  const handleDownloadSingleItem = async (url: string, metaOverride?: MediaMetadata) => {
    let previewMeta = metaOverride || linkPreviews[url]?.metadata;
    const plat = detectPlatform(url);

    // Se usuário clicou antes da prévia terminar em link potencial de carrossel (Instagram/TikTok/X), resolve antes para separar todas as imagens
    if (
      !previewMeta &&
      (activeSection === "image" || plat === "instagram") &&
      (plat === "instagram" || plat === "tiktok" || plat === "twitter")
    ) {
      try {
        setToastMessage("Analisando link para identificar todas as imagens...");
        const resolved = await fetchMediaMetadata(url);
        previewMeta = resolved;
        setLinkPreviews((prev) => ({
          ...prev,
          [url]: { loading: false, metadata: resolved },
        }));
      } catch {}
    }

    const { targetSection, targetQuality } = resolveTaskSectionAndQuality(
      activeSection,
      url,
      previewMeta
    );

    const carouselSlides = targetSection === "image" ? getCarouselImageSlides(previewMeta) : [];
    if (previewMeta && carouselSlides.length > 1) {
      handleDownloadAllCarouselImages(url, previewMeta);
      return;
    }

    const singleTask = createTaskObject(targetSection, targetQuality, url, "single", previewMeta);

    setQueuesBySection((prev) => ({
      ...prev,
      [targetSection]: [singleTask, ...prev[targetSection]],
    }));

    if (targetSection !== activeSection) {
      setActiveSection(targetSection);
      setToastMessage(
        `Mídia identificada como ${targetSection.toUpperCase()} e iniciada na seção correspondente.`
      );
    } else {
      setToastMessage(
        `Download de "${singleTask.title.slice(0, 34)}" registrado em ${targetSection.toUpperCase()}!`
      );
    }

    void executeTaskDownload(targetSection, singleTask);
  };

  // --- Iniciar Processamento em Massa da Seção Atual ---
  const handleStartBatchDownloads = async () => {
    const validLinks = currentUrlList.map((u) => u.trim()).filter((u) => u.startsWith("http"));
    if (validLinks.length === 0) {
      const hasActiveInSection =
        startingSection === activeSection ||
        queuesBySection[activeSection].some(
          (t) => t.status === "downloading" || t.status === "extracting"
        );
      if (hasActiveInSection) return;
      setToastMessage("Insira pelo menos um link válido para iniciar o download.");
      return;
    }

    const secStarted = activeSection;
    setStartingSection(secStarted);
    setJustCompletedSection((prev) => ({ ...prev, [secStarted]: false }));

    try {
      const bucketTasks: Record<MediaSection, BatchDownloadTask[]> = {
        video: [],
        audio: [],
        image: [],
      };

      // Resolve rapidamente metadados pendentes de links potenciais de carrossel na aba Imagem
      const resolvedMetaByUrl: Record<string, MediaMetadata | undefined> = {};
      await Promise.all(
        validLinks.map(async (url) => {
          const existing = linkPreviews[url]?.metadata;
          if (existing) {
            resolvedMetaByUrl[url] = existing;
            return;
          }
          const plat = detectPlatform(url);
          if (
            (secStarted === "image" || plat === "instagram") &&
            (plat === "instagram" || plat === "tiktok" || plat === "twitter")
          ) {
            try {
              const resolved = await fetchMediaMetadata(url);
              resolvedMetaByUrl[url] = resolved;
              setLinkPreviews((prev) => ({
                ...prev,
                [url]: { loading: false, metadata: resolved },
              }));
            } catch {}
          }
        })
      );

      validLinks.forEach((url, i) => {
        const previewMeta = resolvedMetaByUrl[url] || linkPreviews[url]?.metadata;
        const { targetSection, targetQuality } = resolveTaskSectionAndQuality(
          secStarted,
          url,
          previewMeta
        );
        const carouselSlides = targetSection === "image" ? getCarouselImageSlides(previewMeta) : [];

        if (previewMeta && carouselSlides.length > 1) {
          carouselSlides.forEach((slide) => {
            const slideTask = createTaskObject(
              "image",
              qualityBySection.image || targetQuality,
              url,
              `${i}_c${slide.index}`,
              previewMeta,
              { slide, total: carouselSlides.length }
            );
            bucketTasks.image.push(slideTask);
          });
        } else {
          const task = createTaskObject(targetSection, targetQuality, url, String(i), previewMeta);
          bucketTasks[targetSection].push(task);
        }
      });

      setQueuesBySection((prev) => ({
        video: [...bucketTasks.video, ...prev.video],
        audio: [...bucketTasks.audio, ...prev.audio],
        image: [...bucketTasks.image, ...prev.image],
      }));

      // Limpa apenas os campos da seção atual
      setSectionUrls(secStarted, () => [""]);

      const totalAdded =
        bucketTasks.video.length + bucketTasks.audio.length + bucketTasks.image.length;
      setToastMessage(
        bucketTasks.image.length > validLinks.length
          ? `${bucketTasks.image.length} imagens separadas do carrossel iniciadas!`
          : `${totalAdded} download(s) iniciado(s) e registrado(s) por seção!`
      );

      (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
        if (bucketTasks[sec].length > 0) {
          runTasksWithConcurrency(sec, bucketTasks[sec], 3);
        }
      });
    } finally {
      setStartingSection((prev) => (prev === secStarted ? null : prev));
    }
  };

  // --- Motor de Download Individual com Suporte a Pausa & Retomada (Início Imediato!) ---
  const executeTaskDownload = async (sec: MediaSection, task: BatchDownloadTask) => {
    const controller = new AbortController();
    activeControllers.current.set(task.id, controller);

    updateTask(sec, task.id, {
      status: "extracting",
      error: undefined,
      statusText: "Iniciando extração paralela na máxima resolução...",
    });

    try {
      const detectedPlat = detectPlatform(task.url);
      const isExplicitSlideTask = Boolean(task.directUrl);
      let meta: MediaMetadata | undefined = isExplicitSlideTask
        ? {
            url: task.url,
            platform: (task.platform as MediaMetadata["platform"]) || detectedPlat,
            platformLabel: task.platformLabel || getPlatformBadge(detectedPlat).label,
            detectedMediaKind: task.formatType,
            title: task.title,
            author: task.author || getPlatformBadge(detectedPlat).label,
            thumbnail: task.thumbnail || task.directUrl || "",
            formats: [
              {
                id: `${task.formatType}_${task.quality}`,
                type: task.formatType,
                quality: task.quality,
                resolution: task.resolution,
                extension: task.extension,
                label: `${task.extension.toUpperCase()} · ${task.resolution}`,
                badge: task.resolution,
                filesizeApprox: task.filesizeApprox,
                directUrl: task.directUrl,
              },
            ],
          }
        : linkPreviews[task.url]?.metadata;

      if (!meta) {
        meta = {
          url: task.url,
          platform: detectedPlat,
          platformLabel: getPlatformBadge(detectedPlat).label,
          title:
            task.title !== "Identificando mídia original..."
              ? task.title
              : `Mídia (${getPlatformBadge(detectedPlat).label})`,
          author:
            task.author !== "Carregando..."
              ? task.author
              : getPlatformBadge(detectedPlat).label,
          thumbnail: task.thumbnail || "",
          formats: [],
        };

        // Busca título e miniatura reais em paralelo sem travar o início do download
        void fetchMediaMetadata(task.url)
          .then((resolved) => {
            if (!controller.signal.aborted && resolved) {
              setLinkPreviews((prev) => ({
                ...prev,
                [task.url]: { loading: false, metadata: resolved },
              }));
              updateTask(sec, task.id, {
                title: resolved.title || task.title,
                author: resolved.author || task.author,
                thumbnail: resolved.thumbnail || task.thumbnail,
                platform: resolved.platform || detectedPlat,
                platformLabel:
                  resolved.platformLabel || getPlatformBadge(resolved.platform || detectedPlat).label,
              });
            }
          })
          .catch(() => {});
      }

      if (controller.signal.aborted) return;

      // Auto-ajuste se a detecção revelou post somente de imagem ou áudio
      let effectiveType = task.formatType;
      let effectiveQuality = task.quality;
      let effectiveExtension = task.extension;
      let effectiveResolution = task.resolution;

      const detectedKind = getEffectiveMediaKind(meta);
      if (!isExplicitSlideTask && detectedKind === "image" && task.formatType !== "image") {
        effectiveType = "image";
        effectiveQuality = qualityBySection.image || "8k";
        effectiveExtension = effectiveQuality === "png" ? "png" : "jpg";
        effectiveResolution = formatQualityDisplay("image", effectiveQuality);
      } else if (!isExplicitSlideTask && detectedKind === "audio" && task.formatType === "video") {
        effectiveType = "audio";
        effectiveQuality = qualityBySection.audio || "320k";
        effectiveExtension = "mp3";
        effectiveResolution = formatQualityDisplay("audio", effectiveQuality);
      }

      const matchingFormat = isExplicitSlideTask
        ? {
            id: `${effectiveType}_${effectiveQuality}`,
            type: effectiveType,
            quality: effectiveQuality,
            resolution: effectiveResolution,
            extension: effectiveExtension,
            label: `${effectiveExtension.toUpperCase()} · ${effectiveResolution}`,
            badge: effectiveResolution,
            filesizeApprox: task.filesizeApprox,
            directUrl: task.directUrl!,
          }
        : meta.formats.find(
            (f) =>
              f.type === effectiveType &&
              (f.quality.toLowerCase() === effectiveQuality.toLowerCase() ||
                f.quality.toLowerCase().includes(effectiveQuality.toLowerCase()) ||
                f.id.includes(effectiveQuality.toLowerCase()))
          ) ||
          meta.formats.find((f) => f.type === effectiveType) || {
            id: `${effectiveType}_${effectiveQuality}`,
            type: effectiveType,
            quality: effectiveQuality,
            resolution: effectiveResolution,
            extension: effectiveExtension,
            label: `${effectiveExtension.toUpperCase()} · ${effectiveResolution}`,
            badge: effectiveResolution,
            filesizeApprox: task.filesizeApprox,
            directUrl: task.url,
          };

      const finalTitle = isExplicitSlideTask ? task.title : meta.title || task.title || "Mídia Original";
      const finalThumb = isExplicitSlideTask ? task.thumbnail : meta.thumbnail || task.thumbnail || "";
      const platformBadge = getPlatformBadge(meta.platform);

      updateTask(sec, task.id, {
        title: finalTitle,
        author: meta.author,
        thumbnail: finalThumb,
        platform: meta.platform,
        platformLabel: meta.platformLabel || platformBadge.label,
        formatType: effectiveType,
        quality: effectiveQuality,
        extension: effectiveExtension,
        resolution: effectiveResolution,
        status: "downloading",
        statusText: "Conectando ao motor de download no servidor...",
      });

      const result = await downloadMediaItem(
        meta,
        matchingFormat as MediaFormatOption,
        (report) => {
          if (controller.signal.aborted) return;
          updateTask(sec, task.id, {
            percentage: report.percentage,
            transferRate: report.transferRate,
            downloadedSize: report.downloadedSize,
            totalSize: report.totalSize,
            statusText: report.statusText,
            connections: report.threadsCount || mdmConnections,
            activeConnections: report.activeConnections ?? 0,
            eta: report.timeRemaining || undefined,
            engineMode: report.engineMode,
            segments: report.segments,
          });
        },
        controller.signal,
        {
          existingJobId: task.serverJobId,
          connections: mdmConnections,
          onJobCreated: (serverJobId) => {
            updateTask(sec, task.id, { serverJobId });
          },
        }
      );

      if (result.success && result.blob) {
        activeBlobs.current.set(task.id, result.blob);
        saveBlobToDevice(result.blob, result.filename);

        updateTask(sec, task.id, {
          serverJobId: result.jobId || task.serverJobId,
          status: "completed",
          percentage: 100,
          statusText: "Download concluído 100%! Salvo na sua pasta Downloads.",
          transferRate: "0.0 MB/s",
          activeConnections: 0,
          eta: undefined,
          completedAt: new Date().toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        });
        markSectionCompleted(sec);
      } else if (controller.signal.aborted || result.error?.includes("pausado")) {
        updateTask(sec, task.id, {
          serverJobId: result.jobId || task.serverJobId,
          status: "paused",
          statusText: "Download pausado · segmentos salvos para retomada.",
          transferRate: "0.0 MB/s",
          activeConnections: 0,
          eta: undefined,
        });
      } else {
        updateTask(sec, task.id, {
          serverJobId: result.jobId || task.serverJobId,
          status: "error",
          statusText: result.error || "Não foi possível extrair/baixar este link.",
          error: result.error || "Falha no download",
          transferRate: "0.0 MB/s",
        });
      }
    } catch (err: any) {
      if (controller.signal.aborted || err?.message?.includes("pausado")) {
        updateTask(sec, task.id, {
          status: "paused",
          statusText: "Download pausado pelo usuário.",
          transferRate: "0.0 MB/s",
        });
      } else {
        updateTask(sec, task.id, {
          status: "error",
          statusText: err?.message || "Erro durante o stream da mídia.",
          error: err?.message,
          transferRate: "0.0 MB/s",
        });
      }
    } finally {
      activeControllers.current.delete(task.id);
    }
  };

  // --- Controles da Fila da Seção Atual ---
  const handlePauseTask = (sec: MediaSection, id: string) => {
    const controller = activeControllers.current.get(id);
    if (controller) {
      controller.abort();
      activeControllers.current.delete(id);
    }
    const task = queuesBySection[sec].find((t) => t.id === id);
    if (task?.serverJobId) {
      void pauseServerJob(task.serverJobId);
    }
    updateTask(sec, id, {
      status: "paused",
      statusText: "Download pausado pelo usuário.",
      transferRate: "0.0 MB/s",
    });
  };

  const handleSaveAgain = (sec: MediaSection, task: BatchDownloadTask) => {
    const blob = activeBlobs.current.get(task.id);
    const safeName = `${task.title
      .slice(0, 45)
      .replace(/[^a-zA-Z0-9_\-\u00C0-\u017F ]/g, "")
      .trim()}.${task.extension}`;

    if (blob) {
      saveBlobToDevice(blob, safeName);
      setToastMessage(`Arquivo "${safeName}" salvo com sucesso na sua pasta Downloads!`);
    } else {
      // Inicia novo job limpo no servidor (evita reutilizar jobId expirado após reload)
      executeTaskDownload(sec, { ...task, serverJobId: undefined, percentage: 0 });
    }
  };

  const handleRemoveTask = (sec: MediaSection, id: string) => {
    const controller = activeControllers.current.get(id);
    if (controller) {
      controller.abort();
      activeControllers.current.delete(id);
    }
    activeBlobs.current.delete(id);
    setQueuesBySection((prev) => ({
      ...prev,
      [sec]: prev[sec].filter((item) => item.id !== id),
    }));
  };

  const handleClearCompleted = (sec: MediaSection) => {
    setQueuesBySection((prev) => ({
      ...prev,
      [sec]: prev[sec].filter((item) => item.status !== "completed"),
    }));
  };

  const handlePauseAll = (sec: MediaSection) => {
    queuesBySection[sec].forEach((item) => {
      if (item.status === "downloading" || item.status === "extracting") {
        handlePauseTask(sec, item.id);
      }
    });
  };

  const handleResumeAll = (sec: MediaSection) => {
    queuesBySection[sec].forEach((item) => {
      if (item.status === "paused" || item.status === "queued") {
        executeTaskDownload(sec, item);
      }
    });
  };

  // Totais por seção e da seção ativa
  const validLinks = currentUrlList.map((u) => u.trim()).filter((u) => u.startsWith("http"));
  const totalExpandedImageCount =
    activeSection === "image"
      ? validLinks.reduce((acc, u) => {
          const slides = getCarouselImageSlides(linkPreviews[u]?.metadata);
          return acc + (slides.length > 1 ? slides.length : 1);
        }, 0)
      : validLinks.length;
  const totalCount = currentQueue.length;
  const completedCount = currentQueue.filter((t) => t.status === "completed").length;
  const activeSectionTasks = currentQueue.filter(
    (t) => t.status === "downloading" || t.status === "extracting"
  );
  const downloadingCount = activeSectionTasks.length;
  const pausedCount = currentQueue.filter((t) => t.status === "paused").length;
  const isSectionBusy = startingSection === activeSection || activeSectionTasks.length > 0;
  const activeSectionProgress =
    activeSectionTasks.length > 0
      ? Math.round(
          activeSectionTasks.reduce((sum, t) => sum + (t.percentage || 0), 0) /
            activeSectionTasks.length
        )
      : 0;
  const isSectionJustCompleted = !isSectionBusy && Boolean(justCompletedSection[activeSection]);

  const allActiveDownloads =
    queuesBySection.video.filter((t) => t.status === "downloading" || t.status === "extracting").length +
    queuesBySection.audio.filter((t) => t.status === "downloading" || t.status === "extracting").length +
    queuesBySection.image.filter((t) => t.status === "downloading" || t.status === "extracting").length;

  const renderSectionIcon = (sec: MediaSection, size = 15, isSelected = false) => {
    const cls = isSelected ? "text-white shrink-0" : "gm-dl-seg-ico gm-btn-icon-ink shrink-0";
    if (sec === "video") return <Video size={size} strokeWidth={2.2} className={cls} />;
    if (sec === "audio") return <Music size={size} strokeWidth={2.2} className={cls} />;
    return <ImageIcon size={size} strokeWidth={2.2} className={cls} />;
  };

  const sectionMeta: Record<
    MediaSection,
    {
      label: string;
      placeholder: string;
      ctaLabel: string;
      busyLabel: string;
      doneLabel: string;
    }
  > = {
    video: {
      label: "Vídeo",
      placeholder: "Cole o link do vídeo (YouTube, Instagram, TikTok...)",
      ctaLabel: "Baixar vídeo",
      busyLabel: "Baixando vídeo",
      doneLabel: "Vídeo concluído!",
    },
    audio: {
      label: "Áudio",
      placeholder: "Cole o link para extrair áudio MP3...",
      ctaLabel: "Extrair áudio",
      busyLabel: "Extraindo áudio",
      doneLabel: "Áudio concluído!",
    },
    image: {
      label: "Imagem",
      placeholder: "Cole o link da foto (Instagram, Pinterest, X...)",
      ctaLabel: "Baixar imagem",
      busyLabel: "Baixando imagem",
      doneLabel: "Imagem concluída!",
    },
  };

  const totalQueueCount =
    queuesBySection.video.length +
    queuesBySection.audio.length +
    queuesBySection.image.length;

  return (
    <section
      className={`gm-dl-surface gm-dl-featured relative overflow-hidden w-full rounded-[22px] sm:rounded-[26px] transition-all duration-200 ${
        hasCustomBanner ? "has-custom-banner" : ""
      }`}
    >
      {/* 1. CABEÇALHO PREMIUM COM SUPORTE A BANNER PERSONALIZADO (DESKTOP & MOBILE) */}
      <div
        className={`gm-dl-hero-wrap relative overflow-hidden ${
          hasCustomBanner ? "has-custom-banner" : ""
        } ${isExpanded ? "gm-dl-hero-wrap--expanded" : ""}`}
      >
        {/* Camada de Banner Personalizado (pintura 0ms sem flash ao alternar telas) */}
        <TopBannerBackground
          slotId="motor_download"
          group="downloader"
          showEditButton={false}
          scrimBackground="linear-gradient(96deg, rgba(8,10,16,0.82) 0%, rgba(8,10,16,0.52) 54%, rgba(8,10,16,0.34) 100%)"
        />

        {/* Botão Principal de Expandir / Recolher */}
        <button
          type="button"
          onClick={() => {
            if (!downloaderAccess.allowed) {
              setShowLockedModal(true);
              return;
            }
            setIsExpanded((v) => !v);
          }}
          aria-expanded={downloaderAccess.allowed ? isExpanded : false}
          data-align="between"
          className={`gm-dl-hero-trigger relative z-10 w-full min-h-[96px] sm:min-h-[112px] text-left px-4 sm:px-6 py-4 sm:py-6 flex items-center justify-between gap-3 active:scale-[0.995] transition-all duration-200 cursor-pointer overflow-hidden ${
            hasCustomBanner ? "has-custom-banner" : ""
          }`}
        >
          {/* Iluminação arquitetural sutil quando usa o visual padrão (sem banner) */}
          {!hasCustomBanner && (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -top-14 -right-12 w-56 h-56 rounded-full bg-white/20 blur-3xl"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -bottom-16 left-1/3 w-64 h-36 rounded-full bg-black/20 blur-2xl"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/45 to-transparent"
              />
            </>
          )}

          <div className="relative z-10 flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
            <div className="gm-dl-hero-icon w-[48px] h-[48px] sm:w-[60px] sm:h-[60px] rounded-[15px] sm:rounded-[18px] flex items-center justify-center shrink-0 overflow-hidden">
              <BannerSlotIcon
                slotId="motor_download"
                alt="Motor de Download"
                fallback={
                  <HardDriveDownload size={22} strokeWidth={2.1} className="sm:w-[27px] sm:h-[27px]" />
                }
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <span className="gm-dl-hero-title text-[16.5px] sm:text-[19px] font-extrabold tracking-[-0.025em] leading-tight whitespace-nowrap truncate">
                  Motor de Download
                </span>
                {/* Pill ao lado do título apenas em sm+ para nunca cortar o título no celular */}
                {!downloaderAccess.allowed ? (
                  <span className="gm-dl-hero-pill hidden sm:inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0">
                    <Lock size={10.5} className="shrink-0" />
                    <span>Criador+</span>
                  </span>
                ) : allActiveDownloads > 0 ? (
                  <span className="gm-dl-hero-pill hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                    <Loader2 size={10.5} className="text-white animate-spin shrink-0" />
                    <span>
                      {allActiveDownloads} ativo{allActiveDownloads > 1 ? "s" : ""}
                    </span>
                  </span>
                ) : totalQueueCount > 0 ? (
                  <span className="gm-dl-hero-pill hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                    {totalQueueCount} na fila
                  </span>
                ) : (
                  <span className="gm-dl-hero-pill hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-extrabold whitespace-nowrap shrink-0">
                    4K · MP3
                  </span>
                )}
              </div>

              <div className="gm-dl-hero-sub text-[12px] sm:text-[13px] font-semibold mt-1 flex items-center gap-1.5 sm:gap-2 flex-wrap pr-1">
                <span className="inline-flex items-center gap-x-1.5 gap-y-0.5 flex-wrap leading-snug">
                  <span>Vídeo</span>
                  <span aria-hidden="true" className="opacity-55">·</span>
                  <span>Áudio</span>
                  <span aria-hidden="true" className="opacity-55">·</span>
                  <span>Imagem</span>
                  <span aria-hidden="true" className="opacity-55">·</span>
                  <span>Redes Sociais</span>
                </span>

                {/* Status compacto inline no mobile (sem esmagar o título) */}
                {!downloaderAccess.allowed ? (
                  <span className="gm-dl-hero-pill sm:hidden inline-flex items-center gap-1 px-2 py-[1px] rounded-full text-[10px] font-extrabold whitespace-nowrap shrink-0">
                    <Lock size={9.5} className="shrink-0" />
                    <span>Criador+</span>
                  </span>
                ) : allActiveDownloads > 0 ? (
                  <span className="gm-dl-hero-pill sm:hidden inline-flex items-center gap-1 px-2 py-[1px] rounded-full text-[10px] font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                    <Loader2 size={9.5} className="text-white animate-spin shrink-0" />
                    <span>{allActiveDownloads} ativo{allActiveDownloads > 1 ? "s" : ""}</span>
                  </span>
                ) : totalQueueCount > 0 ? (
                  <span className="gm-dl-hero-pill sm:hidden inline-flex items-center px-2 py-[1px] rounded-full text-[10px] font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                    {totalQueueCount} na fila
                  </span>
                ) : null}

                <span
                  aria-hidden="true"
                  className="hidden sm:inline-block opacity-45"
                >
                  ·
                </span>
                <span className="hidden sm:inline text-white/80 font-medium truncate">
                  {downloaderAccess.allowed
                    ? "Alta velocidade · Carrossel & HD"
                    : "Incluso nos planos Criador e Profissional"}
                </span>
              </div>
            </div>
          </div>

          <div className="relative z-10 flex items-center gap-2 shrink-0">
            <span className="gm-dl-hero-chevron inline-flex items-center justify-center gap-1.5 shrink-0 transition-all duration-200">
              {!downloaderAccess.allowed ? (
                <>
                  <Lock size={14} strokeWidth={2.4} className="text-white shrink-0" />
                  <span className="gm-dl-hero-chevron-label hidden sm:inline text-[12.5px] font-bold tracking-[-0.01em] whitespace-nowrap">
                    Bloqueado
                  </span>
                </>
              ) : (
                <>
                  <span className="gm-dl-hero-chevron-label hidden sm:inline text-[12.5px] font-bold tracking-[-0.01em] whitespace-nowrap">
                    {isExpanded ? "Recolher" : "Abrir"}
                  </span>
                  <ChevronDown
                    size={17}
                    strokeWidth={2.5}
                    className={`text-white transition-transform duration-200 ${
                      isExpanded ? "rotate-180" : "rotate-0"
                    }`}
                  />
                </>
              )}
            </span>
          </div>
        </button>

        {/* Botão sutil de edição do banner (visível apenas para ADM, fora do botão principal) */}
        <BannerEditPencilButton
          slotId="motor_download"
          group="downloader"
          className="!bottom-2 !right-2.5"
        />
      </div>

      {/* 2. CORPO PREMIUM EXPANDIDO */}
      {isExpanded && downloaderAccess.allowed && (
        <div className="gm-dl-body px-3.5 sm:px-6 pb-5 sm:pb-6 pt-4 sm:pt-5 space-y-4 animate-fadeIn">
          {/* Seletor Principal de Motores Separados: Motor Universal vs Motor de Redes Sociais */}
          <div className="gm-dl-family-track grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-1.5 rounded-[18px]">
            <button
              type="button"
              onClick={() => setEngineFamily("universal")}
              aria-pressed={engineFamily === "universal"}
              className={`gm-dl-family-btn flex items-center gap-3 px-3.5 py-2.5 rounded-[14px] text-left transition-all duration-200 cursor-pointer ${
                engineFamily === "universal" ? "gm-dl-family-btn--active" : ""
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  engineFamily === "universal"
                    ? "bg-[var(--gm-primary,#FE540B)] text-white"
                    : "gm-dl-family-ico"
                }`}
              >
                <Globe
                  size={17}
                  strokeWidth={2.2}
                  className={engineFamily === "universal" ? "!text-white" : ""}
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="gm-dl-family-title text-[13.5px] font-extrabold tracking-[-0.015em] leading-tight truncate">
                  Motor Universal
                </div>
                <div className="gm-dl-family-sub text-[11.5px] font-medium truncate mt-0.5">
                  Vídeo · Áudio · Imagem · Fila em lote
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setEngineFamily("social")}
              aria-pressed={engineFamily === "social"}
              className={`gm-dl-family-btn flex items-center gap-3 px-3.5 py-2.5 rounded-[14px] text-left transition-all duration-200 cursor-pointer ${
                engineFamily === "social" ? "gm-dl-family-btn--active" : ""
              }`}
            >
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  engineFamily === "social"
                    ? "bg-gradient-to-br from-rose-500 to-orange-500 text-white"
                    : "gm-dl-family-ico"
                }`}
              >
                <Share2
                  size={17}
                  strokeWidth={2.2}
                  className={engineFamily === "social" ? "!text-white" : ""}
                />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="gm-dl-family-title text-[13.5px] font-extrabold tracking-[-0.015em] leading-tight truncate">
                    Motor Redes Sociais
                  </span>
                  <span className="gm-dl-family-badge text-[9.5px] font-extrabold uppercase tracking-[0.06em] px-1.5 py-0.5 rounded shrink-0">
                    HD Pro
                  </span>
                </div>
                <div className="gm-dl-family-sub text-[11.5px] font-medium truncate mt-0.5">
                  YouTube · Instagram · Facebook · TikTok
                </div>
              </div>
            </button>
          </div>

          {engineFamily === "social" ? (
            <SocialMediaEngines
              connections={mdmConnections}
              onRecordCompletedTask={handleRecordSocialCompletedTask}
              savedTasks={[
                ...queuesBySection.video,
                ...queuesBySection.audio,
                ...queuesBySection.image,
              ].filter((t) => t.status === "completed")}
              onRemoveSavedTask={(task) => {
                const sec: MediaSection =
                  task.formatType === "audio"
                    ? "audio"
                    : task.formatType === "image"
                    ? "image"
                    : "video";
                handleRemoveTask(sec, task.id);
              }}
            />
          ) : (
            <>
          {/* Cápsula Segmentada Vídeo · Áudio · Imagem (zero sobreposição, 100% proporcional) */}
          <div className="gm-dl-seg grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px]">
            {(["video", "audio", "image"] as MediaSection[]).map((sec) => {
              const isSelected = activeSection === sec;
              const count = queuesBySection[sec].length;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setActiveSection(sec)}
                  aria-pressed={isSelected}
                  className={`gm-dl-seg-btn ${
                    isSelected ? "gm-dl-seg-active" : "gm-dl-seg-idle"
                  }`}
                >
                  {renderSectionIcon(sec, 15, isSelected)}
                  <span className="truncate">{sectionMeta[sec].label}</span>
                  {count > 0 && (
                    <span className={`gm-dl-seg-badge ${isSelected ? "is-active" : ""}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Feedback breve */}
          {toastMessage && (
            <div className="gm-dl-toast px-3.5 py-2.5 rounded-[13px] text-[12.5px] font-medium flex items-center gap-2 animate-fadeIn">
              <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
              <span className="truncate">{toastMessage}</span>
            </div>
          )}

          {/* Campos de Link — Shell Flex Unificado (nunca sobrepõe texto e botões!) */}
          <div className="space-y-3">
            {currentUrlList.map((url, idx) => {
              const cleanUrl = url.trim();
              const hasHttp = cleanUrl.startsWith("http://") || cleanUrl.startsWith("https://");
              const preview = hasHttp ? linkPreviews[cleanUrl] : null;
              const detectedKind = getDetectedKindLabel(preview?.metadata);
              const effectiveKind = getEffectiveMediaKind(preview?.metadata);
              const isImageOnlyInNonImageSection =
                effectiveKind === "image" && activeSection !== "image";
              const isVideoInImageSection =
                effectiveKind === "video" && activeSection === "image";

              return (
                <div key={`${activeSection}_${idx}`} className="space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="gm-dl-input-shell flex-1 min-w-0">
                      <input
                        type="url"
                        inputMode="url"
                        value={url}
                        onChange={(e) => handleUpdateLink(idx, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleStartBatchDownloads();
                        }}
                        placeholder={sectionMeta[activeSection].placeholder}
                        className="gm-dl-input-bare"
                      />

                      {url ? (
                        <button
                          type="button"
                          onClick={() => handleUpdateLink(idx, "")}
                          aria-label="Limpar link"
                          className="gm-dl-clear-btn"
                        >
                          ✕
                        </button>
                      ) : null}
                    </div>

                    {currentUrlList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLinkRow(idx)}
                        aria-label="Remover campo"
                        className="gm-dl-remove-row-btn"
                      >
                        <Trash2 size={15} className="gm-dl-trash-ico gm-btn-icon-ink" />
                      </button>
                    )}
                  </div>

                  {/* Prévia compacta + Galeria de Carrossel (responsiva, sem esmagar textos no mobile) */}
                  {hasHttp && (() => {
                    const carouselSlides = getCarouselImageSlides(preview?.metadata);
                    const showCarouselGallery =
                      Boolean(preview?.metadata) &&
                      carouselSlides.length > 1 &&
                      (activeSection === "image" || effectiveKind === "image");

                    return (
                      <div className="gm-dl-preview-card rounded-[16px] animate-fadeIn overflow-hidden">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 sm:p-3.5">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="gm-dl-thumb-box relative w-14 h-11 sm:w-16 sm:h-11 rounded-[10px] bg-black/40 overflow-hidden shrink-0 flex items-center justify-center">
                              {preview?.loading ? (
                                <Loader2 size={16} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
                              ) : preview?.metadata?.thumbnail && !brokenThumbs[`prev_${cleanUrl}`] ? (
                                <img
                                  src={getProxiedThumbnailUrl(preview.metadata.thumbnail)}
                                  alt={preview.metadata.title || "Prévia"}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                  onError={() =>
                                    setBrokenThumbs((prev) => ({ ...prev, [`prev_${cleanUrl}`]: true }))
                                  }
                                />
                              ) : (
                                <span className="gm-dl-muted text-[#64748B]">
                                  {effectiveKind === "image" || activeSection === "image" ? (
                                    <ImageIcon size={16} className="gm-btn-icon-ink" />
                                  ) : activeSection === "audio" ? (
                                    <Music size={16} className="gm-btn-icon-ink" />
                                  ) : (
                                    <Film size={16} className="gm-btn-icon-ink" />
                                  )}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="gm-dl-title text-[13.5px] font-bold text-[#F8FAFC] truncate leading-snug">
                                {preview?.loading
                                  ? "Identificando mídia..."
                                  : preview?.metadata?.title ||
                                    (preview?.error
                                      ? "Prévia indisponível · Clique em Baixar"
                                      : "Link pronto para download")}
                              </div>

                              <div className="gm-dl-preview-meta mt-0.5">
                                <span className="gm-dl-platform-label">
                                  {preview?.metadata
                                    ? preview.metadata.platformLabel ||
                                      getPlatformBadge(preview.metadata.platform).label
                                    : getPlatformBadge(detectPlatform(cleanUrl)).label}
                                </span>
                                {showCarouselGallery ? (
                                  <>
                                    <span aria-hidden="true" className="opacity-40">·</span>
                                    <span className="gm-dl-muted font-medium whitespace-nowrap">
                                      {carouselSlides.length} imagens
                                    </span>
                                  </>
                                ) : detectedKind ? (
                                  <>
                                    <span aria-hidden="true" className="opacity-40">·</span>
                                    <span className="gm-dl-muted whitespace-nowrap">{detectedKind}</span>
                                  </>
                                ) : null}
                                {preview?.metadata?.author && (
                                  <>
                                    <span aria-hidden="true" className="opacity-40 hidden sm:inline">·</span>
                                    <span className="gm-dl-muted truncate hidden sm:inline">
                                      {preview.metadata.author}
                                    </span>
                                  </>
                                )}
                                {preview?.metadata?.duration && (
                                  <>
                                    <span aria-hidden="true" className="opacity-40">·</span>
                                    <span className="gm-dl-muted tabular-nums whitespace-nowrap">
                                      {preview.metadata.duration}
                                    </span>
                                  </>
                                )}
                              </div>

                              {(isImageOnlyInNonImageSection || isVideoInImageSection) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleMoveLinkToSection(
                                      cleanUrl,
                                      isImageOnlyInNonImageSection ? "image" : "video",
                                      idx
                                    )
                                  }
                                  className="mt-1 text-[11.5px] font-semibold text-[var(--gm-primary,#FE540B)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ArrowRightLeft size={11.5} />
                                  <span>
                                    {isImageOnlyInNonImageSection
                                      ? "Mover para Imagem"
                                      : "Mover para Vídeo"}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          {(() => {
                            const urlRunningTasks = currentQueue.filter(
                              (t) =>
                                t.url === cleanUrl &&
                                (t.status === "downloading" || t.status === "extracting")
                            );
                            const isUrlRunning = urlRunningTasks.length > 0;
                            const urlProgress = isUrlRunning
                              ? Math.round(
                                  urlRunningTasks.reduce((acc, t) => acc + (t.percentage || 0), 0) /
                                    urlRunningTasks.length
                                )
                              : 0;

                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  showCarouselGallery && preview?.metadata
                                    ? handleDownloadAllCarouselImages(cleanUrl, preview.metadata)
                                    : void handleDownloadSingleItem(cleanUrl, preview?.metadata)
                                }
                                className={`gm-dl-single-btn w-full sm:w-auto ${
                                  isUrlRunning ? "gm-dl-cta-btn--busy" : ""
                                }`}
                              >
                                {isUrlRunning && (
                                  <>
                                    <span
                                      aria-hidden="true"
                                      className="gm-dl-cta-progress"
                                      style={{ width: `${Math.max(14, urlProgress)}%` }}
                                    />
                                    <span aria-hidden="true" className="gm-dl-cta-shimmer" />
                                  </>
                                )}
                                <span className="gm-dl-cta-content">
                                  {isUrlRunning ? (
                                    <>
                                      <Loader2
                                        size={14.5}
                                        strokeWidth={2.5}
                                        className="text-white animate-spin shrink-0"
                                      />
                                      <span className="tabular-nums">
                                        {urlProgress > 0
                                          ? `${sectionMeta[activeSection].busyLabel} · ${urlProgress}%`
                                          : `${sectionMeta[activeSection].busyLabel}...`}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <Download
                                        size={14.5}
                                        strokeWidth={2.4}
                                        className="text-white shrink-0"
                                      />
                                      <span>
                                        {showCarouselGallery
                                          ? `Baixar todas (${carouselSlides.length})`
                                          : "Baixar"}
                                      </span>
                                    </>
                                  )}
                                </span>
                              </button>
                            );
                          })()}
                        </div>

                        {/* Grade interativa de todas as imagens do carrossel para baixar individualmente */}
                        {showCarouselGallery && preview?.metadata && (
                          <div className="gm-dl-carousel-wrap px-3 sm:px-3.5 pb-3.5 pt-3 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="gm-dl-carousel-heading">
                                Carrossel · baixe individualmente
                              </span>
                              <span className="gm-dl-carousel-count">
                                {carouselSlides.length} arquivos
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
                              {carouselSlides.map((slide) => {
                                const slideUrl =
                                  slide.imageUrl ||
                                  (slide.type === "image" ? slide.directUrl : slide.thumbnail);
                                const thumbKey = `car_${cleanUrl}_${slide.index}`;
                                const matchingQueueTask = queuesBySection.image.find(
                                  (t) => t.directUrl === slideUrl
                                );
                                const isSlideRunning =
                                  matchingQueueTask?.status === "downloading" ||
                                  matchingQueueTask?.status === "extracting";
                                const isSlideDone = matchingQueueTask?.status === "completed";

                                return (
                                  <div
                                    key={thumbKey}
                                    className="gm-dl-carousel-card group relative rounded-[13px] overflow-hidden flex flex-col"
                                  >
                                    <div className="relative aspect-[4/5] w-full bg-black/40 overflow-hidden">
                                      {!brokenThumbs[thumbKey] ? (
                                        <img
                                          src={getProxiedThumbnailUrl(slide.thumbnail || slideUrl)}
                                          alt={`Imagem ${slide.index} de ${carouselSlides.length}`}
                                          referrerPolicy="no-referrer"
                                          loading="lazy"
                                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                          onError={() =>
                                            setBrokenThumbs((prev) => ({
                                              ...prev,
                                              [thumbKey]: true,
                                            }))
                                          }
                                        />
                                      ) : (
                                        <div className="w-full h-full flex items-center justify-center text-[#64748B]">
                                          <ImageIcon size={20} className="gm-btn-icon-ink" />
                                        </div>
                                      )}

                                      <span className="gm-dl-carousel-badge absolute top-2 left-2 px-2 py-0.5 rounded-[7px] bg-black/72 backdrop-blur-sm text-[10.5px] font-bold text-white tabular-nums leading-tight">
                                        {slide.index}/{carouselSlides.length}
                                      </span>

                                      {isSlideDone && (
                                        <span
                                          className="gm-dl-carousel-badge absolute top-2 right-2 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow"
                                          title="Imagem salva"
                                        >
                                          <Check size={11} strokeWidth={3} className="text-white" />
                                        </span>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      disabled={isSlideRunning}
                                      onClick={() =>
                                        handleDownloadCarouselSlide(
                                          cleanUrl,
                                          preview.metadata!,
                                          slide,
                                          carouselSlides.length
                                        )
                                      }
                                      className={`gm-dl-carousel-btn ${
                                        isSlideDone ? "gm-dl-carousel-btn--done" : ""
                                      }`}
                                    >
                                      {isSlideRunning ? (
                                        <>
                                          <Loader2 size={12.5} className="gm-btn-icon-ink animate-spin shrink-0" />
                                          <span className="tabular-nums">
                                            {matchingQueueTask?.percentage ?? 0}%
                                          </span>
                                        </>
                                      ) : isSlideDone ? (
                                        <>
                                          <Check size={12.5} strokeWidth={2.8} className="gm-btn-icon-ink shrink-0" />
                                          <span>Salvo · repetir</span>
                                        </>
                                      ) : (
                                        <>
                                          <Download size={12.5} strokeWidth={2.4} className="gm-btn-icon-ink shrink-0" />
                                          <span>Baixar #{slide.index}</span>
                                        </>
                                      )}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            })}

            {/* Ações secundárias equilibradas (Adicionar outro link / Limpar) */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleAddLinkRow}
                className="gm-dl-link-action gm-dl-link-action--add"
              >
                <Plus size={14} className="gm-btn-icon-ink shrink-0" />
                <span>Adicionar outro link</span>
              </button>

              {validLinks.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearSectionFields}
                  className="gm-dl-link-action gm-dl-link-action--clear"
                >
                  <Trash2 size={13} className="gm-btn-icon-ink shrink-0" />
                  <span>Limpar</span>
                </button>
              )}
            </div>
          </div>

          {/* 3. PAINEL DE CONTROLES: QUALIDADE UNIFORME + VELOCIDADE MDM FULL-WIDTH + CTA ANIMADO */}
          <div className="gm-dl-control-dock space-y-3">
            {/* Cápsulas de Resolução — Mesmo tamanho e formato em grade simétrica */}
            <div
              className="gm-dl-qual-row"
              data-count={QUALITY_OPTIONS[activeSection].length}
            >
              {QUALITY_OPTIONS[activeSection].map((q) => {
                const active = currentQuality === q.key;
                return (
                  <button
                    key={q.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setQualityBySection((prev) => ({
                        ...prev,
                        [activeSection]: q.key,
                      }))
                    }
                    className={`gm-dl-qual-pill ${
                      active ? "gm-dl-quality-active" : "gm-dl-quality-chip"
                    }`}
                  >
                    {q.shortDesc}
                  </button>
                );
              })}
            </div>

            {/* Velocidade MDM (texto acima + cápsula ponta-a-ponta no mobile) + Botão Principal CTA */}
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
              <div className="gm-dl-mdm-block">
                <span className="gm-dl-mdm-label">Velocidade MDM</span>
                <div
                  className="gm-dl-conn-group"
                  title="Conexões paralelas simultâneas (motor segmentado MDM)"
                >
                  <span className="gm-dl-conn-zap" aria-hidden="true">
                    <Zap size={13} className="gm-btn-icon-ink" />
                  </span>
                  {CONNECTION_PRESETS.map((n) => {
                    const active = mdmConnections === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMdmConnections(n)}
                        className={`gm-dl-conn-btn ${
                          active ? "gm-dl-conn-active" : "gm-dl-conn-idle"
                        }`}
                      >
                        {n}x
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Botão Principal CTA com animação contínua até a conclusão do download */}
              <button
                type="button"
                onClick={handleStartBatchDownloads}
                disabled={validLinks.length === 0 && !isSectionBusy && !isSectionJustCompleted}
                aria-busy={isSectionBusy}
                className={`gm-dl-cta-btn w-full lg:w-auto ${
                  isSectionBusy
                    ? "gm-dl-cta-btn--busy"
                    : isSectionJustCompleted
                    ? "gm-dl-cta-btn--done"
                    : ""
                }`}
              >
                {isSectionBusy && (
                  <>
                    <span
                      aria-hidden="true"
                      className="gm-dl-cta-progress"
                      style={{ width: `${Math.max(14, activeSectionProgress)}%` }}
                    />
                    <span aria-hidden="true" className="gm-dl-cta-shimmer" />
                  </>
                )}

                <span className="gm-dl-cta-content">
                  {isSectionBusy ? (
                    <>
                      <Loader2 size={16} strokeWidth={2.5} className="text-white animate-spin shrink-0" />
                      <span className="tabular-nums">
                        {activeSectionProgress > 0
                          ? `${sectionMeta[activeSection].busyLabel} · ${activeSectionProgress}%`
                          : `${sectionMeta[activeSection].busyLabel}...`}
                      </span>
                    </>
                  ) : isSectionJustCompleted ? (
                    <>
                      <Check size={16} strokeWidth={3} className="text-white shrink-0" />
                      <span>{sectionMeta[activeSection].doneLabel}</span>
                    </>
                  ) : (
                    <>
                      <Download size={16} strokeWidth={2.4} className="text-white shrink-0" />
                      <span>
                        {activeSection === "image" && totalExpandedImageCount > 1
                          ? `Baixar todas (${totalExpandedImageCount} imagens)`
                          : `${sectionMeta[activeSection].ctaLabel}${validLinks.length > 1 ? ` (${validLinks.length})` : ""}`}
                      </span>
                    </>
                  )}
                </span>
              </button>
            </div>
          </div>

          {/* 4. FILA DE DOWNLOADS LIMPA (Só aparece quando há itens) */}
          {currentQueue.length > 0 && (
            <div className="gm-dl-divider pt-3.5 border-t border-white/[0.07] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="gm-dl-muted text-[12px] font-bold text-[#94A3B8] tabular-nums">
                  Fila · {totalCount} {totalCount === 1 ? "item" : "itens"}
                  {completedCount > 0 ? ` · ${completedCount} concluído${completedCount > 1 ? "s" : ""}` : ""}
                </div>

                <div className="flex items-center gap-3">
                  {downloadingCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => handlePauseAll(activeSection)}
                      className="gm-dl-status-warn text-[12px] font-bold text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pause size={12} className="text-amber-400" />
                      <span>Pausar</span>
                    </button>
                  ) : pausedCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => handleResumeAll(activeSection)}
                      className="gm-dl-status-ok text-[12px] font-bold text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play size={12} className="text-emerald-400" />
                      <span>Retomar</span>
                    </button>
                  ) : null}

                  {completedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleClearCompleted(activeSection)}
                      className="text-[12px] font-semibold gm-dl-muted text-[#94A3B8] hover:text-rose-400 cursor-pointer"
                    >
                      Limpar concluídos
                    </button>
                  )}
                </div>
              </div>

              <div className="gm-dl-queue-list space-y-2">
                {currentQueue.map((task) => {
                  const isDownloading = task.status === "downloading" || task.status === "extracting";
                  const isCompleted = task.status === "completed";
                  const isPaused = task.status === "paused";
                  const isError = task.status === "error";

                  return (
                    <div key={task.id} className="gm-dl-queue-item space-y-2">
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="gm-dl-thumb-box relative w-11 h-9 rounded-[9px] bg-black/40 overflow-hidden shrink-0 flex items-center justify-center">
                            {task.thumbnail && !brokenThumbs[`task_${task.id}`] ? (
                              <img
                                src={getProxiedThumbnailUrl(task.thumbnail)}
                                alt={task.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                                onError={() =>
                                  setBrokenThumbs((prev) => ({ ...prev, [`task_${task.id}`]: true }))
                                }
                              />
                            ) : (
                              <span className="gm-dl-muted text-[#64748B]">
                                {task.formatType === "audio" ? (
                                  <Music size={15} className="gm-btn-icon-ink" />
                                ) : task.formatType === "image" ? (
                                  <ImageIcon size={15} className="gm-btn-icon-ink" />
                                ) : (
                                  <Film size={15} className="gm-btn-icon-ink" />
                                )}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="gm-dl-title text-[13px] font-semibold text-[#F8FAFC] truncate leading-snug">
                              {task.title}
                            </div>
                            <div className="gm-dl-preview-meta mt-0.5 tabular-nums">
                              <span className="gm-dl-muted font-semibold">{task.extension.toUpperCase()}</span>
                              <span aria-hidden="true" className="opacity-45">·</span>
                              <span className="gm-dl-muted">{task.resolution}</span>
                              {isError ? (
                                <>
                                  <span aria-hidden="true" className="opacity-45">·</span>
                                  <span className="gm-dl-status-err text-rose-400 font-medium truncate">
                                    {task.statusText}
                                  </span>
                                </>
                              ) : isCompleted ? (
                                <>
                                  <span aria-hidden="true" className="opacity-45">·</span>
                                  <span className="gm-dl-status-ok text-emerald-400 font-semibold">Salvo</span>
                                  {task.totalSize && task.totalSize !== "-- MB" && (
                                    <>
                                      <span aria-hidden="true" className="opacity-45">·</span>
                                      <span className="gm-dl-muted">{task.totalSize}</span>
                                    </>
                                  )}
                                </>
                              ) : (
                                <>
                                  {(task.activeConnections || 0) > 1 && (
                                    <>
                                      <span aria-hidden="true" className="opacity-45">·</span>
                                      <span className="text-[var(--gm-primary,#FE540B)] font-semibold">
                                        MDM {task.activeConnections}x
                                      </span>
                                    </>
                                  )}
                                  {task.downloadedSize && task.downloadedSize !== "0.0 MB" && (
                                    <>
                                      <span aria-hidden="true" className="opacity-45">·</span>
                                      <span className="gm-dl-muted">
                                        {task.downloadedSize}
                                        {task.totalSize && task.totalSize !== "-- MB"
                                          ? ` / ${task.totalSize}`
                                          : ""}
                                      </span>
                                    </>
                                  )}
                                  {task.transferRate && task.transferRate !== "0.0 MB/s" && (
                                    <>
                                      <span aria-hidden="true" className="opacity-45">·</span>
                                      <span className="gm-dl-status-ok text-emerald-400 font-semibold">
                                        {task.transferRate}
                                      </span>
                                    </>
                                  )}
                                  {task.eta && task.eta !== "00:00" && isDownloading && (
                                    <>
                                      <span aria-hidden="true" className="opacity-45">·</span>
                                      <span className="gm-dl-muted">ETA {task.eta}</span>
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-[12px] font-extrabold tabular-nums mr-0.5 ${
                              isCompleted
                                ? "gm-dl-status-ok text-emerald-400"
                                : isPaused
                                ? "gm-dl-status-warn text-amber-400"
                                : isError
                                ? "gm-dl-status-err text-rose-400"
                                : "text-[var(--gm-primary,#FE540B)]"
                            }`}
                          >
                            {task.percentage}%
                          </span>

                          {isDownloading && (
                            <button
                              type="button"
                              onClick={() => handlePauseTask(activeSection, task.id)}
                              aria-label="Pausar download"
                              className="gm-dl-q-btn gm-dl-q-btn--warn"
                            >
                              <Pause size={14} className="gm-btn-icon-ink" />
                            </button>
                          )}

                          {isPaused && (
                            <button
                              type="button"
                              onClick={() => executeTaskDownload(activeSection, task)}
                              aria-label="Retomar download"
                              className="gm-dl-q-btn gm-dl-q-btn--ok"
                            >
                              <Play size={14} className="gm-btn-icon-ink" />
                            </button>
                          )}

                          {isCompleted && (
                            <button
                              type="button"
                              onClick={() => handleSaveAgain(activeSection, task)}
                              aria-label="Baixar novamente"
                              title="Salvar novamente"
                              className="gm-dl-q-btn gm-dl-q-btn--ok"
                            >
                              <Download size={14} className="gm-btn-icon-ink" />
                            </button>
                          )}

                          {isError && (
                            <button
                              type="button"
                              onClick={() =>
                                executeTaskDownload(activeSection, {
                                  ...task,
                                  serverJobId: undefined,
                                  percentage: 0,
                                  error: undefined,
                                })
                              }
                              aria-label="Tentar novamente"
                              className="gm-dl-q-btn gm-dl-q-btn--err"
                            >
                              <RotateCcw size={14} className="gm-btn-icon-ink" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveTask(activeSection, task.id)}
                            aria-label="Remover da fila"
                            className="gm-dl-q-btn gm-dl-q-btn--del"
                          >
                            <Trash2 size={14} className="gm-btn-icon-ink" />
                          </button>
                        </div>
                      </div>

                      {/* Barra de progresso multi-segmento MDM em tempo real */}
                      {!isCompleted && (
                        task.segments && task.segments.length > 1 && !isError ? (
                          <div
                            className="w-full h-1.5 flex items-center gap-[2px] rounded-full overflow-hidden"
                            title={`${task.segments.length} segmentos paralelos (${task.engineMode === "mdm-segmented" ? "Work-Stealing MDM" : "Fragmentos Paralelos"})`}
                          >
                            {(() => {
                              const totalSpan = task.segments.reduce((acc, s) => {
                                const span =
                                  typeof s.end === "number" && typeof s.start === "number"
                                    ? Math.max(1, s.end - s.start)
                                    : 1;
                                return acc + span;
                              }, 0);

                              return task.segments.map((seg) => {
                                const span =
                                  typeof seg.end === "number" && typeof seg.start === "number"
                                    ? Math.max(1, seg.end - seg.start)
                                    : 1;
                                const weightPct = (span / Math.max(1, totalSpan)) * 100;
                                const barColor =
                                  seg.status === "complete"
                                    ? "bg-emerald-400"
                                    : isPaused || seg.status === "retrying"
                                    ? "bg-amber-400"
                                    : "bg-[var(--gm-primary,#FE540B)]";

                                return (
                                  <div
                                    key={seg.id}
                                    className="h-full rounded-[2px] bg-white/[0.08] overflow-hidden"
                                    style={{ width: `${weightPct}%` }}
                                    title={`Seg #${seg.id} · ${seg.rangeText} (${seg.percentage}%)`}
                                  >
                                    <div
                                      className={`h-full transition-all duration-200 ${barColor}`}
                                      style={{ width: `${Math.min(100, Math.max(0, seg.percentage))}%` }}
                                    />
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        ) : (
                          <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-200 ${
                                isPaused
                                  ? "bg-amber-400"
                                  : isError
                                  ? "bg-rose-500"
                                  : "bg-[var(--gm-primary,#FE540B)]"
                              }`}
                              style={{ width: `${Math.max(2, task.percentage)}%` }}
                            />
                          </div>
                        )
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
            </>
          )}
        </div>
      )}

      <PlanLockedNotice
        variant="modal"
        isOpen={showLockedModal}
        onClose={() => setShowLockedModal(false)}
        title="Motor de Download (Criador & Profissional)"
        reason={downloaderAccess.reason}
        requiredPlan={downloaderAccess.requiredPlan || "intermediario"}
        currentPlanName={subscription.planName}
        isExpired={isExpired}
      />
    </section>
  );
});

