import { supabase } from "./supabase";
import {
  fetchSettingsSupabase,
  readSettingsLocal,
  upsertSettingsSupabase,
  type AppSettings,
} from "./settings";

export const DEFAULT_DELIVERY_HEADLINE = "Baixe seus arquivos no link abaixo";
export const DEFAULT_DELIVERY_CUSTOM_MESSAGE =
  "Seus arquivos finais em alta resolução estão prontos para download. Qualquer dúvida, estamos à disposição!";

export interface UserDeliveryDefaults {
  cardUrl: string;
  customMessage: string;
}

export interface BudgetDeliveryShareRecord {
  budget_id: string;
  tenant_id: string;
  client_name: string;
  project_title: string;
  company_name: string;
  company_logo_url: string | null;
  brand_primary: string;
  delivery_card_url: string | null;
  delivery_headline: string;
  delivery_message: string;
  delivery_link: string;
  updated_at?: string;
}

function getDefaultsLocalKey(tenantId: string): string {
  return `gm.agency_delivery_defaults.v1.${tenantId}`;
}

function getBudgetDeliveryLocalKey(budgetId: string): string {
  return `gm.budget_delivery.v1.${budgetId}`;
}

export function readBudgetDeliveryLocal(budgetId: string): {
  deliveryLink: string;
  deliveryCardUrl: string;
  deliveryMessage: string;
} | null {
  if (!budgetId || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(getBudgetDeliveryLocalKey(budgetId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      deliveryLink: String(parsed.deliveryLink || ""),
      deliveryCardUrl: String(parsed.deliveryCardUrl || ""),
      deliveryMessage: String(parsed.deliveryMessage || ""),
    };
  } catch {
    return null;
  }
}

export function writeBudgetDeliveryLocal(
  budgetId: string,
  payload: { deliveryLink: string; deliveryCardUrl: string; deliveryMessage: string }
): void {
  if (!budgetId || typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(getBudgetDeliveryLocalKey(budgetId), JSON.stringify(payload));
  } catch {}
}

export function readUserDeliveryDefaultsLocal(tenantId: string): UserDeliveryDefaults | null {
  if (!tenantId || typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(getDefaultsLocalKey(tenantId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      cardUrl: String(parsed.cardUrl || ""),
      customMessage: String(parsed.customMessage || ""),
    };
  } catch {
    return null;
  }
}

export async function loadUserDeliveryDefaults(
  tenantId: string
): Promise<UserDeliveryDefaults> {
  const local = readUserDeliveryDefaultsLocal(tenantId);
  try {
    const settings: (AppSettings & any) | null =
      (await fetchSettingsSupabase(tenantId)) || readSettingsLocal(tenantId);
    const bioDefaults = settings?.bio_config?.agency_delivery_defaults;
    const cardUrl = String(
      settings?.delivery_card_url ||
        bioDefaults?.cardUrl ||
        local?.cardUrl ||
        ""
    ).trim();
    const customMessage = String(
      settings?.delivery_custom_message ??
        bioDefaults?.customMessage ??
        local?.customMessage ??
        DEFAULT_DELIVERY_CUSTOM_MESSAGE
    );
    const result = { cardUrl, customMessage };
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(getDefaultsLocalKey(tenantId), JSON.stringify(result));
      }
    } catch {}
    return result;
  } catch {
    return {
      cardUrl: local?.cardUrl || "",
      customMessage: local?.customMessage || DEFAULT_DELIVERY_CUSTOM_MESSAGE,
    };
  }
}

export async function saveUserDeliveryDefaults(
  tenantId: string,
  defaults: UserDeliveryDefaults
): Promise<void> {
  const clean: UserDeliveryDefaults = {
    cardUrl: defaults.cardUrl.trim(),
    customMessage: defaults.customMessage.trim(),
  };

  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(getDefaultsLocalKey(tenantId), JSON.stringify(clean));
    }
  } catch {}

  const currentSettings =
    (await fetchSettingsSupabase(tenantId).catch(() => null)) ||
    readSettingsLocal(tenantId);
  const currentBio =
    currentSettings?.bio_config && typeof currentSettings.bio_config === "object"
      ? currentSettings.bio_config
      : {};

  // Persiste dentro de bio_config (funciona mesmo antes do SQL) e também tenta nas colunas dedicadas
  await upsertSettingsSupabase(tenantId, {
    bio_config: {
      ...currentBio,
      agency_delivery_defaults: clean,
    },
  });

  // Atualiza as colunas dedicadas de app_settings caso o SQL já tenha sido executado
  try {
    await supabase
      .from("app_settings")
      .update({
        delivery_card_url: clean.cardUrl || null,
        delivery_custom_message: clean.customMessage || null,
      })
      .eq("tenant_id", tenantId);
  } catch {
    // fallback silencioso caso a coluna ainda não tenha sido criada pelo SQL
  }
}

/**
 * Converte qualquer imagem enviada para o formato padronizado 1080×1080px (1:1)
 * em JPEG otimizado (< ~250KB) para garantir exibição instantânea no WhatsApp e Telegram.
 */
export async function normalizeImageTo1080Square(file: File): Promise<Blob> {
  const bitmapOrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Não foi possível ler a imagem selecionada."));
    };
    img.src = objectUrl;
  });

  const SIZE = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponível no navegador.");

  ctx.fillStyle = "#0B0B0C";
  ctx.fillRect(0, 0, SIZE, SIZE);

  const srcW = bitmapOrImg.naturalWidth || bitmapOrImg.width;
  const srcH = bitmapOrImg.naturalHeight || bitmapOrImg.height;
  const side = Math.min(srcW, srcH);
  const sx = Math.max(0, (srcW - side) / 2);
  const sy = Math.max(0, (srcH - side) / 2);

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmapOrImg, sx, sy, side, side, 0, 0, SIZE, SIZE);

  // WhatsApp exige og:image leve (< 250KB garante exibição em 100% dos celulares e WhatsApp Web)
  for (const quality of [0.85, 0.78, 0.7, 0.62]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );
    if (blob && (blob.size <= 220 * 1024 || quality === 0.62)) {
      return blob;
    }
  }

  throw new Error("Falha ao processar a imagem 1080×1080.");
}

/**
 * Gera um card 1080×1080px profissional pronto com a identidade do usuário
 * caso ele queira começar com um modelo rápido antes de subir uma arte própria.
 */
export async function generateBranded1080CardBlob(params: {
  companyName?: string | null;
  brandPrimary?: string | null;
  headline?: string;
}): Promise<Blob> {
  const SIZE = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D indisponível.");

  const primary = (params.brandPrimary || "#FE540B").trim();
  const company = (params.companyName || "AGÊNCIA & DESIGN").trim().toUpperCase();
  const headline = (params.headline || "SEUS ARQUIVOS ESTÃO PRONTOS").trim();

  // Fundo escuro elegante
  const bgGrad = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  bgGrad.addColorStop(0, "#0C0C0F");
  bgGrad.addColorStop(0.55, "#141419");
  bgGrad.addColorStop(1, "#09090B");
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Halo radial na cor da marca
  const glow = ctx.createRadialGradient(SIZE * 0.78, SIZE * 0.22, 40, SIZE * 0.78, SIZE * 0.22, 540);
  glow.addColorStop(0, `${primary}55`);
  glow.addColorStop(0.55, `${primary}18`);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SIZE, SIZE);

  const glow2 = ctx.createRadialGradient(SIZE * 0.2, SIZE * 0.85, 30, SIZE * 0.2, SIZE * 0.85, 480);
  glow2.addColorStop(0, `${primary}30`);
  glow2.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Moldura vidro interna
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 2;
  const pad = 56;
  ctx.beginPath();
  ctx.roundRect(pad, pad, SIZE - pad * 2, SIZE - pad * 2, 44);
  ctx.stroke();

  // Faixa superior com nome da empresa
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.roundRect(108, 120, 14, 48, 7);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 34px Inter, system-ui, sans-serif";
  ctx.fillText(company.slice(0, 28), 142, 156);

  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.font = "600 22px Inter, system-ui, sans-serif";
  ctx.fillText("ENTREGA OFICIAL DE ARQUIVOS", 108, 224);

  // Título central em destaque
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "900 74px Inter, system-ui, sans-serif";
  const words = headline.toUpperCase().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const test = current ? `${current} ${w}` : w;
    if (ctx.measureText(test).width > SIZE - 220 && current) {
      lines.push(current);
      current = w;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);

  let y = 430;
  for (const line of lines.slice(0, 4)) {
    ctx.fillText(line, 108, y);
    y += 92;
  }

  // Botão visual inferior simulando CTA
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.roundRect(108, SIZE - 250, 520, 96, 48);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "800 30px Inter, system-ui, sans-serif";
  ctx.fillText("BAIXAR ARQUIVOS NO LINK  →", 154, SIZE - 191);

  ctx.fillStyle = "rgba(255,255,255,0.48)";
  ctx.font = "600 22px Inter, system-ui, sans-serif";
  ctx.fillText("Arquivos finalizados em alta qualidade • 1080×1080", 108, SIZE - 102);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Erro ao gerar card 1080×1080."))),
      "image/jpeg",
      0.86
    );
  });
}

export async function uploadDeliveryCard1080(
  tenantId: string,
  fileOrBlob: File | Blob
): Promise<string> {
  const safeTenant = (tenantId || "shared").replace(/[^a-zA-Z0-9_-]/g, "");
  const filePath = `${safeTenant}/delivery-cards/card_1080_${Date.now()}.jpg`;

  const uploadBlob =
    fileOrBlob instanceof File
      ? await normalizeImageTo1080Square(fileOrBlob)
      : fileOrBlob;

  const { error } = await supabase.storage
    .from("tenant-assets")
    .upload(filePath, uploadBlob, {
      contentType: "image/jpeg",
      cacheControl: "31536000",
      upsert: true,
    });

  if (error) {
    throw new Error(error.message || "Não foi possível enviar o card 1080×1080.");
  }

  const { data } = supabase.storage.from("tenant-assets").getPublicUrl(filePath);
  if (!data?.publicUrl) {
    throw new Error("Não foi possível gerar a URL pública do card 1080×1080.");
  }
  return data.publicUrl;
}

const KNOWN_PUBLIC_APP_ORIGINS = [
  (import.meta as any)?.env?.VITE_PUBLIC_APP_URL,
  "https://carddigitalgmapp.netlify.app",
].filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u.trim()));

let cachedPublicOgOrigin: string | null | undefined = undefined;

export function isPrivatePreviewHost(hostname?: string): boolean {
  const h = (
    hostname ?? (typeof window !== "undefined" ? window.location.hostname : "")
  ).toLowerCase();
  if (!h) return true;
  return (
    h === "localhost" ||
    h === "127.0.0.1" ||
    h === "0.0.0.0" ||
    h.startsWith("ais-dev-") ||
    h.startsWith("ais-pre-")
  );
}

export function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /android|iphone|ipad|ipod/i.test(navigator.userAgent || "");
}

/**
 * Resolve uma origem HTTPS pública acessível pelos crawlers do WhatsApp e Telegram.
 * - Em produção (Netlify / domínio próprio): retorna imediatamente window.location.origin.
 * - Em ambiente privado (Google AI Studio ais-dev-* / localhost): verifica se o domínio de deploy
 *   já possui a rota /api/delivery-share/ping ativa; caso contrário retorna null para não inserir
 *   URL privada bloqueada na mensagem do WhatsApp.
 */
export async function resolvePublicDeliveryOrigin(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (!isPrivatePreviewHost(window.location.hostname)) {
    return window.location.origin;
  }

  if (cachedPublicOgOrigin !== undefined) {
    return cachedPublicOgOrigin;
  }

  for (const rawOrigin of KNOWN_PUBLIC_APP_ORIGINS) {
    const cleanOrigin = rawOrigin.trim().replace(/\/+$/, "");
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const res = await fetch(`${cleanOrigin}/api/delivery-share/ping`, {
        method: "GET",
        mode: "cors",
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json().catch(() => null);
        if (json && json.ok === true && json.og === true) {
          cachedPublicOgOrigin = cleanOrigin;
          return cleanOrigin;
        }
      }
    } catch {
      // Ainda não publicado neste domínio
    }
  }

  cachedPublicOgOrigin = null;
  return null;
}

export async function resolvePublicDeliveryUrl(budgetId?: string | null): Promise<string | null> {
  if (!budgetId) return null;
  const origin = await resolvePublicDeliveryOrigin();
  if (!origin) return null;
  return `${origin}/entrega/${budgetId}`;
}

export function getPublicDeliveryUrl(budgetId: string): string {
  if (typeof window === "undefined") return `/entrega/${budgetId}`;
  if (!isPrivatePreviewHost(window.location.hostname)) {
    return `${window.location.origin}/entrega/${budgetId}`;
  }
  if (cachedPublicOgOrigin) {
    return `${cachedPublicOgOrigin}/entrega/${budgetId}`;
  }
  return `${window.location.origin}/entrega/${budgetId}`;
}

export function normalizeExternalDownloadUrl(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

/**
 * Copia a imagem do card 1080×1080 como PNG para a área de transferência do sistema.
 * Permite colar diretamente com Ctrl+V / ⌘+V no WhatsApp Web, WhatsApp Desktop e Telegram Web!
 */
export async function copyDeliveryBannerImageToClipboard(cardUrl?: string | null): Promise<boolean> {
  if (
    !cardUrl ||
    typeof window === "undefined" ||
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    return false;
  }

  const buildPngBlob = async (): Promise<Blob> => {
    const res = await fetch(cardUrl, { mode: "cors" });
    if (!res.ok) throw new Error("fetch failed");
    const srcBlob = await res.blob();

    const objectUrl = URL.createObjectURL(srcBlob);
    const pngBlob = await new Promise<Blob | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || 1080;
          canvas.height = img.naturalHeight || 1080;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            URL.revokeObjectURL(objectUrl);
            resolve(null);
            return;
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((b) => {
            URL.revokeObjectURL(objectUrl);
            resolve(b);
          }, "image/png");
        } catch {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      img.src = objectUrl;
    });

    if (!pngBlob) throw new Error("png conversion failed");
    return pngBlob;
  };

  try {
    // Passa a Promise diretamente ao ClipboardItem para preservar o gesto do usuário em Chrome/Edge/Safari
    await navigator.clipboard.write([new ClipboardItem({ "image/png": buildPngBlob() })]);
    return true;
  } catch {
    try {
      const pngBlob = await buildPngBlob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
      return true;
    } catch {
      return false;
    }
  }
}

export async function syncPublicDeliveryShare(params: {
  budgetId: string;
  tenantId: string;
  clientName: string;
  projectTitle: string;
  deliveryLink: string;
  deliveryCardUrl: string;
  deliveryMessage: string;
}): Promise<boolean> {
  const normalizedLink = normalizeExternalDownloadUrl(params.deliveryLink);
  writeBudgetDeliveryLocal(params.budgetId, {
    deliveryLink: normalizedLink,
    deliveryCardUrl: params.deliveryCardUrl.trim(),
    deliveryMessage: params.deliveryMessage.trim(),
  });

  if (!normalizedLink) {
    try {
      await supabase
        .from("budget_delivery_shares")
        .delete()
        .eq("budget_id", params.budgetId);
    } catch {}
    return false;
  }

  const settings =
    (await fetchSettingsSupabase(params.tenantId).catch(() => null)) ||
    readSettingsLocal(params.tenantId);

  const row: BudgetDeliveryShareRecord = {
    budget_id: params.budgetId,
    tenant_id: params.tenantId,
    client_name: params.clientName || "Cliente",
    project_title: params.projectTitle || "Arquivos do Projeto",
    company_name: settings?.company_name || "Agência & Design",
    company_logo_url: settings?.company_logo_url || settings?.avatar_url || null,
    brand_primary: settings?.brand_primary || "#FE540B",
    delivery_card_url: params.deliveryCardUrl.trim() || null,
    delivery_headline: DEFAULT_DELIVERY_HEADLINE,
    delivery_message:
      params.deliveryMessage.trim() || DEFAULT_DELIVERY_CUSTOM_MESSAGE,
    delivery_link: normalizedLink,
    updated_at: new Date().toISOString(),
  };

  try {
    const { error } = await supabase
      .from("budget_delivery_shares")
      .upsert(row, { onConflict: "budget_id" });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Monta UMA ÚNICA mensagem unificada dando preferência ao link público do card clicável (/entrega/:budgetId).
 * Ao ter apenas esse link principal na mensagem, WhatsApp e Telegram exibem o banner 1080×1080,
 * os emojis, o texto personalizado e o link clicável do card tudo em um único balão!
 */
export function buildDeliveryShareMessage(params: {
  shareUrl?: string | null;
  deliveryLink: string;
  customMessage?: string | null;
  clientName?: string | null;
  projectTitle?: string | null;
}): string {
  const normalizedLink = normalizeExternalDownloadUrl(params.deliveryLink);
  const preferredLink = (params.shareUrl || "").trim() || normalizedLink;
  const custom = (params.customMessage || "").trim();
  const lines: string[] = [];

  lines.push(`✨ *${DEFAULT_DELIVERY_HEADLINE}*`);
  if (custom) {
    lines.push(custom);
  }
  lines.push("");
  lines.push("📥 *Acesse o card e baixe seus arquivos:*");
  lines.push(preferredLink);

  return lines.join("\n");
}

export function buildTelegramShareUrl(params: {
  shareUrl?: string | null;
  cardUrl?: string | null;
  deliveryLink: string;
  customMessage?: string | null;
}): string {
  const normalizedLink = normalizeExternalDownloadUrl(params.deliveryLink);
  const preferredLink = (params.shareUrl || "").trim() || normalizedLink;
  const custom = (params.customMessage || "").trim();
  const textParts = [`✨ ${DEFAULT_DELIVERY_HEADLINE}`];
  if (custom) textParts.push(custom);
  textParts.push("\n📥 Acesse o card clicável acima para baixar seus arquivos!");

  return `https://t.me/share/url?url=${encodeURIComponent(preferredLink)}&text=${encodeURIComponent(
    textParts.join("\n")
  )}`;
}

export async function shareDeliveryWithCardFile(params: {
  cardUrl?: string | null;
  shareUrl?: string | null;
  deliveryLink: string;
  customMessage?: string | null;
  title?: string;
}): Promise<"native_file" | "native_text" | "unsupported"> {
  if (typeof navigator === "undefined" || typeof navigator.share !== "function") {
    return "unsupported";
  }

  const text = buildDeliveryShareMessage({
    shareUrl: params.shareUrl,
    deliveryLink: params.deliveryLink,
    customMessage: params.customMessage,
  });

  if (params.cardUrl && typeof navigator.canShare === "function") {
    try {
      const res = await fetch(params.cardUrl, { mode: "cors" });
      if (res.ok) {
        const blob = await res.blob();
        const file = new File([blob], "card-entrega-1080x1080.jpg", {
          type: blob.type || "image/jpeg",
        });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: params.title || DEFAULT_DELIVERY_HEADLINE,
            text,
            files: [file],
          });
          return "native_file";
        }
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return "native_file";
    }
  }

  await navigator.share({
    title: params.title || DEFAULT_DELIVERY_HEADLINE,
    text,
    url: params.shareUrl || normalizeExternalDownloadUrl(params.deliveryLink),
  });
  return "native_text";
}
