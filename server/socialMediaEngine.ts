/**
 * Adaptador Node/Vite do Motor Dedicado de Redes Sociais (/api/media-social)
 */
import type { IncomingMessage, ServerResponse } from "http";
import {
  extractMediaEngine,
  isSafeExternalUrlSync,
  verifyMediaCaller,
} from "./mediaEngine.ts";
import {
  extractSocialMediaCore,
  type SocialEngineMode,
  type SocialExtractResponse,
  type SocialPlatform,
} from "./socialMediaCore.ts";

export type {
  SocialPlatform,
  SocialEngineMode,
  SocialExtractResponse,
} from "./socialMediaCore.ts";

export async function extractSocialMediaEngine(params: {
  platform: SocialPlatform;
  mode: SocialEngineMode;
  input: string;
}): Promise<SocialExtractResponse> {
  return extractSocialMediaCore(params, {
    extractBase: extractMediaEngine,
    isSafeUrl: isSafeExternalUrlSync,
  });
}

export async function handleSocialMediaExtractHttp(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ success: false, error: "Método não permitido." }));
    return;
  }

  const caller = await verifyMediaCaller(req);
  if (!caller) {
    res.statusCode = 401;
    res.end(
      JSON.stringify({
        success: false,
        error: "Faça login na sua conta para usar o Motor de Redes Sociais.",
      })
    );
    return;
  }

  let body = "";
  let bodyBytes = 0;
  let aborted = false;

  await new Promise<void>((resolve) => {
    req.on("data", (chunk: Buffer | string) => {
      if (aborted) return;
      bodyBytes += Buffer.byteLength(chunk);
      if (bodyBytes > 32 * 1024) {
        aborted = true;
        res.statusCode = 413;
        res.end(JSON.stringify({ success: false, error: "Payload muito grande." }));
        req.destroy();
        resolve();
        return;
      }
      body += chunk.toString();
    });
    req.on("end", () => resolve());
    req.on("error", () => resolve());
  });

  if (aborted) return;

  try {
    const parsed = JSON.parse(body || "{}");
    const platform = parsed?.platform as SocialPlatform;
    const mode = (parsed?.mode || "all") as SocialEngineMode;
    const input = String(parsed?.input || parsed?.url || "").trim();

    if (!["youtube", "instagram", "facebook", "tiktok"].includes(platform)) {
      res.statusCode = 400;
      res.end(JSON.stringify({ success: false, error: "Plataforma inválida." }));
      return;
    }

    const result = await extractSocialMediaEngine({ platform, mode, input });
    res.statusCode = result.success ? 200 : 422;
    res.end(JSON.stringify(result));
  } catch (err: any) {
    res.statusCode = 400;
    res.end(
      JSON.stringify({
        success: false,
        error: err?.message || "Erro ao processar requisição do Motor de Redes Sociais.",
      })
    );
  }
}
