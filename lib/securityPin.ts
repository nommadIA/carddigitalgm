// Proteção local de dispositivo. Não substitui autenticação Supabase.
import { supabase } from "./supabase";

const PIN_PREFIX = "gm_device_pin_";
const PIN_ENABLED_PREFIX = "gm_pin_enabled_";
const SESSION_UNLOCKED_PREFIX = "gm_pin_session_unlocked_";
const RECOVERY_AUTH_KEY = "gm_pin_recovery_authorized";
const LEGACY_RESET_TOKEN_PREFIX = "gm_pin_reset_token_";
const LEGACY_RESET_CODE_PREFIX = "gm_pin_reset_code_";
const PBKDF2_ITERATIONS = 120_000;

function sanitizeEmail(email?: string): string {
  return email ? email.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_") : "";
}

function cleanEmail(email?: string): string {
  return email?.trim().toLowerCase() || "";
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function derivePinHash(pin: string, salt: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Este navegador não oferece criptografia segura para armazenar o PIN.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return toBase64(new Uint8Array(bits));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}

export function maskEmail(email?: string): string {
  if (!email || !email.includes("@")) return "seu e-mail cadastrado";
  const [userPart, domainPart] = email.trim().toLowerCase().split("@");
  if (userPart.length <= 3) return `${userPart.substring(0, 1)}***@${domainPart}`;
  return `${userPart.substring(0, 3)}***@${domainPart}`;
}

export interface PinResetRequestResult {
  success: boolean;
  message: string;
}

/**
 * Envia o link oficial do Supabase Auth. Nenhum código de recuperação é criado
 * ou exibido no navegador; a autorização vem do evento PASSWORD_RECOVERY.
 */
export async function requestPinResetLink(email: string): Promise<PinResetRequestResult> {
  const clean = cleanEmail(email);
  if (!clean || !clean.includes("@")) {
    return { success: false, message: "E-mail inválido ou não informado para redefinição." };
  }

  try {
    clearPinResetData(clean);
    const redirectTo = `${window.location.origin}/?reset_pin=true`;
    const { error } = await supabase.auth.resetPasswordForEmail(clean, { redirectTo });
    if (error) {
      return {
        success: false,
        message: "Não foi possível enviar o link. Verifique a configuração de recuperação de senha e tente novamente.",
      };
    }
    return {
      success: true,
      message: "Link enviado. Abra o e-mail nesta mesma aplicação para cadastrar um novo PIN.",
    };
  } catch {
    return {
      success: false,
      message: "Não foi possível solicitar a redefinição. Verifique sua conexão e tente novamente.",
    };
  }
}

export function markPinRecoveryAuthorized(email: string): void {
  try {
    const clean = cleanEmail(email);
    if (!clean) return;
    sessionStorage.setItem(RECOVERY_AUTH_KEY, JSON.stringify({
      email: clean,
      expiresAt: Date.now() + 15 * 60 * 1000,
    }));
    window.dispatchEvent(new CustomEvent("gm:pin_recovery_authorized", { detail: { email: clean } }));
  } catch {}
}

export function isPinRecoveryAuthorized(email: string): boolean {
  try {
    const raw = sessionStorage.getItem(RECOVERY_AUTH_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (data?.email !== cleanEmail(email) || Date.now() > Number(data?.expiresAt || 0)) {
      sessionStorage.removeItem(RECOVERY_AUTH_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** Remove tokens/códigos locais antigos e a autorização temporária de recuperação. */
export function clearPinResetData(email: string) {
  try {
    const key = sanitizeEmail(email);
    if (key) {
      localStorage.removeItem(LEGACY_RESET_TOKEN_PREFIX + key);
      localStorage.removeItem(LEGACY_RESET_CODE_PREFIX + key);
    }
    sessionStorage.removeItem(RECOVERY_AUTH_KEY);
  } catch {}
}

export function isPinSecurityActive(email?: string): boolean {
  try {
    const key = sanitizeEmail(email);
    if (!key) return false;
    return localStorage.getItem(PIN_ENABLED_PREFIX + key) === "true"
      && Boolean(localStorage.getItem(PIN_PREFIX + key));
  } catch {
    return false;
  }
}

export function setPinSecurityActive(enabled: boolean, email?: string) {
  try {
    const key = sanitizeEmail(email);
    if (!key) return;
    localStorage.setItem(PIN_ENABLED_PREFIX + key, enabled ? "true" : "false");
  } catch {}
}

export function getSecurityPin(email?: string): string | null {
  try {
    const key = sanitizeEmail(email);
    if (!key) return null;
    return localStorage.getItem(PIN_PREFIX + key);
  } catch {
    return null;
  }
}

/** Armazena somente hash PBKDF2 + salt; nunca grava PIN em texto puro. */
export async function saveSecurityPin(pin: string, email?: string): Promise<boolean> {
  try {
    const key = sanitizeEmail(email);
    const cleanPin = pin.trim();
    if (!key || !/^\d{4}$/.test(cleanPin)) return false;

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await derivePinHash(cleanPin, salt);
    localStorage.setItem(PIN_PREFIX + key, JSON.stringify({
      version: 2,
      algorithm: "PBKDF2-SHA256",
      iterations: PBKDF2_ITERATIONS,
      salt: toBase64(salt),
      hash,
    }));
    // Remove a antiga chave global compartilhada entre usuários.
    localStorage.removeItem(PIN_PREFIX + "default");
    setPinSecurityActive(true, email);
    setSessionUnlocked(true, email);
    return true;
  } catch (error) {
    console.warn("Não foi possível proteger o PIN neste dispositivo:", error);
    return false;
  }
}

export function removeSecurityPin(email?: string) {
  try {
    const key = sanitizeEmail(email);
    if (!key) return;
    localStorage.removeItem(PIN_PREFIX + key);
    localStorage.removeItem(PIN_PREFIX + "default");
    setPinSecurityActive(false, email);
    setSessionUnlocked(false, email);
  } catch {}
}

/** Verifica hash PBKDF2; migra PINs antigos por usuário após primeira validação. */
export async function verifySecurityPin(inputPin: string, email?: string): Promise<boolean> {
  const stored = getSecurityPin(email);
  const cleanPin = inputPin.trim();
  if (!stored || !/^\d{4}$/.test(cleanPin)) return false;

  try {
    const data = JSON.parse(stored);
    if (data?.version === 2 && data?.salt && data?.hash) {
      const computed = await derivePinHash(cleanPin, fromBase64(data.salt));
      return constantTimeEqual(computed, String(data.hash));
    }
  } catch {
    // Valor legado em texto puro: migrar apenas após validar corretamente.
  }

  if (stored === cleanPin) {
    await saveSecurityPin(cleanPin, email);
    return true;
  }
  return false;
}

export function isSessionUnlocked(email?: string): boolean {
  try {
    const key = sanitizeEmail(email);
    if (!key) return false;
    return sessionStorage.getItem(SESSION_UNLOCKED_PREFIX + key) === "true";
  } catch {
    return false;
  }
}

export function setSessionUnlocked(unlocked: boolean, email?: string) {
  try {
    const key = sanitizeEmail(email);
    if (!key) return;
    const storageKey = SESSION_UNLOCKED_PREFIX + key;
    if (unlocked) sessionStorage.setItem(storageKey, "true");
    else sessionStorage.removeItem(storageKey);
  } catch {}
}

export function lockSession(email?: string) {
  setSessionUnlocked(false, email);
}
