import http, { type IncomingMessage, type ServerResponse } from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  extractMediaEngine,
  streamMediaDownload,
  proxyMediaThumbnail,
  handleCreateMediaJob,
  handleMediaJobStatus,
  handleMediaJobPause,
  handleMediaJobFile,
  handleMediaAuthStatus,
  handleMediaAuthCookies,
  ensureYtDlpBinary,
  verifyMediaCaller,
} from "./server/mediaEngine.ts";
import { handleSocialMediaExtractHttp } from "./server/socialMediaEngine.ts";
import { attachPushMiddlewares } from "./server/pushEngine.ts";
import { attachMercadoPagoMiddlewares } from "./server/mercadoPagoEngine.ts";
import { attachTrialAdminMiddlewares } from "./server/trialAdminEngine.ts";
import { attachDeliveryShareMiddlewares } from "./server/deliveryShareEngine.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, "dist");
const PORT = Number(process.env.PORT || 3000);

type MiddlewareFn = (req: IncomingMessage, res: ServerResponse, next: () => void) => void;
const registeredMiddlewares: Array<{ prefix: string; handler: MiddlewareFn }> = [];

// Adapter compatível com attachPushMiddlewares (interface Connect/Vite, 1 ou 2 argumentos)
const middlewareRegistry = {
  middlewares: {
    use(prefixOrHandler: string | MiddlewareFn, maybeHandler?: MiddlewareFn) {
      if (typeof prefixOrHandler === "function") {
        registeredMiddlewares.push({ prefix: "", handler: prefixOrHandler });
      } else if (typeof maybeHandler === "function") {
        registeredMiddlewares.push({ prefix: prefixOrHandler, handler: maybeHandler });
      }
    },
  },
};

attachPushMiddlewares(middlewareRegistry);
attachMercadoPagoMiddlewares(middlewareRegistry);
attachTrialAdminMiddlewares(middlewareRegistry);
attachDeliveryShareMiddlewares(middlewareRegistry);
void ensureYtDlpBinary().catch((err) => {
  console.warn("[MediaEngine] yt-dlp warmup warning:", (err as Error)?.message || err);
});

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

function setCorsHeaders(res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Range, Authorization");
  res.setHeader("Access-Control-Expose-Headers", "Content-Length, Content-Range, Content-Type");
}

function runRegisteredMiddlewares(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  onFallthrough: () => void
) {
  let idx = 0;
  const next = () => {
    while (idx < registeredMiddlewares.length) {
      const entry = registeredMiddlewares[idx++];
      if (!entry.prefix) {
        entry.handler(req, res, next);
        return;
      }
      if (pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`) || pathname.startsWith(`${entry.prefix}?`)) {
        const originalUrl = req.url || "/";
        const stripped = originalUrl.slice(entry.prefix.length) || "/";
        req.url = stripped;
        entry.handler(req, res, () => {
          req.url = originalUrl;
          next();
        });
        return;
      }
    }
    onFallthrough();
  };
  next();
}

async function handleMediaRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string
): Promise<boolean> {
  if (!pathname.startsWith("/api/media-")) return false;

  setCorsHeaders(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return true;
  }

  if (pathname === "/api/media-auth-status") {
    await handleMediaAuthStatus(req, res);
    return true;
  }

  if (pathname === "/api/media-auth-cookies") {
    if (req.method === "POST") {
      await handleMediaAuthCookies(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
    return true;
  }

  if (pathname === "/api/media-extract") {
    if (req.method !== "POST") {
      res.statusCode = 405;
      res.end("Method Not Allowed");
      return true;
    }
    const caller = await verifyMediaCaller(req);
    if (!caller) {
      res.statusCode = 401;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ success: false, error: "Faça login na sua conta para usar o Motor de Download." }));
      return true;
    }
    let body = "";
    let bodyBytes = 0;
    let aborted = false;
    req.on("data", (chunk) => {
      if (aborted) return;
      bodyBytes += Buffer.byteLength(chunk);
      if (bodyBytes > 64 * 1024) {
        aborted = true;
        res.statusCode = 413;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ success: false, error: "Payload muito grande." }));
        req.destroy();
        return;
      }
      body += chunk;
    });
    req.on("end", async () => {
      if (aborted) return;
      try {
        const { url } = JSON.parse(body || "{}");
        const result = await extractMediaEngine(url);
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(result));
      } catch (err: any) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ success: false, error: err?.message || "Erro na requisição" }));
      }
    });
    return true;
  }

  if (pathname === "/api/media-social") {
    await handleSocialMediaExtractHttp(req, res);
    return true;
  }

  if (pathname === "/api/media-download") {
    const caller = await verifyMediaCaller(req);
    if (!caller) {
      res.statusCode = 401;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ success: false, error: "Faça login na sua conta para baixar mídias." }));
      return true;
    }
    await streamMediaDownload(req, res);
    return true;
  }

  if (pathname === "/api/media-proxy") {
    await proxyMediaThumbnail(req, res);
    return true;
  }

  if (pathname === "/api/media-job-status") {
    await handleMediaJobStatus(req, res);
    return true;
  }

  if (pathname === "/api/media-job-pause") {
    if (req.method === "POST") {
      await handleMediaJobPause(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
    return true;
  }

  if (pathname === "/api/media-job-file") {
    await handleMediaJobFile(req, res);
    return true;
  }

  if (pathname === "/api/media-job") {
    if (req.method === "POST") {
      await handleCreateMediaJob(req, res);
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
    return true;
  }

  return false;
}

function serveStaticFile(req: IncomingMessage, res: ServerResponse, pathname: string) {
  const safePath = path.normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(DIST_DIR, safePath === "/" ? "index.html" : safePath);

  if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback
    filePath = path.join(DIST_DIR, "index.html");
  }

  if (!fs.existsSync(filePath)) {
    res.statusCode = 404;
    res.end("Build not found. Run npm run build first.");
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";
  res.setHeader("Content-Type", contentType);

  if (
    pathname === "/" ||
    pathname.endsWith(".html") ||
    pathname === "/sw.js" ||
    pathname === "/firebase-messaging-sw.js" ||
    pathname === "/manifest.json"
  ) {
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    if (pathname === "/sw.js" || pathname === "/firebase-messaging-sw.js") {
      res.setHeader("Service-Worker-Allowed", "/");
    }
  } else if (pathname.startsWith("/assets/")) {
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  }

  res.statusCode = 200;
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const parsed = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = parsed.pathname;

    if (pathname === "/api/health") {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true, mediaEngine: true, pushEngine: true, mercadoPago: true }));
      return;
    }

    const handledMedia = await handleMediaRoutes(req, res, pathname);
    if (handledMedia) return;

    runRegisteredMiddlewares(req, res, pathname, () => {
      serveStaticFile(req, res, pathname);
    });
  } catch (err: any) {
    console.error("[Server] Request error:", err?.message || err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Internal Server Error" }));
    }
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[CardDigital GM] Production server running on http://0.0.0.0:${PORT}`);
});
