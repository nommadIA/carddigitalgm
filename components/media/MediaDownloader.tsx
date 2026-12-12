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
  ChevronUp,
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
  MediaFormatOption,
  getPlatformBadge,
  BatchDownloadTask,
} from "../../lib/mediaExtractor";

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

export const MediaDownloader: React.FC = () => {
  // Painel recolhível: clicar em "Motor Universal de Download" expande os botões VÍDEO, ÁUDIO e IMAGEM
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

  const createTaskObject = (
    sec: MediaSection,
    quality: string,
    url: string,
    indexSuffix: string,
    previewMeta?: MediaMetadata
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

  // --- Baixar Item Único Diretamente da Prévia ---
  const handleDownloadSingleItem = (url: string, metaOverride?: MediaMetadata) => {
    const previewMeta = metaOverride || linkPreviews[url]?.metadata;
    const { targetSection, targetQuality } = resolveTaskSectionAndQuality(
      activeSection,
      url,
      previewMeta
    );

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

    executeTaskDownload(targetSection, singleTask);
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

    validLinks.forEach((url, i) => {
      const previewMeta = linkPreviews[url]?.metadata;
      const { targetSection, targetQuality } = resolveTaskSectionAndQuality(
        activeSection,
        url,
        previewMeta
      );
      const task = createTaskObject(targetSection, targetQuality, url, String(i), previewMeta);
      bucketTasks[targetSection].push(task);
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
    setToastMessage(`${totalAdded} download(s) iniciado(s) e registrado(s) por seção!`);

    (["video", "audio", "image"] as MediaSection[]).forEach((sec) => {
      for (const task of bucketTasks[sec]) {
        executeTaskDownload(sec, task);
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
      let meta: MediaMetadata | undefined = linkPreviews[task.url]?.metadata;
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
                platformLabel: getPlatformBadge(resolved.platform || detectedPlat).label,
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
      if (detectedKind === "image" && task.formatType !== "image") {
        effectiveType = "image";
        effectiveQuality = qualityBySection.image || "8k";
        effectiveExtension = effectiveQuality === "png" ? "png" : "jpg";
        effectiveResolution = formatQualityDisplay("image", effectiveQuality);
      } else if (detectedKind === "audio" && task.formatType === "video") {
        effectiveType = "audio";
        effectiveQuality = qualityBySection.audio || "320k";
        effectiveExtension = "mp3";
        effectiveResolution = formatQualityDisplay("audio", effectiveQuality);
      }

      const matchingFormat =
        meta.formats.find(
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

      const finalTitle = meta.title || task.title || "Mídia Original";
      const finalThumb = meta.thumbnail || task.thumbnail || "";
      const platformBadge = getPlatformBadge(meta.platform);

      updateTask(sec, task.id, {
        title: finalTitle,
        author: meta.author,
        thumbnail: finalThumb,
        platform: meta.platform,
        platformLabel: platformBadge.label,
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
    <section className="gm-dl-surface gm-dl-featured relative overflow-hidden w-full rounded-[22px] sm:rounded-[24px] transition-all">
      {/* 1. CABEÇALHO DESTAQUE PREMIUM LARANJA VIBRANTE */}
      <button
        type="button"
        onClick={() => setIsExpanded((v) => !v)}
        aria-expanded={isExpanded}
        data-align="between"
        className="gm-dl-hero-trigger relative w-full text-left px-4 sm:px-5 py-4 sm:py-[18px] flex items-center justify-between gap-3 active:scale-[0.992] transition-transform duration-150 cursor-pointer overflow-hidden"
      >
        {/* Brilho sutil de profundidade premium no canto superior direito */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -right-10 w-44 h-44 rounded-full bg-white/18 blur-2xl"
        />

        <div className="relative z-10 flex items-center gap-3.5 min-w-0">
          <div className="gm-dl-hero-icon w-11 h-11 sm:w-12 sm:h-12 rounded-[14px] sm:rounded-[15px] bg-white flex items-center justify-center shrink-0">
            <HardDriveDownload size={20} strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="gm-dl-hero-title text-[15.5px] sm:text-[16.5px] font-extrabold text-white tracking-[-0.02em] truncate leading-tight">
                Motor de Download
              </span>
              {allActiveDownloads > 0 ? (
                <span className="gm-dl-hero-pill inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold text-white whitespace-nowrap shrink-0 tabular-nums">
                  <Loader2 size={10} className="animate-spin shrink-0" />
                  <span>{allActiveDownloads} ativo{allActiveDownloads > 1 ? "s" : ""}</span>
                </span>
              ) : totalQueueCount > 0 ? (
                <span className="gm-dl-hero-pill inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold text-white whitespace-nowrap shrink-0 tabular-nums">
                  {totalQueueCount} na fila
                </span>
              ) : (
                <span className="gm-dl-hero-pill inline-flex items-center px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold text-white whitespace-nowrap shrink-0">
                  4K · MP3
                </span>
              )}
            </div>
            <div className="gm-dl-hero-sub text-[12px] sm:text-[12.5px] font-medium text-white/90 mt-1 flex items-center gap-1.5 truncate">
              <span>Vídeo</span>
              <span aria-hidden="true" className="opacity-55">·</span>
              <span>Áudio</span>
              <span aria-hidden="true" className="opacity-55">·</span>
              <span>Imagem</span>
            </div>
          </div>
        </div>

        <div className="gm-dl-hero-chevron relative z-10 w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center shrink-0 transition-transform duration-200">
          {isExpanded ? <ChevronUp size={17} strokeWidth={2.5} /> : <ChevronDown size={17} strokeWidth={2.5} />}
        </div>
      </button>

      {/* 2. CORPO PREMIUM EXPANDIDO */}
      {isExpanded && (
        <div className="gm-dl-body px-4 sm:px-5 pb-4 sm:pb-5 pt-4 space-y-4 animate-fadeIn">
          {/* Segmentado Vídeo · Áudio · Imagem */}
          <div className="gm-dl-seg grid grid-cols-3 gap-1 p-1 rounded-[15px] bg-white/[0.04] border border-white/[0.08]">
            {(["video", "audio", "image"] as MediaSection[]).map((sec) => {
              const isSelected = activeSection === sec;
              const count = queuesBySection[sec].length;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setActiveSection(sec)}
                  aria-pressed={isSelected}
                  className={`h-10 px-2.5 rounded-[11px] text-[13px] font-bold flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? "gm-dl-seg-active bg-[var(--gm-primary,#FE540B)] text-white"
                      : "gm-dl-muted text-[#94A3B8] hover:text-white"
                  }`}
                >
                  {renderSectionIcon(sec, 15)}
                  <span>{sectionMeta[sec].label}</span>
                  {count > 0 && (
                    <span className="text-[11px] opacity-85 tabular-nums">{count}</span>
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

                  {/* Prévia compacta inline (somente quando há link válido) */}
                  {hasHttp && (
                    <div className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-[14px] bg-white/[0.03] border border-white/[0.07] animate-fadeIn">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="relative w-14 h-10 rounded-[8px] bg-black/40 overflow-hidden shrink-0 flex items-center justify-center">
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
                            {detectedKind && (
                              <>
                                <span aria-hidden="true" className="opacity-40">·</span>
                                <span className="whitespace-nowrap">{detectedKind}</span>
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
                        onClick={() => handleDownloadSingleItem(cleanUrl, preview?.metadata)}
                        className="h-9 px-3.5 rounded-[10px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-white text-[12px] font-semibold flex items-center justify-center gap-1.5 shrink-0 active:scale-95 transition-all cursor-pointer whitespace-nowrap"
                      >
                        <Download size={13.5} strokeWidth={2.4} />
                        <span>Baixar</span>
                      </button>
                    </div>
                  )}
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
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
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
                          ? "bg-[var(--gm-primary,#FE540B)]/16 text-[var(--gm-primary,#FE540B)] border-[var(--gm-primary,#FE540B)]/45 font-semibold"
                          : "gm-dl-subtle-btn bg-white/[0.04] text-[#94A3B8] border-white/[0.07] hover:text-white"
                      }`}
                    >
                      {q.shortDesc}
                    </button>
                  );
                })}
              </div>

              {/* Seletor de Conexões Paralelas (MDM Segmentado) */}
              <div
                className="inline-flex items-center gap-0.5 p-0.5 rounded-full bg-white/[0.04] border border-white/[0.07] shrink-0"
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
                      className={`h-7 px-2 rounded-full text-[11px] font-semibold tabular-nums transition-all cursor-pointer ${
                        active
                          ? "bg-[var(--gm-primary,#FE540B)] text-white"
                          : "text-[#94A3B8] hover:text-white"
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
              className="w-full sm:w-auto h-11 px-5 rounded-[13px] bg-[var(--gm-primary,#FE540B)] hover:brightness-110 text-white text-[13.5px] font-bold tracking-[-0.01em] flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed shrink-0 whitespace-nowrap"
            >
              <Download size={15} strokeWidth={2.4} />
              <span>
                {sectionMeta[activeSection].ctaLabel}
                {validLinks.length > 1 ? ` (${validLinks.length})` : ""}
              </span>
            </button>
          </div>

          {/* 3. FILA DE DOWNLOADS LIMPA (Só aparece quando há itens) */}
          {currentQueue.length > 0 && (
            <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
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
                      className="text-[12px] font-medium text-amber-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Pause size={12} />
                      <span>Pausar</span>
                    </button>
                  ) : pausedCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => handleResumeAll(activeSection)}
                      className="text-[12px] font-medium text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Play size={12} />
                      <span>Retomar</span>
                    </button>
                  ) : null}

                  {completedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => handleClearCompleted(activeSection)}
                      className="text-[12px] font-medium gm-dl-muted text-[#94A3B8] hover:text-rose-400 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-white/[0.06]">
                {currentQueue.map((task) => {
                  const isDownloading = task.status === "downloading" || task.status === "extracting";
                  const isCompleted = task.status === "completed";
                  const isPaused = task.status === "paused";
                  const isError = task.status === "error";

                  return (
                    <div key={task.id} className="py-2.5 first:pt-1 last:pb-0 space-y-2">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="relative w-12 h-9 rounded-[8px] bg-black/40 overflow-hidden shrink-0 flex items-center justify-center">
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
                              <span className="text-[#64748B]">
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
                              <span aria-hidden="true" className="opacity-40">·</span>
                              <span>{task.resolution}</span>
                              {isError ? (
                                <>
                                  <span aria-hidden="true" className="opacity-40">·</span>
                                  <span className="text-rose-400 truncate">{task.statusText}</span>
                                </>
                              ) : isCompleted ? (
                                <>
                                  <span aria-hidden="true" className="opacity-40">·</span>
                                  <span className="text-emerald-400 font-medium">Salvo</span>
                                  {task.totalSize && task.totalSize !== "-- MB" && (
                                    <>
                                      <span aria-hidden="true" className="opacity-40">·</span>
                                      <span>{task.totalSize}</span>
                                    </>
                                  )}
                                </>
                              ) : (
                                <>
                                  {(task.activeConnections || 0) > 1 && (
                                    <>
                                      <span aria-hidden="true" className="opacity-40">·</span>
                                      <span className="text-[var(--gm-primary,#FE540B)] font-semibold">
                                        MDM {task.activeConnections}x
                                      </span>
                                    </>
                                  )}
                                  {task.downloadedSize && task.downloadedSize !== "0.0 MB" && (
                                    <>
                                      <span aria-hidden="true" className="opacity-40">·</span>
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
                                      <span aria-hidden="true" className="opacity-40">·</span>
                                      <span className="text-emerald-400">{task.transferRate}</span>
                                    </>
                                  )}
                                  {task.eta && task.eta !== "00:00" && isDownloading && (
                                    <>
                                      <span aria-hidden="true" className="opacity-40">·</span>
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
                            className={`text-[12px] font-semibold tabular-nums mr-1 ${
                              isCompleted
                                ? "text-emerald-400"
                                : isPaused
                                ? "text-amber-400"
                                : isError
                                ? "text-rose-400"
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
                              className="w-9 h-9 rounded-[10px] bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 flex items-center justify-center cursor-pointer transition-colors"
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
                              className="w-9 h-9 rounded-[10px] bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 flex items-center justify-center cursor-pointer transition-colors"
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
                              className="w-9 h-9 rounded-[10px] bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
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
};

