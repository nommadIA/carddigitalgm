import type { IncomingMessage, ServerResponse } from "node:http";

const PUBLIC_FALLBACK_SUPABASE_URL = "https://hbvqfpqnuzvzcvhnickt.supabase.co";
const PUBLIC_FALLBACK_SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhidnFmcHFudXp2emN2aG5pY2t0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk5OTMxMTYsImV4cCI6MjA4NTU2OTExNn0.xftLYM7LyvJcLfN56G394hqdWJXF7-wCvc10yWVO8D8";

const FALLBACK_OG_IMAGE =
  "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/logo.png";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PublicDeliverySharePayload {
  budget_id: string;
  client_name: string;
  project_title: string;
  company_name: string;
  company_logo_url: string | null;
  brand_primary: string;
  delivery_card_url: string | null;
  delivery_headline: string;
  delivery_message: string;
  delivery_link: string;
}

export function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeHttpUrl(raw?: string | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function sanitizeHexColor(raw?: string | null): string {
  const s = String(raw || "").trim();
  return /^#[0-9a-f]{6}$/i.test(s) ? s : "#FE540B";
}

export function isSocialPreviewCrawler(userAgent: string): boolean {
  const ua = String(userAgent || "").toLowerCase();
  if (!ua) return false;
  return (
    ua.includes("whatsapp") ||
    ua.includes("telegrambot") ||
    ua.includes("facebookexternalhit") ||
    ua.includes("facebot") ||
    ua.includes("twitterbot") ||
    ua.includes("slackbot") ||
    ua.includes("discordbot") ||
    ua.includes("linkedinbot") ||
    ua.includes("applebot") ||
    ua.includes("skypeuripreview") ||
    ua.includes("viber") ||
    ua.includes("kakaotalk") ||
    ua.includes("googlebot") ||
    ua.includes("bingbot") ||
    ua.includes("bot") ||
    ua.includes("crawler") ||
    ua.includes("preview") ||
    ua.includes("curl")
  );
}

export async function fetchPublicDeliveryShareServer(
  budgetId: string
): Promise<PublicDeliverySharePayload | null> {
  if (!UUID_REGEX.test(budgetId)) return null;

  const supabaseUrl = String(
    process.env.SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      PUBLIC_FALLBACK_SUPABASE_URL
  )
    .trim()
    .replace(/\/+$/, "");

  const apiKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      PUBLIC_FALLBACK_SUPABASE_ANON_KEY
  ).trim();

  const headers: Record<string, string> = {
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    Accept: "application/json",
  };

  try {
    // 1. Consulta principal na tabela dedicada pública (budget_delivery_shares)
    const shareRes = await fetch(
      `${supabaseUrl}/rest/v1/budget_delivery_shares?budget_id=eq.${encodeURIComponent(
        budgetId
      )}&select=*&limit=1`,
      { headers }
    );

    if (shareRes.ok) {
      const rows = (await shareRes.json().catch(() => [])) as any[];
      if (Array.isArray(rows) && rows[0]) {
        const r = rows[0];
        return {
          budget_id: budgetId,
          client_name: String(r.client_name || "Cliente"),
          project_title: String(r.project_title || "Arquivos do Projeto"),
          company_name: String(r.company_name || "Agência & Design"),
          company_logo_url: sanitizeHttpUrl(r.company_logo_url) || null,
          brand_primary: sanitizeHexColor(r.brand_primary),
          delivery_card_url: sanitizeHttpUrl(r.delivery_card_url) || null,
          delivery_headline: String(
            r.delivery_headline || "Baixe seus arquivos no link abaixo"
          ),
          delivery_message: String(r.delivery_message || ""),
          delivery_link: sanitizeHttpUrl(r.delivery_link),
        };
      }
    }

    // 2. Fallback direto na tabela budgets (caso service role esteja ativo ou RLS permita)
    const budgetRes = await fetch(
      `${supabaseUrl}/rest/v1/budgets?id=eq.${encodeURIComponent(
        budgetId
      )}&select=id,tenant_id,client_name,title,delivery_link,delivery_card_url,delivery_message&limit=1`,
      { headers }
    );
    if (budgetRes.ok) {
      const rows = (await budgetRes.json().catch(() => [])) as any[];
      if (Array.isArray(rows) && rows[0] && rows[0].delivery_link) {
        const b = rows[0];
        let companyName = "Agência & Design";
        let companyLogo: string | null = null;
        let brandPrimary = "#FE540B";
        let cardUrl = sanitizeHttpUrl(b.delivery_card_url);
        let msg = String(b.delivery_message || "");

        if (b.tenant_id) {
          const setRes = await fetch(
            `${supabaseUrl}/rest/v1/app_settings?tenant_id=eq.${encodeURIComponent(
              String(b.tenant_id)
            )}&select=company_name,company_logo_url,brand_primary,delivery_card_url,delivery_custom_message,bio_config&limit=1`,
            { headers }
          ).catch(() => null);
          if (setRes && setRes.ok) {
            const sRows = (await setRes.json().catch(() => [])) as any[];
            const s = Array.isArray(sRows) ? sRows[0] : null;
            if (s) {
              companyName = String(s.company_name || companyName);
              companyLogo = sanitizeHttpUrl(s.company_logo_url) || null;
              brandPrimary = sanitizeHexColor(s.brand_primary);
              if (!cardUrl) {
                cardUrl = sanitizeHttpUrl(
                  s.delivery_card_url || s.bio_config?.agency_delivery_defaults?.cardUrl
                );
              }
              if (!msg) {
                msg = String(
                  s.delivery_custom_message ||
                    s.bio_config?.agency_delivery_defaults?.customMessage ||
                    ""
                );
              }
            }
          }
        }

        return {
          budget_id: budgetId,
          client_name: String(b.client_name || "Cliente"),
          project_title: String(b.title || "Arquivos do Projeto"),
          company_name: companyName,
          company_logo_url: companyLogo,
          brand_primary: brandPrimary,
          delivery_card_url: cardUrl || null,
          delivery_headline: "Baixe seus arquivos no link abaixo",
          delivery_message: msg,
          delivery_link: sanitizeHttpUrl(b.delivery_link),
        };
      }
    }
  } catch (err) {
    console.warn("[DeliveryShare] lookup warning:", (err as Error)?.message || err);
  }

  return null;
}

export function sanitizeMetaText(str: string, maxLen = 180): string {
  const collapsed = String(str || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (collapsed.length <= maxLen) return collapsed;
  return `${collapsed.slice(0, maxLen - 1).trimEnd()}…`;
}

export function renderDeliveryOgHtml(
  share: PublicDeliverySharePayload | null,
  canonicalUrl: string
): string {
  const company = sanitizeMetaText(share?.company_name || "Agência & Design", 60);
  const headline = sanitizeMetaText(
    share?.delivery_headline || "Baixe seus arquivos no link abaixo",
    90
  );
  const projectClean = sanitizeMetaText(share?.project_title || "", 60);
  const ogTitle = sanitizeMetaText(
    projectClean ? `${headline} · ${projectClean}` : headline,
    110
  );
  const rawBodyDesc = (share?.delivery_message || "").trim();
  const ogDesc = sanitizeMetaText(
    rawBodyDesc || `Arquivos finalizados por ${company}. Acesse para fazer o download.`,
    200
  );
  const ogImage = share?.delivery_card_url || share?.company_logo_url || FALLBACK_OG_IMAGE;
  const brand = share?.brand_primary || "#FE540B";
  const downloadUrl = share?.delivery_link || "";
  const safeCanonical = sanitizeHttpUrl(canonicalUrl);

  return `<!DOCTYPE html>
<html lang="pt-BR" class="dark" prefix="og: https://ogp.me/ns#">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(ogTitle)} | ${escapeHtml(company)}</title>
  <meta name="description" content="${escapeHtml(ogDesc)}" />
  ${safeCanonical ? `<link rel="canonical" href="${escapeHtml(safeCanonical)}" />` : ""}
  <link rel="image_src" href="${escapeHtml(ogImage)}" />

  <!-- Schema.org (WhatsApp Android / Google / Messaging Fallbacks) -->
  <meta itemprop="name" content="${escapeHtml(ogTitle)}" />
  <meta itemprop="description" content="${escapeHtml(ogDesc)}" />
  <meta itemprop="image" content="${escapeHtml(ogImage)}" />

  <!-- Open Graph (WhatsApp Web/Mobile, Telegram, Facebook, iMessage) -->
  <meta property="og:type" content="website" />
  <meta property="og:locale" content="pt_BR" />
  <meta property="og:site_name" content="${escapeHtml(company)}" />
  <meta property="og:title" content="${escapeHtml(ogTitle)}" />
  <meta property="og:description" content="${escapeHtml(ogDesc)}" />
  ${safeCanonical ? `<meta property="og:url" content="${escapeHtml(safeCanonical)}" />` : ""}
  <meta property="og:image" content="${escapeHtml(ogImage)}" />
  <meta property="og:image:secure_url" content="${escapeHtml(ogImage)}" />
  <meta property="og:image:type" content="image/jpeg" />
  <meta property="og:image:width" content="1080" />
  <meta property="og:image:height" content="1080" />
  <meta property="og:image:alt" content="${escapeHtml(ogTitle)}" />

  <!-- Twitter / Telegram Large Card -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(ogTitle)}" />
  <meta name="twitter:description" content="${escapeHtml(ogDesc)}" />
  <meta name="twitter:image" content="${escapeHtml(ogImage)}" />

  <meta name="theme-color" content="#09090B" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      background: radial-gradient(circle at top right, ${escapeHtml(brand)}24, transparent 48%), #09090B;
      color: #F4F4F6;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: rgba(20, 20, 24, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 26px;
      overflow: hidden;
      box-shadow: 0 28px 60px rgba(0, 0, 0, 0.58);
    }
    .cover-wrap {
      width: 100%;
      aspect-ratio: 1 / 1;
      background: #121216;
      overflow: hidden;
      position: relative;
    }
    .cover {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .body {
      padding: 22px 24px 24px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .top-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .brand {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: ${escapeHtml(brand)};
    }
    .client-tag {
      font-size: 12px;
      font-weight: 600;
      color: #94A3B8;
    }
    h1 {
      font-size: 21px;
      font-weight: 800;
      line-height: 1.25;
      color: #FFFFFF;
    }
    p {
      font-size: 14px;
      line-height: 1.55;
      color: #CBD5E1;
      white-space: pre-line;
    }
    .cta {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 50px;
      border-radius: 999px;
      background: ${escapeHtml(brand)};
      color: #FFFFFF;
      font-size: 14.5px;
      font-weight: 800;
      text-decoration: none;
      margin-top: 6px;
      box-shadow: 0 12px 28px -8px ${escapeHtml(brand)}99;
      transition: transform 0.15s ease, filter 0.15s ease;
    }
    .cta:hover { filter: brightness(1.08); }
    .cta:active { transform: scale(0.98); }
    .copy-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      height: 42px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #E2E8F0;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.15s ease;
    }
    .copy-btn:hover { background: rgba(255, 255, 255, 0.11); }
    .meta {
      font-size: 11.5px;
      color: #71717A;
      text-align: center;
      margin-top: 2px;
      word-break: break-all;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="cover-wrap">
      <img class="cover" src="${escapeHtml(ogImage)}" alt="${escapeHtml(ogTitle)}" />
    </div>
    <div class="body">
      <div class="top-meta">
        <div class="brand">${escapeHtml(company)}</div>
        ${share?.client_name ? `<div class="client-tag">Para: ${escapeHtml(share.client_name)}</div>` : ""}
      </div>
      <h1>${escapeHtml(headline)}</h1>
      <p>${escapeHtml(rawBodyDesc || ogDesc)}</p>
      ${
        downloadUrl
          ? `<a class="cta" href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener noreferrer">Baixar Arquivos Agora →</a>
             <button type="button" class="copy-btn" onclick="var b=this;navigator.clipboard&&navigator.clipboard.writeText(${escapeHtml(JSON.stringify(downloadUrl))}).then(function(){b.textContent='Link copiado!';setTimeout(function(){b.textContent='Copiar link de download';},2200);})">Copiar link de download</button>
             <div class="meta">${escapeHtml(downloadUrl)}</div>`
          : `<div class="meta">Link de entrega indisponível ou ainda não publicado.</div>`
      }
    </div>
  </main>
</body>
</html>`;
}

export function attachDeliveryShareMiddlewares(server: {
  middlewares: {
    use: (
      handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void
    ) => void;
  };
}) {
  server.middlewares.use(async (req, res, next) => {
    try {
      const rawUrl = req.url || "/";
      const parsed = new URL(rawUrl, `http://${req.headers.host || "localhost"}`);
      const pathname = parsed.pathname;

      // Health/Ping CORS para detecção automática do servidor público de OG
      if (pathname === "/api/delivery-share/ping") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Cache-Control", "public, max-age=60");
        res.end(JSON.stringify({ ok: true, og: true }));
        return;
      }

      // JSON API endpoint para a SPA ler de forma confiável também
      const apiMatch = pathname.match(/^\/api\/delivery-share\/([0-9a-f-]{36})$/i);
      if (apiMatch) {
        const share = await fetchPublicDeliveryShareServer(apiMatch[1]);
        res.statusCode = share ? 200 : 404;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Cache-Control", "no-cache");
        res.end(JSON.stringify(share ? { ok: true, data: share } : { ok: false, error: "Not found" }));
        return;
      }

      // Rota pública /entrega/:budgetId — sempre entrega HTML SSR com meta tags OG 1080×1080 completas
      // para garantir que nenhum crawler (WhatsApp Web/Mobile, Telegram, iMessage, etc.) seja ignorado
      const pageMatch = pathname.match(/^\/entrega\/([0-9a-f-]{36})\/?$/i);
      if (!pageMatch) {
        next();
        return;
      }

      const budgetId = pageMatch[1];
      const share = await fetchPublicDeliveryShareServer(budgetId);
      const proto = String(req.headers["x-forwarded-proto"] || "https").split(",")[0].trim();
      const host = String(req.headers["x-forwarded-host"] || req.headers.host || "localhost");
      const canonical = `${proto}://${host}/entrega/${budgetId}`;
      const html = renderDeliveryOgHtml(share, canonical);

      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("X-GM-Delivery-OG", "1");
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120");
      res.end(html);
      return;
    } catch (err) {
      console.warn("[DeliveryShare] middleware error:", (err as Error)?.message || err);
      next();
    }
  });
}
