/**
 * MDM Dynamic Segmented Download Engine (TypeScript adaptation of Mister Download Manager's
 * crates/engine/src/{planner.rs, state.rs, download.rs, naming.rs} — GPL-3.0 architecture).
 *
 * Features:
 * - Dynamic work-stealing segment bisection (idle workers split the largest remaining range in half)
 * - Persistent `.mdm.state.json` resume manifest with ETag / Last-Modified validation
 * - Real per-segment progress snapshots (`start`, `cursor`, `end`, `percentage`, `speed`, `status`)
 * - Exponential backoff retry on dropped segments + smart Referer fallback
 * - Strict SSRF validation via caller-supplied validator & path confinement
 */
import fs from "fs";
import path from "path";

export type MdmSegmentStatus = "connecting" | "downloading" | "retrying" | "complete";

export interface MdmSegmentSnapshot {
  id: number;
  start: number;
  cursor: number;
  end: number;
  percentage: number;
  speed: string;
  rangeText: string;
  status: MdmSegmentStatus;
}

export interface MdmSavedSegment {
  start: number;
  cursor: number;
  end: number;
}

interface MdmResumeManifest {
  url: string;
  totalSize: number;
  etag?: string;
  lastModified?: string;
  contentType?: string;
  segments: MdmSavedSegment[];
  updatedAt: number;
}

interface InternalSegment {
  id: number;
  start: number;
  cursor: number;
  reservedCursor: number;
  end: number; // exclusive byte offset [start, end)
  workerId: number | null;
  status: MdmSegmentStatus;
  gotSinceGiven: number;
  givenAt: number;
  heardAt: number;
  speedBps: number;
}

export interface MdmProgressUpdate {
  percentage: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBps: number;
  etaSeconds: number | null;
  activeConnections: number;
  segments: MdmSegmentSnapshot[];
  engineMode: "mdm-segmented" | "mdm-stream";
}

export interface MdmDownloadOptions {
  url: string;
  destPath: string;
  headers: Record<string, string>;
  connections?: number;
  signal?: AbortSignal;
  isPaused?: () => boolean;
  validateUrl: (u: string) => Promise<string>;
  onProgress?: (update: MdmProgressUpdate) => void;
}

export interface MdmDownloadResult {
  ok: boolean;
  contentType: string;
  totalBytes: number;
  suggestedFilename?: string;
  segments: MdmSegmentSnapshot[];
  engineMode: "mdm-segmented" | "mdm-stream";
  error?: string;
}

const MIN_SPLIT_BYTES = 512 * 1024; // 512 KiB minimum dynamic bisection size (MDM planner.rs)
const MAX_SEGMENTS = 32;
const RETRY_DELAYS_MS = [300, 800, 1800];

function formatBytesMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

function formatSpeedMb(bps: number): string {
  const mb = bps / (1024 * 1024);
  return `${Math.max(0, mb).toFixed(1)} MB/s`;
}

/**
 * RFC 5987 / RFC 6266 Content-Disposition filename parser (adapted from MDM naming.rs)
 */
export function parseContentDispositionFilename(headerVal?: string | null): string | undefined {
  if (!headerVal) return undefined;
  // 1. Extended RFC 5987: filename*=UTF-8''encoded%20name.mp4
  const extMatch = headerVal.match(/filename\*\s*=\s*(?:UTF-8|utf-8)?''([^;\r\n]+)/i);
  if (extMatch && extMatch[1]) {
    try {
      const decoded = decodeURIComponent(extMatch[1].trim().replace(/^["']|["']$/g, ""));
      if (decoded) return path.basename(decoded);
    } catch {}
  }
  // 2. Classic: filename="video.mp4" or filename=video.mp4
  const stdMatch = headerVal.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
  const raw = stdMatch?.[1] || stdMatch?.[2];
  if (raw) {
    const clean = raw.trim().replace(/^["']|["']$/g, "");
    if (clean) return path.basename(clean);
  }
  return undefined;
}

/**
 * Dynamic work-stealing segment planner (adapted from MDM crates/engine/src/planner.rs).
 * Half-open byte intervals `[start, end)` with cursor tracking `[start, cursor)`.
 */
class MdmSegmentPlanner {
  private readonly totalSize: number;
  private segments: InternalSegment[] = [];
  private nextSegId = 1;

  constructor(totalSize: number, initialConnections: number, restored?: MdmSavedSegment[]) {
    this.totalSize = totalSize;

    if (restored && restored.length > 0 && this.isValidRestored(restored)) {
      this.segments = restored.map((s) => {
        const cur = Math.min(s.end, Math.max(s.start, s.cursor));
        return {
          id: this.nextSegId++,
          start: s.start,
          cursor: cur,
          reservedCursor: cur,
          end: s.end,
          workerId: null,
          status: cur >= s.end ? "complete" : "connecting",
          gotSinceGiven: 0,
          givenAt: 0,
          heardAt: 0,
          speedBps: 0,
        };
      });
      return;
    }

    // Initial even split capped so every segment is at least MIN_SPLIT_BYTES
    const count = Math.max(
      1,
      Math.min(initialConnections, Math.floor(totalSize / MIN_SPLIT_BYTES) || 1)
    );
    const baseChunk = Math.floor(totalSize / count);
    let offset = 0;
    for (let i = 0; i < count; i++) {
      const end = i === count - 1 ? totalSize : offset + baseChunk;
      this.segments.push({
        id: this.nextSegId++,
        start: offset,
        cursor: offset,
        reservedCursor: offset,
        end,
        workerId: null,
        status: "connecting",
        gotSinceGiven: 0,
        givenAt: 0,
        heardAt: 0,
        speedBps: 0,
      });
      offset = end;
    }
  }

  private isValidRestored(saved: MdmSavedSegment[]): boolean {
    if (saved.length === 0 || saved.length > MAX_SEGMENTS) return false;
    let covered = 0;
    const sorted = [...saved].sort((a, b) => a.start - b.start);
    for (const s of sorted) {
      if (s.start < 0 || s.end > this.totalSize || s.start > s.end) return false;
      if (s.start !== covered) return false;
      covered = s.end;
    }
    return covered === this.totalSize;
  }

  /**
   * Assign an unclaimed segment to `workerId`, or dynamically bisect the largest active
   * segment's remaining range in half (work-stealing, like MDM planner.rs).
   */
  assign(workerId: number): InternalSegment | null {
    const now = Date.now();

    // 1. Prefer an existing unclaimed incomplete segment (largest remaining first)
    const unclaimed = this.segments
      .filter((s) => s.workerId === null && s.cursor < s.end)
      .sort((a, b) => (b.end - b.cursor) - (a.end - a.cursor));

    if (unclaimed.length > 0) {
      const seg = unclaimed[0];
      seg.workerId = workerId;
      seg.status = "connecting";
      seg.givenAt = now;
      seg.heardAt = now;
      seg.gotSinceGiven = 0;
      seg.speedBps = 0;
      return seg;
    }

    // 2. Dynamic bisection: steal the back half of the segment with the most remaining bytes
    if (this.segments.length >= MAX_SEGMENTS) return null;

    let donor: InternalSegment | null = null;
    let maxRemaining = 0;
    for (const s of this.segments) {
      const base = Math.max(s.cursor, s.reservedCursor);
      const rem = s.end - base;
      if (rem >= MIN_SPLIT_BYTES * 2 && rem > maxRemaining) {
        maxRemaining = rem;
        donor = s;
      }
    }

    if (!donor) return null;

    const donorBase = Math.max(donor.cursor, donor.reservedCursor);
    const splitPoint = donorBase + Math.floor((donor.end - donorBase) / 2);
    if (splitPoint <= donorBase || donor.end - splitPoint < MIN_SPLIT_BYTES) {
      return null;
    }

    const stolenEnd = donor.end;
    donor.end = splitPoint;

    const newSeg: InternalSegment = {
      id: this.nextSegId++,
      start: splitPoint,
      cursor: splitPoint,
      reservedCursor: splitPoint,
      end: stolenEnd,
      workerId,
      status: "connecting",
      gotSinceGiven: 0,
      givenAt: now,
      heardAt: now,
      speedBps: 0,
    };

    const donorIdx = this.segments.indexOf(donor);
    this.segments.splice(donorIdx + 1, 0, newSeg);
    return newSeg;
  }

  /**
   * Claim how many bytes of `chunkLen` this worker is allowed to write
   * (trimmed if another worker stole the back half of this segment) and reserve that range.
   */
  claimWriteLength(seg: InternalSegment, workerId: number, chunkLen: number): number {
    if (seg.workerId !== workerId) return 0;
    const allowed = Math.min(chunkLen, Math.max(0, seg.end - seg.cursor));
    seg.reservedCursor = seg.cursor + allowed;
    return allowed;
  }

  advance(seg: InternalSegment, bytesWritten: number) {
    const now = Date.now();
    seg.cursor = Math.min(seg.end, seg.cursor + bytesWritten);
    seg.reservedCursor = Math.max(seg.cursor, seg.reservedCursor);
    seg.gotSinceGiven += bytesWritten;
    seg.heardAt = now;
    const elapsedSec = Math.max(0.15, (now - seg.givenAt) / 1000);
    seg.speedBps = seg.gotSinceGiven / elapsedSec;
    seg.status = seg.cursor >= seg.end ? "complete" : "downloading";
    if (seg.cursor >= seg.end) {
      seg.workerId = null;
      seg.speedBps = 0;
    }
  }

  release(seg: InternalSegment, workerId: number, markRetrying = false) {
    if (seg.workerId !== workerId) return;
    seg.workerId = null;
    seg.reservedCursor = seg.cursor;
    seg.speedBps = 0;
    if (seg.cursor >= seg.end) {
      seg.status = "complete";
    } else {
      seg.status = markRetrying ? "retrying" : "connecting";
    }
  }

  isComplete(): boolean {
    return this.segments.every((s) => s.cursor >= s.end);
  }

  getDownloadedBytes(): number {
    return this.segments.reduce((acc, s) => acc + (s.cursor - s.start), 0);
  }

  getActiveConnections(): number {
    return this.segments.filter((s) => s.workerId !== null && s.cursor < s.end).length;
  }

  toSavedSegments(): MdmSavedSegment[] {
    return this.segments.map((s) => ({
      start: s.start,
      cursor: s.cursor,
      end: s.end,
    }));
  }

  toSnapshots(): MdmSegmentSnapshot[] {
    return this.segments.map((s) => {
      const span = Math.max(1, s.end - s.start);
      const done = Math.max(0, s.cursor - s.start);
      const pct = s.cursor >= s.end ? 100 : Math.min(99, Math.floor((done / span) * 100));
      return {
        id: s.id,
        start: s.start,
        cursor: s.cursor,
        end: s.end,
        percentage: pct,
        speed: s.status === "complete" ? "0.0 MB/s" : formatSpeedMb(s.speedBps),
        rangeText: `${formatBytesMb(s.start)} - ${formatBytesMb(s.end)}`,
        status: s.cursor >= s.end ? "complete" : s.status,
      };
    });
  }
}

function getStateFilePath(destPath: string): string {
  return `${destPath}.mdm.state.json`;
}

function loadResumeManifest(destPath: string, url: string, totalSize: number, etag?: string, lastModified?: string): MdmSavedSegment[] | undefined {
  try {
    const statePath = getStateFilePath(destPath);
    if (!fs.existsSync(statePath) || !fs.existsSync(destPath)) return undefined;
    const stat = fs.statSync(destPath);
    if (stat.size !== totalSize) return undefined;

    const parsed: MdmResumeManifest = JSON.parse(fs.readFileSync(statePath, "utf8"));
    if (parsed.url !== url || parsed.totalSize !== totalSize) return undefined;
    if (etag && parsed.etag && etag !== parsed.etag) return undefined;
    if (lastModified && parsed.lastModified && lastModified !== parsed.lastModified) return undefined;
    if (!Array.isArray(parsed.segments) || parsed.segments.length === 0) return undefined;
    return parsed.segments;
  } catch {
    return undefined;
  }
}

function saveResumeManifest(destPath: string, manifest: MdmResumeManifest) {
  try {
    const statePath = getStateFilePath(destPath);
    const tmpPath = `${statePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(manifest), "utf8");
    fs.renameSync(tmpPath, statePath);
  } catch {}
}

function cleanupResumeManifest(destPath: string) {
  try {
    const statePath = getStateFilePath(destPath);
    if (fs.existsSync(statePath)) fs.unlinkSync(statePath);
  } catch {}
}

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        resolve();
      },
      { once: true }
    );
  });
}

async function fetchWithRefererFallback(
  url: string,
  init: RequestInit,
  headers: Record<string, string>
): Promise<Response> {
  let res = await fetch(url, { ...init, headers, redirect: "follow" });
  if ((res.status === 403 || res.status === 401) && headers.Referer) {
    const noRef = { ...headers };
    delete noRef.Referer;
    res = await fetch(url, { ...init, headers: noRef, redirect: "follow" });
  }
  return res;
}

/**
 * Executes a full MDM-style download:
 * 1. Probes URL (`HEAD`, falling back to `Range: bytes=0-0`) to learn Content-Length, Accept-Ranges, ETag, Filename.
 * 2. If server supports HTTP Byte-Range and size >= 1 MiB, launches dynamic work-stealing parallel workers
 *    with persistent `.mdm.state.json` resume state & live per-segment progress callbacks.
 * 3. Otherwise falls back cleanly to a single resumable/continuous stream.
 */
export async function downloadWithMdmEngine(options: MdmDownloadOptions): Promise<MdmDownloadResult> {
  const {
    url,
    destPath,
    headers,
    signal,
    isPaused,
    validateUrl,
    onProgress,
  } = options;
  const maxConnections = Math.max(1, Math.min(16, Math.round(options.connections || 8)));

  await validateUrl(url);

  // 1. Probe target metadata (HEAD first, then lightweight bytes=0-0 probe if HEAD lacks Range/Length)
  let totalSize = 0;
  let supportsRanges = false;
  let contentType = "";
  let etag: string | undefined;
  let lastModified: string | undefined;
  let suggestedFilename: string | undefined;

  try {
    const headRes = await fetchWithRefererFallback(
      url,
      { method: "HEAD", signal: AbortSignal.timeout(5000) },
      headers
    );
    if (headRes.ok) {
      contentType = (headRes.headers.get("content-type") || "").toLowerCase();
      totalSize = parseInt(headRes.headers.get("content-length") || "0", 10) || 0;
      supportsRanges = (headRes.headers.get("accept-ranges") || "").toLowerCase() === "bytes";
      etag = headRes.headers.get("etag") || undefined;
      lastModified = headRes.headers.get("last-modified") || undefined;
      suggestedFilename = parseContentDispositionFilename(headRes.headers.get("content-disposition"));
    }
  } catch {}

  if (!supportsRanges && (!totalSize || totalSize >= 1024 * 1024)) {
    try {
      const probeRes = await fetchWithRefererFallback(
        url,
        { method: "GET", signal: AbortSignal.timeout(5000) },
        { ...headers, Range: "bytes=0-0" }
      );
      if (probeRes.status === 206) {
        supportsRanges = true;
        contentType = (probeRes.headers.get("content-type") || contentType).toLowerCase();
        etag = probeRes.headers.get("etag") || etag;
        lastModified = probeRes.headers.get("last-modified") || lastModified;
        suggestedFilename =
          suggestedFilename || parseContentDispositionFilename(probeRes.headers.get("content-disposition"));
        const cr = probeRes.headers.get("content-range") || "";
        const m = cr.match(/\/(\d+)$/);
        if (m) totalSize = parseInt(m[1], 10) || totalSize;
      }
      try {
        await probeRes.body?.cancel();
      } catch {}
    } catch {}
  }

  // 2. Segmented Dynamic Work-Stealing Path (MDM Engine)
  const canSegment =
    supportsRanges &&
    maxConnections > 1 &&
    totalSize >= 1024 * 1024 &&
    !contentType.includes("text/html") &&
    !contentType.includes("application/json");

  if (canSegment) {
    const restored = loadResumeManifest(destPath, url, totalSize, etag, lastModified);
    const planner = new MdmSegmentPlanner(totalSize, maxConnections, restored);

    // Open file preserving existing bytes if resuming, else preallocate
    const fileFlags = restored ? "r+" : "w+";
    const fh = await fs.promises.open(destPath, fileFlags);
    if (!restored) {
      await fh.truncate(totalSize);
    }

    const internalAbort = new AbortController();
    const onExternalAbort = () => internalAbort.abort();
    signal?.addEventListener("abort", onExternalAbort, { once: true });

    let lastReportAt = Date.now();
    let lastReportedBytes = planner.getDownloadedBytes();
    let lastStateSaveAt = Date.now();
    let smoothedSpeedBps = 0;
    let fatalError = "";

    const emitProgress = (force = false) => {
      if (!onProgress) return;
      const now = Date.now();
      const dt = (now - lastReportAt) / 1000;
      if (!force && dt < 0.18) return;

      const downloaded = planner.getDownloadedBytes();
      const instantBps = dt > 0.05 ? Math.max(0, (downloaded - lastReportedBytes) / dt) : smoothedSpeedBps;
      smoothedSpeedBps = smoothedSpeedBps > 0 ? smoothedSpeedBps * 0.55 + instantBps * 0.45 : instantBps;
      lastReportAt = now;
      lastReportedBytes = downloaded;

      const remaining = Math.max(0, totalSize - downloaded);
      const etaSeconds =
        smoothedSpeedBps > 1024 ? Math.ceil(remaining / smoothedSpeedBps) : null;
      const pct = Math.min(98, Math.floor((downloaded / totalSize) * 98));

      onProgress({
        percentage: pct,
        downloadedBytes: downloaded,
        totalBytes: totalSize,
        speedBps: smoothedSpeedBps,
        etaSeconds,
        activeConnections: planner.getActiveConnections(),
        segments: planner.toSnapshots(),
        engineMode: "mdm-segmented",
      });

      // Persist resume state every 1.2s (like MDM FLUSH_EVERY)
      if (now - lastStateSaveAt >= 1200) {
        lastStateSaveAt = now;
        saveResumeManifest(destPath, {
          url,
          totalSize,
          etag,
          lastModified,
          contentType,
          segments: planner.toSavedSegments(),
          updatedAt: now,
        });
      }
    };

    const runWorker = async (workerId: number) => {
      while (!internalAbort.signal.aborted && !isPaused?.()) {
        const seg = planner.assign(workerId);
        if (!seg) return;

        let success = false;
        for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
          if (internalAbort.signal.aborted || isPaused?.()) {
            planner.release(seg, workerId, false);
            return;
          }

          const reqFrom = seg.cursor;
          const reqTo = seg.end - 1;
          if (reqFrom > reqTo) {
            success = true;
            break;
          }

          try {
            const segRes = await fetchWithRefererFallback(
              url,
              { method: "GET", signal: internalAbort.signal },
              { ...headers, Range: `bytes=${reqFrom}-${reqTo}` }
            );

            if (segRes.status !== 206 && segRes.status !== 200) {
              if (segRes.status === 416) {
                success = true;
                break;
              }
              throw new Error(`HTTP ${segRes.status}`);
            }
            if (!segRes.body) throw new Error("Empty body");

            const segCt = (segRes.headers.get("content-type") || "").toLowerCase();
            if (segCt.includes("text/html") || segCt.includes("application/json")) {
              throw new Error("Unexpected HTML/JSON segment");
            }

            // If server ignored Range (200 OK instead of 206), abort segmented mode to fallback cleanly
            if (segRes.status === 200 && reqFrom > 0) {
              try {
                await segRes.body.cancel();
              } catch {}
              throw new Error("RANGE_IGNORED");
            }

            const reader = segRes.body.getReader();
            while (true) {
              if (internalAbort.signal.aborted || isPaused?.()) {
                try {
                  await reader.cancel();
                } catch {}
                planner.release(seg, workerId, false);
                return;
              }

              const { done, value } = await reader.read();
              if (done) break;
              if (!value || value.length === 0) continue;

              const allowed = planner.claimWriteLength(seg, workerId, value.length);
              if (allowed <= 0) {
                // Segment end shrank because another worker stole the tail — stop reading this socket!
                try {
                  await reader.cancel();
                } catch {}
                break;
              }

              await fh.write(value, 0, allowed, seg.cursor);
              planner.advance(seg, allowed);
              emitProgress(false);

              if (seg.cursor >= seg.end) {
                try {
                  await reader.cancel();
                } catch {}
                break;
              }
            }

            if (seg.cursor >= seg.end) {
              success = true;
              break;
            }
          } catch (err: any) {
            if (internalAbort.signal.aborted || isPaused?.()) {
              planner.release(seg, workerId, false);
              return;
            }
            if (err?.message === "RANGE_IGNORED") {
              fatalError = "RANGE_IGNORED";
              internalAbort.abort();
              planner.release(seg, workerId, false);
              return;
            }
            if (attempt < RETRY_DELAYS_MS.length) {
              seg.status = "retrying";
              emitProgress(true);
              await sleepMs(RETRY_DELAYS_MS[attempt], internalAbort.signal);
            }
          }
        }

        if (!success) {
          planner.release(seg, workerId, true);
          fatalError = "Falha em segmento paralelo após retentativas";
          internalAbort.abort();
          return;
        }
      }
    };

    try {
      emitProgress(true);
      const workers = Array.from({ length: maxConnections }, (_, i) => runWorker(i + 1));
      await Promise.all(workers);

      if (isPaused?.() || signal?.aborted) {
        saveResumeManifest(destPath, {
          url,
          totalSize,
          etag,
          lastModified,
          contentType,
          segments: planner.toSavedSegments(),
          updatedAt: Date.now(),
        });
        await fh.close().catch(() => {});
        return {
          ok: false,
          contentType,
          totalBytes: planner.getDownloadedBytes(),
          suggestedFilename,
          segments: planner.toSnapshots(),
          engineMode: "mdm-segmented",
          error: "Pausado",
        };
      }

      await fh.close();

      if (planner.isComplete()) {
        cleanupResumeManifest(destPath);
        const stat = fs.statSync(destPath);
        emitProgress(true);
        return {
          ok: true,
          contentType,
          totalBytes: stat.size,
          suggestedFilename,
          segments: planner.toSnapshots(),
          engineMode: "mdm-segmented",
        };
      }
    } catch {
      internalAbort.abort();
      await fh.close().catch(() => {});
    } finally {
      signal?.removeEventListener("abort", onExternalAbort);
    }

    // If paused during catch, preserve resume state
    if (isPaused?.() || signal?.aborted) {
      return {
        ok: false,
        contentType,
        totalBytes: planner.getDownloadedBytes(),
        suggestedFilename,
        segments: planner.toSnapshots(),
        engineMode: "mdm-segmented",
        error: "Pausado",
      };
    }

    // If RANGE_IGNORED or transient segmented failure, fall through cleanly to single-stream download below
    if (fatalError) {
      cleanupResumeManifest(destPath);
    }
  }

  // 3. Single-Stream Fallback (MDM probe/continuous download)
  try {
    const res = await fetchWithRefererFallback(
      url,
      { method: "GET", signal },
      headers
    );
    if (!res.ok || !res.body) {
      return {
        ok: false,
        contentType: "",
        totalBytes: 0,
        segments: [],
        engineMode: "mdm-stream",
        error: `HTTP ${res.status}`,
      };
    }

    const ct = (res.headers.get("content-type") || contentType || "").toLowerCase();
    const len = parseInt(res.headers.get("content-length") || "0", 10) || totalSize;
    suggestedFilename =
      suggestedFilename || parseContentDispositionFilename(res.headers.get("content-disposition"));

    const writeStream = fs.createWriteStream(destPath);
    const reader = res.body.getReader();

    let received = 0;
    let lastReportAt = Date.now();
    let lastBytes = 0;
    let smoothedBps = 0;

    while (true) {
      if (isPaused?.() || signal?.aborted) {
        try {
          await reader.cancel();
        } catch {}
        writeStream.close();
        return {
          ok: false,
          contentType: ct,
          totalBytes: received,
          suggestedFilename,
          segments: [],
          engineMode: "mdm-stream",
          error: "Pausado",
        };
      }

      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.length > 0) {
        writeStream.write(value);
        received += value.length;
      }

      if (onProgress) {
        const now = Date.now();
        const dt = (now - lastReportAt) / 1000;
        if (dt >= 0.2) {
          const bps = (received - lastBytes) / dt;
          smoothedBps = smoothedBps > 0 ? smoothedBps * 0.55 + bps * 0.45 : bps;
          lastReportAt = now;
          lastBytes = received;

          const pct = len > 0 ? Math.min(97, Math.floor((received / len) * 97)) : 45;
          const etaSeconds =
            len > 0 && smoothedBps > 1024 ? Math.ceil(Math.max(0, len - received) / smoothedBps) : null;

          onProgress({
            percentage: pct,
            downloadedBytes: received,
            totalBytes: len || received,
            speedBps: smoothedBps,
            etaSeconds,
            activeConnections: 1,
            segments: [
              {
                id: 1,
                start: 0,
                cursor: received,
                end: len || received,
                percentage: pct,
                speed: formatSpeedMb(smoothedBps),
                rangeText: `0.0MB - ${formatBytesMb(len || received)}`,
                status: "downloading",
              },
            ],
            engineMode: "mdm-stream",
          });
        }
      }
    }

    await new Promise<void>((resolve, reject) => {
      writeStream.end(() => resolve());
      writeStream.on("error", reject);
    });

    const stat = fs.statSync(destPath);
    return {
      ok: stat.size > 0,
      contentType: ct,
      totalBytes: stat.size,
      suggestedFilename,
      segments: [
        {
          id: 1,
          start: 0,
          cursor: stat.size,
          end: stat.size,
          percentage: 100,
          speed: "0.0 MB/s",
          rangeText: `0.0MB - ${formatBytesMb(stat.size)}`,
          status: "complete",
        },
      ],
      engineMode: "mdm-stream",
    };
  } catch (err: any) {
    return {
      ok: false,
      contentType: "",
      totalBytes: 0,
      segments: [],
      engineMode: "mdm-stream",
      error: err?.message || "Erro no stream de download",
    };
  }
}
