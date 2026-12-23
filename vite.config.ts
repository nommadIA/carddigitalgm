import path from "path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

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
} from "./server/mediaEngine";
import { handleSocialMediaExtractHttp } from "./server/socialMediaEngine";
import { attachPushMiddlewares } from "./server/pushEngine";
import { attachMercadoPagoMiddlewares } from "./server/mercadoPagoEngine";
import { attachDeliveryShareMiddlewares } from "./server/deliveryShareEngine";

function attachMediaMiddlewares(server: any) {
  attachPushMiddlewares(server);
  attachMercadoPagoMiddlewares(server);
  attachDeliveryShareMiddlewares(server);
  void ensureYtDlpBinary().catch(() => {});

  server.middlewares.use("/api/media-auth-status", async (req: any, res: any) => {
    await handleMediaAuthStatus(req, res);
  });

  server.middlewares.use("/api/media-auth-cookies", async (req: any, res: any) => {
    if (req.method === "POST") {
      await handleMediaAuthCookies(req, res);
    } else if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.end();
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/media-extract", async (req: any, res: any) => {
    if (req.method === "POST") {
      const caller = await verifyMediaCaller(req);
      if (!caller) {
        res.statusCode = 401;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ success: false, error: "Faça login na sua conta para usar o Motor de Download." }));
        return;
      }
      let body = "";
      let bodyBytes = 0;
      let aborted = false;
      req.on("data", (chunk: any) => {
        if (aborted) return;
        bodyBytes += Buffer.byteLength(chunk);
        if (bodyBytes > 64 * 1024) {
          aborted = true;
          res.statusCode = 413;
          res.setHeader("Content-Type", "application/json");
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
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Access-Control-Allow-Origin", "*");
          res.end(JSON.stringify(result));
        } catch (err: any) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ success: false, error: err?.message || "Erro na requisição" }));
        }
      });
    } else if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.end();
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/media-social", async (req: any, res: any) => {
    if (req.method === "POST") {
      await handleSocialMediaExtractHttp(req, res);
    } else if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.end();
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/media-download", async (req: any, res: any) => {
    const caller = await verifyMediaCaller(req);
    if (!caller) {
      res.statusCode = 401;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ success: false, error: "Faça login na sua conta para baixar mídias." }));
      return;
    }
    await streamMediaDownload(req, res);
  });

  server.middlewares.use("/api/media-proxy", async (req: any, res: any) => {
    await proxyMediaThumbnail(req, res);
  });

  server.middlewares.use("/api/media-job-status", async (req: any, res: any) => {
    await handleMediaJobStatus(req, res);
  });

  server.middlewares.use("/api/media-job-pause", async (req: any, res: any) => {
    if (req.method === "POST") {
      await handleMediaJobPause(req, res);
    } else if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.end();
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });

  server.middlewares.use("/api/media-job-file", async (req: any, res: any) => {
    await handleMediaJobFile(req, res);
  });

  server.middlewares.use("/api/media-job", async (req: any, res: any) => {
    if (req.method === "POST") {
      await handleCreateMediaJob(req, res);
    } else if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
      res.end();
    } else {
      res.statusCode = 405;
      res.end("Method Not Allowed");
    }
  });
}

function idmMediaDownloaderPlugin() {
  return {
    name: "idm-media-downloader",
    configureServer(server: any) {
      attachMediaMiddlewares(server);
    },
    configurePreviewServer(server: any) {
      attachMediaMiddlewares(server);
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  for (const key of [
    "VITE_SUPABASE_URL",
    "VITE_SUPABASE_ANON_KEY",
    "SUPABASE_URL",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "MERCADOPAGO_ACCESS_TOKEN",
    "MERCADOPAGO_WEBHOOK_SECRET",
    "APP_URL",
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
  ]) {
    if (!process.env[key] && env[key]) {
      process.env[key] = env[key];
    }
  }

  const geminiKey = env.VITE_GEMINI_API_KEY || env.GEMINI_API_KEY || "";

  return {
    base: "/",
    server: {
      host: true,
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      hmr: false,
      watch: {
        ignored: ["**/bin/**", "**/.aistudio/**", "**/*.traineddata", "**/*.sql", "**/*.txt"],
      },
    },
    optimizeDeps: {
      entries: ["index.html"],
    },
    plugins: [react(), tailwindcss(), idmMediaDownloaderPlugin()],
    resolve: {
      alias: {
        "@": path.resolve("."),
      },
    },
    esbuild: {
      legalComments: "none",
    },
    build: {
      target: ["es2020", "safari15"],
      minify: "esbuild",
      cssMinify: true,
      cssCodeSplit: true,
      rollupOptions: {
        output: {
          manualChunks: {
            "vendor-react": ["react", "react-dom", "react-router-dom"],
            "vendor-motion": ["framer-motion", "motion"],
            "vendor-icons": ["lucide-react"],
            "vendor-supabase": ["@supabase/supabase-js"],
            "vendor-firebase": ["firebase/app", "firebase/auth", "firebase/messaging"],
            "vendor-charts": ["recharts"],
            "vendor-pdf": ["jspdf", "pdf-lib", "html2canvas"],
          },
        },
      },
    },
  };
});
