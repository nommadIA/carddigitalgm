/**
 * Armazenamento Privado por Conta de Usuário — Motor de Download (CardDigital GM)
 *
 * - Isola 100% os dados (filas, links, histórico, qualidades e conexões MDM) por userId.
 * - NUNCA apaga os registros ao sair da conta em qualquer aparelho: os registros permanecem
 *   salvos permanentemente na conta (localStorage isolado por usuário + Supabase RLS) e só
 *   são removidos quando o próprio usuário apagar manualmente.
 */
import { supabase } from "./supabase";
import type { BatchDownloadTask } from "./mediaExtractor";

export type MediaSectionKey = "video" | "audio" | "image";

export interface PrivateMediaState {
  queues: Record<MediaSectionKey, BatchDownloadTask[]>;
  urls: Record<MediaSectionKey, string[]>;
  qualities: Record<MediaSectionKey, string>;
  mdmConnections: number;
  updatedAt?: string;
}

const CONNECTION_PRESETS = [4, 8, 12, 16] as const;
const VALID_QUALITIES: Record<MediaSectionKey, string[]> = {
  video: ["best", "4k", "1080p", "720p", "480p"],
  audio: ["320k", "256k", "192k", "128k"],
  image: ["8k", "4k", "1080p", "png"],
};

const MAX_TASKS_PER_SECTION = 100;

const LEGACY_QUEUE_KEY = "gm_batch_downloads_queue_v2";
const LEGACY_SECTION_QUEUE_KEYS: Record<MediaSectionKey, string> = {
  video: "gm_downloads_queue_video_v3",
  audio: "gm_downloads_queue_audio_v3",
  image: "gm_downloads_queue_image_v3",
};
const LEGACY_SECTION_URLS_KEYS: Record<MediaSectionKey, string> = {
  video: "gm_downloads_urls_video_v1",
  audio: "gm_downloads_urls_audio_v1",
  image: "gm_downloads_urls_image_v1",
};
const LEGACY_SECTION_QUALITY_KEYS: Record<MediaSectionKey, string> = {
  video: "gm_downloads_quality_video_v1",
  audio: "gm_downloads_quality_audio_v1",
  image: "gm_downloads_quality_image_v1",
};
const LEGACY_CONNECTIONS_KEY = "gm_downloads_mdm_connections_v1";

const ALL_LEGACY_KEYS = [
  LEGACY_QUEUE_KEY,
  ...Object.values(LEGACY_SECTION_QUEUE_KEYS),
  ...Object.values(LEGACY_SECTION_URLS_KEYS),
  ...Object.values(LEGACY_SECTION_QUALITY_KEYS),
  LEGACY_CONNECTIONS_KEY,
];

export function createEmptyMediaState(): PrivateMediaState {
  return {
    queues: { video: [], audio: [], image: [] },
    urls: { video: [""], audio: [""], image: [""] },
    qualities: { video: "best", audio: "320k", image: "8k" },
    mdmConnections: 8,
  };
}

function getScopedStorageKey(userScopeId: string): string {
  const safeScope = userScopeId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 80);
  return `gm_private_media_state_v4_${safeScope}`;
}

export function sanitizeQueueItems(items: unknown): BatchDownloadTask[] {
  if (!Array.isArray(items)) return [];
  return (items as BatchDownloadTask[])
    .filter((item) => item && typeof item === "object" && typeof item.id === "string")
    .slice(0, MAX_TASKS_PER_SECTION)
    .map((item) =>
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

export function countStateTasks(state: PrivateMediaState): number {
  return (
    (state.queues.video?.length || 0) +
    (state.queues.audio?.length || 0) +
    (state.queues.image?.length || 0)
  );
}

/**
 * Remove campos transitórios pesados antes de persistir no Supabase/localStorage.
 */
function prepareStateForPersistence(state: PrivateMediaState): PrivateMediaState {
  const cleanQueue = (list: BatchDownloadTask[]): BatchDownloadTask[] =>
    (Array.isArray(list) ? list : [])
      .slice(0, MAX_TASKS_PER_SECTION)
      .map((item) => {
        const { segments, ...rest } = item;
        return {
          ...rest,
          segments: Array.isArray(segments) && segments.length > 0 ? segments.slice(0, 16) : undefined,
        };
      });

  const cleanUrls = (list: string[]): string[] => {
    const arr = Array.isArray(list)
      ? list.map((v) => String(v ?? "").slice(0, 2048)).slice(0, 30)
      : [""];
    return arr.length > 0 ? arr : [""];
  };

  return {
    queues: {
      video: cleanQueue(state.queues.video),
      audio: cleanQueue(state.queues.audio),
      image: cleanQueue(state.queues.image),
    },
    urls: {
      video: cleanUrls(state.urls.video),
      audio: cleanUrls(state.urls.audio),
      image: cleanUrls(state.urls.image),
    },
    qualities: {
      video: VALID_QUALITIES.video.includes(state.qualities.video) ? state.qualities.video : "best",
      audio: VALID_QUALITIES.audio.includes(state.qualities.audio) ? state.qualities.audio : "320k",
      image: VALID_QUALITIES.image.includes(state.qualities.image) ? state.qualities.image : "8k",
    },
    mdmConnections: CONNECTION_PRESETS.includes(state.mdmConnections as any)
      ? state.mdmConnections
      : 8,
    updatedAt: state.updatedAt || new Date().toISOString(),
  };
}

function normalizeRawState(raw: any): PrivateMediaState {
  const empty = createEmptyMediaState();
  if (!raw || typeof raw !== "object") return empty;

  const queues: Record<MediaSectionKey, BatchDownloadTask[]> = {
    video: sanitizeQueueItems(raw.queues?.video),
    audio: sanitizeQueueItems(raw.queues?.audio),
    image: sanitizeQueueItems(raw.queues?.image),
  };

  const urls: Record<MediaSectionKey, string[]> = {
    video:
      Array.isArray(raw.urls?.video) && raw.urls.video.length > 0
        ? raw.urls.video.map((v: any) => String(v ?? ""))
        : [""],
    audio:
      Array.isArray(raw.urls?.audio) && raw.urls.audio.length > 0
        ? raw.urls.audio.map((v: any) => String(v ?? ""))
        : [""],
    image:
      Array.isArray(raw.urls?.image) && raw.urls.image.length > 0
        ? raw.urls.image.map((v: any) => String(v ?? ""))
        : [""],
  };

  const qualities: Record<MediaSectionKey, string> = {
    video: VALID_QUALITIES.video.includes(raw.qualities?.video) ? raw.qualities.video : "best",
    audio: VALID_QUALITIES.audio.includes(raw.qualities?.audio) ? raw.qualities.audio : "320k",
    image: VALID_QUALITIES.image.includes(raw.qualities?.image) ? raw.qualities.image : "8k",
  };

  const rawConn = Number(raw.mdmConnections ?? raw.mdm_connections);
  const mdmConnections = CONNECTION_PRESETS.includes(rawConn as any) ? rawConn : 8;

  return {
    queues,
    urls,
    qualities,
    mdmConnections,
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : typeof raw.updated_at === "string"
        ? raw.updated_at
        : undefined,
  };
}

/**
 * Migra registros antigos (antes da separação por conta) uma única vez para a conta logada,
 * preservando integralmente os downloads já existentes sem apagá-los.
 */
function readAndMigrateLegacyState(userScopeId: string): PrivateMediaState | null {
  try {
    let foundAny = false;
    const state = createEmptyMediaState();

    (["video", "audio", "image"] as MediaSectionKey[]).forEach((sec) => {
      const qRaw = localStorage.getItem(LEGACY_SECTION_QUEUE_KEYS[sec]);
      if (qRaw) {
        const parsed = JSON.parse(qRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.queues[sec] = sanitizeQueueItems(parsed);
          foundAny = true;
        }
      }
      const uRaw = localStorage.getItem(LEGACY_SECTION_URLS_KEYS[sec]);
      if (uRaw) {
        const parsed = JSON.parse(uRaw);
        if (Array.isArray(parsed) && parsed.some((u) => String(u || "").trim() !== "")) {
          state.urls[sec] = parsed.map((v) => String(v ?? ""));
          foundAny = true;
        }
      }
      const qual = localStorage.getItem(LEGACY_SECTION_QUALITY_KEYS[sec]);
      if (qual && VALID_QUALITIES[sec].includes(qual)) {
        state.qualities[sec] = qual;
      }
    });

    if (countStateTasks(state) === 0) {
      const legacyAll = localStorage.getItem(LEGACY_QUEUE_KEY);
      if (legacyAll) {
        const parsed: BatchDownloadTask[] = JSON.parse(legacyAll);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const clean = sanitizeQueueItems(parsed);
          state.queues.video = clean.filter((t) => t.formatType === "video");
          state.queues.audio = clean.filter((t) => t.formatType === "audio");
          state.queues.image = clean.filter((t) => t.formatType === "image");
          foundAny = true;
        }
      }
    }

    const connRaw = parseInt(localStorage.getItem(LEGACY_CONNECTIONS_KEY) || "", 10);
    if (CONNECTION_PRESETS.includes(connRaw as any)) {
      state.mdmConnections = connRaw;
    }

    if (foundAny) {
      state.updatedAt = new Date().toISOString();
      savePrivateMediaStateLocal(userScopeId, state);
      for (const k of ALL_LEGACY_KEYS) {
        localStorage.removeItem(k);
      }
      return state;
    }
  } catch {}
  return null;
}

/**
 * Lê o estado privado do Motor de Download para um usuário específico do localStorage.
 * Os dados gravados no aparelho nunca são removidos ao fazer logout — permanecem intactos
 * para quando o mesmo usuário voltar a entrar na conta.
 */
export function loadPrivateMediaStateLocal(userScopeId?: string | null): PrivateMediaState {
  if (!userScopeId) return createEmptyMediaState();
  try {
    const key = getScopedStorageKey(userScopeId);
    const raw = localStorage.getItem(key);
    if (raw) {
      return normalizeRawState(JSON.parse(raw));
    }
    const migrated = readAndMigrateLegacyState(userScopeId);
    if (migrated) return migrated;
  } catch {}
  return createEmptyMediaState();
}

export function savePrivateMediaStateLocal(
  userScopeId: string | null | undefined,
  state: PrivateMediaState
): void {
  if (!userScopeId) return;
  try {
    const key = getScopedStorageKey(userScopeId);
    const prepared = prepareStateForPersistence(state);
    localStorage.setItem(key, JSON.stringify(prepared));
  } catch {}
}

/**
 * Resolve qual estado deve ser exibido ao abrir o app ou trocar de aparelho:
 * - Se não havia cache local salvo ainda (novo aparelho / novo login), sempre usa o da nuvem.
 * - Se houver ambos, respeita o mais recente (preservando exclusões manuais feitas em qualquer aparelho).
 */
export function resolveHydratedMediaState(
  localState: PrivateMediaState,
  cloudState: PrivateMediaState | null
): { state: PrivateMediaState; shouldPushLocalToCloud: boolean } {
  if (!cloudState) {
    return {
      state: localState,
      shouldPushLocalToCloud: countStateTasks(localState) > 0,
    };
  }

  const localTime = localState.updatedAt ? Date.parse(localState.updatedAt) : 0;
  const cloudTime = cloudState.updatedAt ? Date.parse(cloudState.updatedAt) : 0;

  if (!localTime) {
    // Primeiro acesso neste aparelho: nunca sobrescreve a nuvem com vazio
    return { state: cloudState, shouldPushLocalToCloud: false };
  }

  if (cloudTime >= localTime) {
    return { state: cloudState, shouldPushLocalToCloud: false };
  }

  return { state: localState, shouldPushLocalToCloud: true };
}

let cloudTableUnavailable = false;

/**
 * Busca os dados privados do Motor de Download salvos na conta do usuário no Supabase.
 */
export async function fetchPrivateMediaStateFromCloud(
  userId: string
): Promise<PrivateMediaState | null> {
  if (!userId || cloudTableUnavailable) return null;
  try {
    const { data, error } = await supabase
      .from("user_media_downloads")
      .select("queues, urls, qualities, mdm_connections, updated_at")
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      const msg = String(error.message || "").toLowerCase();
      if (
        msg.includes("does not exist") ||
        msg.includes("42p01") ||
        (error as any).code === "PGRST205"
      ) {
        cloudTableUnavailable = true;
      }
      return null;
    }

    if (!data) return null;
    return normalizeRawState(data);
  } catch {
    return null;
  }
}

/**
 * Salva os dados privados do Motor de Download diretamente na conta do usuário no Supabase.
 */
export async function savePrivateMediaStateToCloud(params: {
  userId: string;
  tenantId?: string | null;
  userEmail?: string | null;
  state: PrivateMediaState;
}): Promise<boolean> {
  if (!params.userId || cloudTableUnavailable) return false;
  try {
    const prepared = prepareStateForPersistence(params.state);
    const payload: Record<string, any> = {
      user_id: params.userId,
      user_email: String(params.userEmail || "").trim().toLowerCase(),
      queues: prepared.queues,
      urls: prepared.urls,
      qualities: prepared.qualities,
      mdm_connections: prepared.mdmConnections,
      updated_at: prepared.updatedAt || new Date().toISOString(),
    };
    if (params.tenantId && /^[0-9a-f-]{36}$/i.test(params.tenantId)) {
      payload.tenant_id = params.tenantId;
    }

    const { error } = await supabase
      .from("user_media_downloads")
      .upsert(payload, { onConflict: "user_id" });

    if (error) {
      const msg = String(error.message || "").toLowerCase();
      if (
        msg.includes("does not exist") ||
        msg.includes("42p01") ||
        (error as any).code === "PGRST205"
      ) {
        cloudTableUnavailable = true;
      }
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
