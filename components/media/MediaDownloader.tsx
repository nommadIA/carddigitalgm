import React, { useState, useEffect, useRef } from "react";
import {
  Download,
  Video,
  Music,
  Clipboard,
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
import {
  BannerEditPencilButton,
  TopBannerBackground,
} from "../banners/GlobalBannerOverlay";

type MediaSection = "video" | "audio" | "image";

const LEGACY_QUEUE_KEY = "gm_batch_downloads_queue_v2";
const SECTION_QUEUE_KEYS: Record<MediaSection, string> = {
  video: "gm_downloads_queue_video_v3",
  audio: "gm_downloads_queue_audio_v3",
  image: "gm_downloads_queue_image_v3",
};
const SECTION_URLS_KEYS: Record<MediaSection, string> = {
  video: "gm_downloads_urls_video_v1",
  audio: "gm_downloads_urls_audio_v1",
  image: "gm_downloads_urls_image_v1",
};
const SECTION_QUALITY_KEYS: Record<MediaSection, string> = {
  video: "gm_downloads_quality_video_v1",
  audio: "gm_downloads_quality_audio_v1",
  image: "gm_downloads_quality_image_v1",
};
const CONNECTIONS_STORAGE_KEY = "gm_downloads_mdm_connections_v1";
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

function sanitizeQueueItems(items: BatchDownloadTask[]): BatchDownloadTask[] {
  return items.map((item) =>
    item.status === "downloading" || item.status === "extracting"
      ? {
          ...item,
          status: "paused",
          activeConnections: 0,
          transferRate: "0.0 MB/s",
          statusText: "Download pausado (pronto para retomar segmentos)",
        }
      : item
  );
}

function loadInitialConnections(): number {
  try {
    const raw = parseInt(localStorage.getItem(CONNECTIONS_STORAGE_KEY) || "8", 10);
    if (CONNECTION_PRESETS.includes(raw as (typeof CONNECTION_PRESETS)[number])) {
      return raw;
    }
  } catch {}
  return 8;
}

function loadInitialQueues(): Record<MediaSection, BatchDownloadTask[]> {
  const result: Record<MediaSection, BatchDownloadTask[]> = {
    video: [],
    audio: [],
    image: [],
  };

  try {
    let hasSectionData = false;
    (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
      const raw = localStorage.getItem(SECTION_QUEUE_KEYS[sec]);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          result[sec] = sanitizeQueueItems(parsed);
          hasSectionData = true;
        }
      }
    });

    if (!hasSectionData) {
      const legacyRaw = localStorage.getItem(LEGACY_QUEUE_KEY);
      if (legacyRaw) {
        const parsed: BatchDownloadTask[] = JSON.parse(legacyRaw);
        if (Array.isArray(parsed)) {
          const clean = sanitizeQueueItems(parsed);
          result.video = clean.filter((t) => t.formatType === "video");
          result.audio = clean.filter((t) => t.formatType === "audio");
          result.image = clean.filter((t) => t.formatType === "image");
        }
      }
    }
  } catch {}

  return result;
}

function loadInitialUrls(): Record<MediaSection, string[]> {
  const result: Record<MediaSection, string[]> = {
    video: [""],
    audio: [""],
    image: [""],
  };
  try {
    (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
      const raw = localStorage.getItem(SECTION_URLS_KEYS[sec]);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          result[sec] = parsed.map((v) => String(v ?? ""));
        }
      }
    });
  } catch {}
  return result;
}

function loadInitialQualities(): Record<MediaSection, string> {
  const defaults: Record<MediaSection, string> = {
    video: "best",
    audio: "320k",
    image: "8k",
  };
  try {
    (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
      const saved = localStorage.getItem(SECTION_QUALITY_KEYS[sec]);
      if (saved && QUALITY_OPTIONS[sec].some((o) => o.key === saved)) {
        defaults[sec] = saved;
      }
    });
  } catch {}
  return defaults;
}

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
  const { banners, isMobileViewport, canEditBanners } = useGlobalBanners();
  const downloaderBannerVariant = resolveBannerVariantForViewport(
    banners.slots.motor_download,
    isMobileViewport
  );
  const hasCustomBanner = Boolean(downloaderBannerVariant?.url);

  // Painel recolhível: clicar em "Motor de Download" expande os botões VÍDEO, ÁUDIO e IMAGEM
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [activeSection, setActiveSection] = useState<MediaSection>("video");

  // Estado separado por seção (Links, Qualidades, Filas persistentes) + Conexões paralelas MDM
  const [urlsBySection, setUrlsBySection] = useState<Record<MediaSection, string[]>>(loadInitialUrls);
  const [qualityBySection, setQualityBySection] = useState<Record<MediaSection, string>>(loadInitialQualities);
  const [queuesBySection, setQueuesBySection] = useState<Record<MediaSection, BatchDownloadTask[]>>(loadInitialQueues);
  const [mdmConnections, setMdmConnections] = useState<number>(loadInitialConnections);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const activeControllers = useRef<Map<string, AbortController>>(new Map());
  const activeBlobs = useRef<Map<string, Blob>>(new Map());

  // Cache de miniaturas e metadados detectados automaticamente por URL
  const [linkPreviews, setLinkPreviews] = useState<
    Record<string, { loading: boolean; metadata?: MediaMetadata; error?: string }>
  >({});
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});

  // Persiste filas, links, qualidades e conexões MDM no localStorage
  useEffect(() => {
    try {
      (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
        localStorage.setItem(SECTION_QUEUE_KEYS[sec], JSON.stringify(queuesBySection[sec]));
      });
    } catch {}
  }, [queuesBySection]);

  useEffect(() => {
    try {
      (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
        localStorage.setItem(SECTION_URLS_KEYS[sec], JSON.stringify(urlsBySection[sec]));
      });
    } catch {}
  }, [urlsBySection]);

  useEffect(() => {
    try {
      (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
        localStorage.setItem(SECTION_QUALITY_KEYS[sec], qualityBySection[sec]);
      });
    } catch {}
  }, [qualityBySection]);

  useEffect(() => {
    try {
      localStorage.setItem(CONNECTIONS_STORAGE_KEY, String(mdmConnections));
    } catch {}
  }, [mdmConnections]);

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
      setToastMessage("Insira pelo menos um link válido para iniciar o download.");
      return;
    }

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
          (activeSection === "image" || plat === "instagram") &&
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
        activeSection,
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
    setSectionUrls(activeSection, () => [""]);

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
  const downloadingCount = currentQueue.filter(
    (t) => t.status === "downloading" || t.status === "extracting"
  ).length;
  const pausedCount = currentQueue.filter((t) => t.status === "paused").length;

  const allActiveDownloads =
    queuesBySection.video.filter((t) => t.status === "downloading" || t.status === "extracting").length +
    queuesBySection.audio.filter((t) => t.status === "downloading" || t.status === "extracting").length +
    queuesBySection.image.filter((t) => t.status === "downloading" || t.status === "extracting").length;

  const renderSectionIcon = (sec: MediaSection, size = 15) => {
    if (sec === "video") return <Video size={size} className="shrink-0" />;
    if (sec === "audio") return <Music size={size} className="shrink-0" />;
    return <ImageIcon size={size} className="shrink-0" />;
  };

  const sectionMeta: Record<
    MediaSection,
    {
      label: string;
      placeholder: string;
      ctaLabel: string;
    }
  > = {
    video: {
      label: "Vídeo",
      placeholder: "Cole o link do vídeo (YouTube, Instagram, TikTok...)",
      ctaLabel: "Baixar vídeo",
    },
    audio: {
      label: "Áudio",
      placeholder: "Cole o link para extrair áudio MP3...",
      ctaLabel: "Extrair áudio",
    },
    image: {
      label: "Imagem",
      placeholder: "Cole o link da foto (Instagram, Pinterest, X...)",
      ctaLabel: "Baixar imagem",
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
          scrimBackground="linear-gradient(96deg, rgba(8,10,16,0.78) 0%, rgba(8,10,16,0.48) 54%, rgba(8,10,16,0.34) 100%)"
        />

        {/* Botão Principal de Expandir / Recolher */}
        <button
          type="button"
          onClick={() => setIsExpanded((v) => !v)}
          aria-expanded={isExpanded}
          data-align="between"
          className={`gm-dl-hero-trigger relative z-10 w-full min-h-[98px] sm:min-h-[114px] text-left px-4 sm:px-6 py-5 sm:py-6 flex items-center justify-between gap-3.5 active:scale-[0.995] transition-all duration-200 cursor-pointer overflow-hidden ${
            hasCustomBanner ? "has-custom-banner" : ""
          } ${canEditBanners ? "pr-11 sm:pr-12" : ""}`}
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

          <div className="relative z-10 flex items-center gap-3.5 sm:gap-4 min-w-0">
            <div className="gm-dl-hero-icon w-12 h-12 sm:w-14 sm:h-14 rounded-[15px] sm:rounded-[18px] bg-white flex items-center justify-center shrink-0">
              <HardDriveDownload size={22} strokeWidth={2.2} className="sm:w-6 sm:h-6" />
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <span className="gm-dl-hero-title text-[16.5px] sm:text-[19px] font-extrabold tracking-[-0.025em] truncate leading-tight">
                  Motor de Download
                </span>
                {allActiveDownloads > 0 ? (
                  <span className="gm-dl-hero-pill inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] sm:text-[11px] font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                    <Loader2 size={10.5} className="animate-spin shrink-0" />
                    <span>
                      {allActiveDownloads} ativo{allActiveDownloads > 1 ? "s" : ""}
                    </span>
                  </span>
                ) : totalQueueCount > 0 ? (
                  <span className="gm-dl-hero-pill inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] sm:text-[11px] font-extrabold whitespace-nowrap shrink-0 tabular-nums">
                    {totalQueueCount} na fila
                  </span>
                ) : (
                  <span className="gm-dl-hero-pill inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] sm:text-[11px] font-extrabold whitespace-nowrap shrink-0">
                    4K · MP3
                  </span>
                )}
              </div>

              <div className="gm-dl-hero-sub text-[12px] sm:text-[13px] font-semibold mt-1.5 flex items-center gap-2 truncate">
                <span className="inline-flex items-center gap-1.5">
                  <span>Vídeo</span>
                  <span aria-hidden="true" className="w-1 h-1 rounded-full bg-white/55 inline-block" />
                  <span>Áudio</span>
                  <span aria-hidden="true" className="w-1 h-1 rounded-full bg-white/55 inline-block" />
                  <span>Imagem</span>
                </span>
                <span
                  aria-hidden="true"
                  className="hidden sm:inline-block w-1 h-1 rounded-full bg-white/40"
                />
                <span className="hidden sm:inline text-white/80 font-medium truncate">
                  Alta velocidade · Carrossel &amp; HD
                </span>
              </div>
            </div>
          </div>

          <div className="relative z-10 flex items-center gap-2 shrink-0">
            <span className="gm-dl-hero-chevron h-10 sm:h-11 w-10 sm:w-auto sm:px-4 rounded-full inline-flex items-center justify-center gap-1.5 shrink-0 transition-all duration-200">
              <span className="gm-dl-hero-chevron-label hidden sm:inline text-[12.5px] font-bold tracking-[-0.01em] whitespace-nowrap">
                {isExpanded ? "Recolher" : "Abrir"}
              </span>
              <ChevronDown
                size={17}
                strokeWidth={2.5}
                className={`transition-transform duration-200 ${
                  isExpanded ? "rotate-180" : "rotate-0"
                }`}
              />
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
      {isExpanded && (
        <div className="gm-dl-body px-4 sm:px-6 pb-5 sm:pb-6 pt-5 space-y-4 animate-fadeIn">
          {/* Segmentado Vídeo · Áudio · Imagem */}
          <div className="gm-dl-seg grid grid-cols-3 gap-1.5 p-1.5 rounded-[16px] bg-white/[0.04] border border-white/[0.08]">
            {(["video", "audio", "image"] as MediaSection[]).map((sec) => {
              const isSelected = activeSection === sec;
              const count = queuesBySection[sec].length;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setActiveSection(sec)}
                  aria-pressed={isSelected}
                  className={`gm-dl-seg-btn h-10 sm:h-11 px-2.5 rounded-[12px] text-[13px] font-bold flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? "gm-dl-seg-active bg-[var(--gm-primary,#FE540B)]"
                      : "gm-dl-seg-idle text-[#94A3B8] hover:text-white"
                  }`}
                >
                  {renderSectionIcon(sec, 15)}
                  <span>{sectionMeta[sec].label}</span>
                  {count > 0 && (
                    <span className="gm-dl-seg-count text-[11px] opacity-90 tabular-nums">{count}</span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Feedback breve */}
          {toastMessage && (
            <div className="px-3.5 py-2.5 rounded-[12px] bg-emerald-500/12 border border-emerald-500/25 text-emerald-400 text-[12.5px] font-medium flex items-center gap-2 animate-fadeIn">
              <CheckCircle2 size={15} className="shrink-0" />
              <span className="truncate">{toastMessage}</span>
            </div>
          )}

          {/* Campos de Link limpos */}
          <div className="space-y-2.5">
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
                <div key={`${activeSection}_${idx}`} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        type="url"
                        inputMode="url"
                        value={url}
                        onChange={(e) => handleUpdateLink(idx, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleStartBatchDownloads();
                        }}
                        placeholder={sectionMeta[activeSection].placeholder}
                        className="gm-dl-input w-full h-12 pl-3.5 pr-[86px] bg-white/[0.04] border border-white/[0.09] hover:border-white/[0.16] focus:border-[var(--gm-primary,#FE540B)] focus:outline-none rounded-[14px] text-[#F8FAFC] placeholder:text-[#64748B] text-[13.5px] transition-colors"
                      />

                      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        {url ? (
                          <button
                            type="button"
                            onClick={() => handleUpdateLink(idx, "")}
                            aria-label="Limpar link"
                            className="w-8 h-8 rounded-[10px] text-[#94A3B8] hover:text-white hover:bg-white/[0.08] flex items-center justify-center transition-colors cursor-pointer text-xs"
                          >
                            ✕
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={() =>
                            idx === 0 && currentUrlList.length === 1
                              ? handlePasteClipboardAll()
                              : handlePasteSingleRow(idx)
                          }
                          className="gm-dl-subtle-btn h-8 px-2.5 rounded-[10px] bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.08] text-[12px] font-semibold text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all whitespace-nowrap"
                          title="Colar link"
                        >
                          <Clipboard size={12} className="text-[var(--gm-primary,#FE540B)] shrink-0" />
                          <span>Colar</span>
                        </button>
                      </div>
                    </div>

                    {currentUrlList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLinkRow(idx)}
                        aria-label="Remover campo"
                        className="gm-dl-subtle-btn w-11 h-12 rounded-[14px] bg-white/[0.04] hover:bg-rose-500/15 border border-white/[0.08] text-[#94A3B8] hover:text-rose-400 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>

                  {/* Prévia compacta inline + Galeria de Carrossel (quando houver múltiplas imagens) */}
                  {hasHttp && (() => {
                    const carouselSlides = getCarouselImageSlides(preview?.metadata);
                    const showCarouselGallery =
                      Boolean(preview?.metadata) &&
                      carouselSlides.length > 1 &&
                      (activeSection === "image" || effectiveKind === "image");

                    return (
                      <div className="gm-dl-preview-card rounded-[14px] bg-white/[0.03] border border-white/[0.07] animate-fadeIn overflow-hidden">
                        <div className="flex items-center justify-between gap-3 py-2.5 px-3">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <div className="gm-dl-thumb-box relative w-14 h-10 rounded-[8px] bg-black/40 overflow-hidden shrink-0 flex items-center justify-center">
                              {preview?.loading ? (
                                <Loader2 size={15} className="animate-spin text-[var(--gm-primary,#FE540B)]" />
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
                                <span className="text-[#64748B]">
                                  {effectiveKind === "image" || activeSection === "image" ? (
                                    <ImageIcon size={15} />
                                  ) : activeSection === "audio" ? (
                                    <Music size={15} />
                                  ) : (
                                    <Film size={15} />
                                  )}
                                </span>
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="gm-dl-title text-[13px] font-semibold text-[#F8FAFC] truncate">
                                {preview?.loading
                                  ? "Identificando mídia..."
                                  : preview?.metadata?.title ||
                                    (preview?.error
                                      ? "Prévia indisponível · Clique em Baixar para extração direta"
                                      : "Link pronto para download")}
                              </div>
                              <div className="gm-dl-muted text-[11.5px] text-[#94A3B8] flex items-center gap-1.5 truncate mt-0.5">
                                <span className="text-[var(--gm-primary,#FE540B)] font-medium whitespace-nowrap">
                                  {preview?.metadata
                                    ? preview.metadata.platformLabel ||
                                      getPlatformBadge(preview.metadata.platform).label
                                    : getPlatformBadge(detectPlatform(cleanUrl)).label}
                                </span>
                                {showCarouselGallery ? (
                                  <>
                                    <span aria-hidden="true" className="opacity-40">·</span>
                                    <span className="whitespace-nowrap font-medium">
                                      {carouselSlides.length} imagens separadas
                                    </span>
                                  </>
                                ) : detectedKind ? (
                                  <>
                                    <span aria-hidden="true" className="opacity-40">·</span>
                                    <span className="whitespace-nowrap">{detectedKind}</span>
                                  </>
                                ) : null}
                                {preview?.metadata?.author && (
                                  <>
                                    <span aria-hidden="true" className="opacity-40 hidden sm:inline">·</span>
                                    <span className="truncate hidden sm:inline">{preview.metadata.author}</span>
                                  </>
                                )}
                                {preview?.metadata?.duration && (
                                  <>
                                    <span aria-hidden="true" className="opacity-40">·</span>
                                    <span className="tabular-nums">{preview.metadata.duration}</span>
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
                                  className="mt-1 text-[11.5px] font-medium text-[var(--gm-primary,#FE540B)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ArrowRightLeft size={11} />
                                  <span>
                                    {isImageOnlyInNonImageSection
                                      ? "Mover para Imagem"
                                      : "Mover para Vídeo"}
                                  </span>
                                </button>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              showCarouselGallery && preview?.metadata
                                ? handleDownloadAllCarouselImages(cleanUrl, preview.metadata)
                                : void handleDownloadSingleItem(cleanUrl, preview?.metadata)
                            }
                            className="gm-dl-single-btn h-9 px-3.5 rounded-[10px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-[12px] font-semibold flex items-center justify-center gap-1.5 shrink-0 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
                          >
                            <Download size={13.5} strokeWidth={2.4} />
                            <span>
                              {showCarouselGallery
                                ? `Baixar todas (${carouselSlides.length})`
                                : "Baixar"}
                            </span>
                          </button>
                        </div>

                        {/* Grade interativa de todas as imagens do carrossel para baixar individualmente */}
                        {showCarouselGallery && preview?.metadata && (
                          <div className="gm-dl-carousel-wrap px-3 pb-3 pt-2.5 border-t border-white/[0.06] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="gm-dl-muted text-[11px] font-semibold uppercase tracking-[0.04em] text-[#94A3B8]">
                                Imagens do carrossel · baixe cada uma separadamente
                              </span>
                              <span className="gm-dl-muted text-[11px] font-semibold tabular-nums text-[#94A3B8]">
                                {carouselSlides.length} arquivos
                              </span>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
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
                                    className="gm-dl-carousel-card group relative rounded-[11px] overflow-hidden border border-white/[0.08] bg-black/30 flex flex-col"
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
                                          <ImageIcon size={20} />
                                        </div>
                                      )}

                                      <span className="gm-dl-carousel-badge absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[6px] bg-black/72 backdrop-blur-sm text-[10px] font-bold text-white tabular-nums leading-none">
                                        {slide.index}/{carouselSlides.length}
                                      </span>

                                      {isSlideDone && (
                                        <span
                                          className="gm-dl-carousel-badge absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow"
                                          title="Imagem salva"
                                        >
                                          <Check size={11} strokeWidth={3} />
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
                                      className={`gm-dl-carousel-btn w-full h-8 px-2 text-[11.5px] font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.98] disabled:opacity-70 ${
                                        isSlideDone
                                          ? "gm-dl-carousel-btn--done"
                                          : ""
                                      }`}
                                    >
                                      {isSlideRunning ? (
                                        <>
                                          <Loader2 size={12} className="animate-spin shrink-0" />
                                          <span className="tabular-nums">
                                            {matchingQueueTask?.percentage ?? 0}%
                                          </span>
                                        </>
                                      ) : isSlideDone ? (
                                        <>
                                          <Download size={11.5} className="shrink-0" />
                                          <span>Baixar novamente</span>
                                        </>
                                      ) : (
                                        <>
                                          <Download size={12} strokeWidth={2.4} className="shrink-0" />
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

            {/* Ações secundárias discretas (Adicionar mais links / Limpar) */}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <button
                type="button"
                onClick={handleAddLinkRow}
                className="text-[12px] font-medium gm-dl-muted text-[#94A3B8] hover:text-[var(--gm-primary,#FE540B)] inline-flex items-center gap-1.5 py-1 transition-colors cursor-pointer"
              >
                <Plus size={13.5} className="text-[var(--gm-primary,#FE540B)]" />
                <span>Adicionar outro link</span>
              </button>

              {validLinks.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearSectionFields}
                  className="text-[12px] font-medium gm-dl-muted text-[#94A3B8] hover:text-rose-400 inline-flex items-center gap-1 py-1 transition-colors cursor-pointer"
                >
                  <Trash2 size={12.5} />
                  <span>Limpar</span>
                </button>
              )}
            </div>
          </div>

          {/* Linha de Qualidade + Conexões Paralelas MDM + Botão Principal */}
          <div className="gm-dl-divider flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2.5 border-t border-white/[0.06]">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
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
                      className={`h-8 px-3 rounded-full text-[12px] font-medium inline-flex items-center justify-center transition-all cursor-pointer whitespace-nowrap shrink-0 border ${
                        active
                          ? "gm-dl-quality-active bg-[var(--gm-primary,#FE540B)]/16 text-[var(--gm-primary,#FE540B)] border-[var(--gm-primary,#FE540B)]/45 font-semibold"
                          : "gm-dl-quality-chip gm-dl-subtle-btn bg-white/[0.04] text-[#94A3B8] border-white/[0.07] hover:text-white"
                      }`}
                    >
                      {q.shortDesc}
                    </button>
                  );
                })}
              </div>

              {/* Seletor de Conexões Paralelas (MDM Segmentado) */}
              <div
                className="gm-dl-conn-group inline-flex items-center gap-0.5 p-0.5 rounded-full bg-white/[0.04] border border-white/[0.07] shrink-0"
                title="Conexões paralelas simultâneas (motor segmentado MDM)"
              >
                <span className="pl-2 pr-1 text-[11px] font-semibold text-[#94A3B8] inline-flex items-center gap-1 select-none">
                  <Zap size={11} className="text-[var(--gm-primary,#FE540B)]" />
                </span>
                {CONNECTION_PRESETS.map((n) => {
                  const active = mdmConnections === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setMdmConnections(n)}
                      className={`gm-dl-conn-btn h-7 px-2 rounded-full text-[11px] font-semibold tabular-nums transition-all cursor-pointer ${
                        active
                          ? "gm-dl-conn-active bg-[var(--gm-primary,#FE540B)]"
                          : "gm-dl-conn-idle text-[#94A3B8] hover:text-white"
                      }`}
                    >
                      {n}x
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={handleStartBatchDownloads}
              disabled={validLinks.length === 0}
              className="gm-dl-cta-btn w-full sm:w-auto h-11 px-5 rounded-[13px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-[13.5px] font-bold tracking-[-0.01em] flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
            >
              <Download size={15} strokeWidth={2.4} />
              <span>
                {activeSection === "image" && totalExpandedImageCount > 1
                  ? `Baixar todas (${totalExpandedImageCount} imagens)`
                  : `${sectionMeta[activeSection].ctaLabel}${validLinks.length > 1 ? ` (${validLinks.length})` : ""}`}
              </span>
            </button>
          </div>

          {/* 3. FILA DE DOWNLOADS LIMPA (Só aparece quando há itens) */}
          {currentQueue.length > 0 && (
            <div className="gm-dl-divider pt-3 border-t border-white/[0.07] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="gm-dl-muted text-[12px] font-semibold text-[#94A3B8] tabular-nums">
                  Fila · {totalCount} {totalCount === 1 ? "item" : "itens"}
                  {completedCount > 0 ? ` · ${completedCount} concluído${completedCount > 1 ? "s" : ""}` : ""}
                </div>

                <div className="flex items-center gap-2">
                  {downloadingCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => handlePauseAll(activeSection)}
                      className="gm-dl-status-warn text-[12px] font-semibold text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pause size={12} />
                      <span>Pausar</span>
                    </button>
                  ) : pausedCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => handleResumeAll(activeSection)}
                      className="gm-dl-status-ok text-[12px] font-semibold text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play size={12} />
                      <span>Retomar</span>
                    </button>
                  ) : null}

                  {completedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleClearCompleted(activeSection)}
                      className="text-[12px] font-semibold gm-dl-muted text-[#94A3B8] hover:text-rose-500 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>

              <div className="gm-dl-queue-list divide-y divide-white/[0.06]">
                {currentQueue.map((task) => {
                  const isDownloading = task.status === "downloading" || task.status === "extracting";
                  const isCompleted = task.status === "completed";
                  const isPaused = task.status === "paused";
                  const isError = task.status === "error";

                  return (
                    <div key={task.id} className="py-2.5 first:pt-1 last:pb-0 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="gm-dl-thumb-box relative w-12 h-9 rounded-[8px] bg-black/40 overflow-hidden shrink-0 flex items-center justify-center">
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
                                  <Music size={15} />
                                ) : task.formatType === "image" ? (
                                  <ImageIcon size={15} />
                                ) : (
                                  <Film size={15} />
                                )}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="gm-dl-title text-[13px] font-semibold text-[#F8FAFC] truncate">
                              {task.title}
                            </div>
                            <div className="gm-dl-muted text-[11.5px] text-[#94A3B8] flex items-center gap-1.5 truncate mt-0.5 tabular-nums">
                              <span>{task.extension.toUpperCase()}</span>
                              <span aria-hidden="true" className="opacity-45">·</span>
                              <span>{task.resolution}</span>
                              {isError ? (
                                <>
                                  <span aria-hidden="true" className="opacity-45">·</span>
                                  <span className="gm-dl-status-err text-rose-400 font-medium truncate">{task.statusText}</span>
                                </>
                              ) : isCompleted ? (
                                <>
                                  <span aria-hidden="true" className="opacity-45">·</span>
                                  <span className="gm-dl-status-ok text-emerald-400 font-semibold">Salvo</span>
                                  {task.totalSize && task.totalSize !== "-- MB" && (
                                    <>
                                      <span aria-hidden="true" className="opacity-45">·</span>
                                      <span>{task.totalSize}</span>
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
                                      <span>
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
                                      <span className="gm-dl-status-ok text-emerald-400 font-semibold">{task.transferRate}</span>
                                    </>
                                  )}
                                  {task.eta && task.eta !== "00:00" && isDownloading && (
                                    <>
                                      <span aria-hidden="true" className="opacity-45">·</span>
                                      <span>ETA {task.eta}</span>
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-[12px] font-bold tabular-nums mr-1 ${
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
                              className="gm-dl-subtle-btn w-9 h-9 rounded-[10px] bg-white/[0.05] hover:bg-amber-500/20 text-[#CBD5E1] hover:text-amber-300 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Pause size={14} />
                            </button>
                          )}

                          {isPaused && (
                            <button
                              type="button"
                              onClick={() => executeTaskDownload(activeSection, task)}
                              aria-label="Retomar download"
                              className="gm-dl-action-ok w-9 h-9 rounded-[10px] bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Play size={14} />
                            </button>
                          )}

                          {isCompleted && (
                            <button
                              type="button"
                              onClick={() => handleSaveAgain(activeSection, task)}
                              aria-label="Baixar novamente"
                              title="Salvar novamente"
                              className="gm-dl-action-ok w-9 h-9 rounded-[10px] bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <Download size={14} />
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
                              className="gm-dl-action-err w-9 h-9 rounded-[10px] bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                            >
                              <RotateCcw size={14} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleRemoveTask(activeSection, task.id)}
                            aria-label="Remover da fila"
                            className="gm-dl-subtle-btn w-9 h-9 rounded-[10px] bg-white/[0.04] hover:bg-rose-500/15 text-[#94A3B8] hover:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                          >
                            <Trash2 size={14} />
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
                          <div className="w-full h-1 rounded-full bg-white/[0.07] overflow-hidden">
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
        </div>
      )}
    </section>
  );
});

