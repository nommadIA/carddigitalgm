import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { useAuth } from "../store/AuthContext";
import { Card } from "../components/ui/Card";
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  HelpCircle,
  Loader2,
  Lock,
  Mail,
  Pencil,
  RefreshCw,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { motion } from "framer-motion";
import { AnimatedInputField } from "../components/forgeui/AnimatedInputField";

import { supabase } from "../lib/supabase";
import { readSettingsLocal } from "../lib/settings";
import SecurityVerifier from "../components/auth/SecurityVerifier";
import { isPinSecurityActive, setSessionUnlocked } from "../lib/securityPin";
import PinLockModal from "../components/auth/PinLockModal";
import { isUserAdminEmail } from "../constants";
import { useOfficialBranding } from "../store/OfficialBrandingContext";
import { isRenderableLogoUrl } from "../lib/officialBranding";
import OfficialFooterBar from "../components/ui/OfficialFooterBar";
import { useGlobalBanners } from "../store/GlobalBannersContext";
import {
  isBannerVideoUrl,
  resolveBannerVariantForViewport,
} from "../lib/globalBanners";

const OFFICIAL_APP_LOGO_URL =
  "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/LOGO%20APP%20oficial.svg";

const POST_LOGIN_REDIRECT_KEY = "gm_post_login_redirect";

function isMobileViewportCheck(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.innerWidth < 1024 ||
    window.matchMedia("(max-width: 1023px)").matches
  );
}

/**
 * Ícone oficial do Google com as 4 cores oficiais (#4285F4, #34A853, #FBBC05, #EA4335)
 * Protegido com data-fill="true" e classe .gm-google-logo-svg para impedir overrides globais de stroke.
 */
const GoogleOfficialLogo: React.FC<{ className?: string }> = ({
  className = "w-[19px] h-[19px]",
}) => (
  <svg
    className={`gm-google-logo-svg shrink-0 ${className}`}
    data-fill="true"
    viewBox="0 0 48 48"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      stroke="none"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      stroke="none"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      stroke="none"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      stroke="none"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export default function Login() {
  const { signInWithPassword, signInWithGoogle, checked, user, isAdmin } = useAuth();
  const { banners: globalBanners } = useGlobalBanners();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isAdminPreview = searchParams.get("preview") === "1" && isAdmin;

  // Detecção de perfil salvo no navegador
  const [savedProfile, setSavedProfile] = useState<{
    email: string;
    logo: string;
    companyName: string;
    hasLoggedInOnce: boolean;
    rememberCredentials: boolean;
  }>(() => {
    try {
      const lastEmail = (
        localStorage.getItem("gm_last_email") ||
        localStorage.getItem("gm.last_email") ||
        ""
      ).trim();

      if (lastEmail.toLowerCase().includes("nommadart")) {
        localStorage.removeItem("gm_last_email");
        localStorage.removeItem("gm.last_email");
        localStorage.removeItem("gm_last_user_logo");
        localStorage.removeItem("gm_last_user_company");
        localStorage.removeItem("gm_remember_credentials");
        localStorage.removeItem("gm_has_logged_in_once");
        return {
          email: "",
          logo: "",
          companyName: "",
          hasLoggedInOnce: false,
          rememberCredentials: false,
        };
      }

      const storedLogo = localStorage.getItem("gm_last_user_logo") || "";
      const storedCompany = localStorage.getItem("gm_last_user_company") || "";
      const hasOnce = localStorage.getItem("gm_has_logged_in_once") === "true";
      const remember = localStorage.getItem("gm_remember_credentials") === "true";
      const isValidSaved = Boolean(hasOnce && remember && lastEmail);

      return {
        email: isValidSaved ? lastEmail : "",
        logo: isValidSaved ? storedLogo : "",
        companyName: isValidSaved ? storedCompany : "",
        hasLoggedInOnce: hasOnce,
        rememberCredentials: remember,
      };
    } catch {
      return {
        email: "",
        logo: "",
        companyName: "",
        hasLoggedInOnce: false,
        rememberCredentials: false,
      };
    }
  });

  const [rememberMe, setRememberMe] = useState<boolean>(() =>
    Boolean(savedProfile.rememberCredentials ?? true)
  );
  const [email, setEmail] = useState(() => savedProfile.email || "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [isForgotPassword, setIsForgotPassword] = useState(false);
  const [showPinVerifyModal, setShowPinVerifyModal] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() => isMobileViewportCheck());
  const [heroMediaFailed, setHeroMediaFailed] = useState(false);

  const { branding, resolvedLogos } = useOfficialBranding();
  const customLoginTopLogo = resolvedLogos.loginTopLogo;
  const customHeroLogo =
    resolvedLogos.introLogo ||
    (isRenderableLogoUrl(branding.favicon_url) ? branding.favicon_url : null);

  // Mídia personalizada da vitrine de login (Desktop e Mobile independentes: Banner, GIF animado ou Vídeo em loop)
  const loginHeroSlot = globalBanners.slots.login_hero;
  const desktopHeroVariant = resolveBannerVariantForViewport(loginHeroSlot, false);
  const mobileHeroVariant = resolveBannerVariantForViewport(loginHeroSlot, true);
  const activeHeroVariant = isMobile ? mobileHeroVariant : desktopHeroVariant;
  const activeHeroUrl = !heroMediaFailed ? activeHeroVariant?.url || null : null;
  const isActiveHeroVideo = isBannerVideoUrl(activeHeroUrl);

  useEffect(() => {
    setHeroMediaFailed(false);
  }, [activeHeroVariant?.url]);

  // Controle de exibição do lápis de edição ADM no canto superior direito da área do logo animado
  const canShowAdminEditPencil = useMemo(() => {
    if (isAdmin) return true;
    if (isUserAdminEmail(email.trim())) return true;
    if (isUserAdminEmail(savedProfile.email)) return true;
    try {
      const cachedEmail =
        localStorage.getItem("gm_last_email") ||
        localStorage.getItem("gm.last_email") ||
        "";
      if (isUserAdminEmail(cachedEmail)) return true;
    } catch {}
    return false;
  }, [isAdmin, email, savedProfile.email]);

  const handleOpenLoginBannerEditor = () => {
    const targetUrl = "/admin/banners?tab=login&slot=login_hero";
    if (isAdmin) {
      navigate(targetUrl, { state: { from: "/login" } });
      return;
    }
    try {
      sessionStorage.setItem(POST_LOGIN_REDIRECT_KEY, targetUrl);
    } catch {}
    if (!isUserAdminEmail(email.trim())) {
      setEmail("gmedificacao@gmail.com");
    }
    setErrorMessage("");
    setSuccessMessage(
      "Faça login na conta ADM para abrir automaticamente a página de edição da vitrine de Login."
    );
    window.setTimeout(() => {
      const pwdInput = document.getElementById("login-password") as HTMLInputElement | null;
      pwdInput?.focus();
    }, 120);
  };

  useEffect(() => {
    try {
      const revokedMsg = sessionStorage.getItem("gm_session_revoked_notice");
      if (revokedMsg) {
        setErrorMessage(revokedMsg);
        sessionStorage.removeItem("gm_session_revoked_notice");
      }
    } catch {}
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(isMobileViewportCheck());
    };
    window.addEventListener("resize", handleResize, { passive: true });
    window.addEventListener("orientationchange", handleResize, { passive: true });
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
    };
  }, []);

  const settings = useMemo(() => readSettingsLocal(), []);

  const isPinActiveForUser = useMemo(() => {
    return isPinSecurityActive(email.trim());
  }, [email]);

  useEffect(() => {
    if (checked && user && !isAdminPreview) {
      let postRedirect: string | null = null;
      try {
        postRedirect = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
        if (postRedirect) sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
      } catch {}
      navigate(postRedirect || "/", { replace: true });
    }
  }, [checked, user, isAdminPreview, navigate]);

  const canSubmit = useMemo(() => {
    if (isForgotPassword) return email.trim().length > 3 && isVerified;
    return email.trim().length > 3 && password.length >= 3 && isVerified;
  }, [email, password, isForgotPassword, isVerified]);

  async function executeActualLogin() {
    setIsLoading(true);
    try {
      await signInWithPassword(email.trim(), password);
      setSessionUnlocked(true);

      try {
        if (rememberMe) {
          localStorage.setItem("gm_has_logged_in_once", "true");
          localStorage.setItem("gm_remember_credentials", "true");
          localStorage.setItem("gm_last_email", email.trim());
          localStorage.setItem("gm.last_email", email.trim());
          if (settings?.company_logo_url) {
            localStorage.setItem("gm_last_user_logo", settings.company_logo_url);
          }
          if (settings?.company_name) {
            localStorage.setItem("gm_last_user_company", settings.company_name);
          }
        } else {
          localStorage.removeItem("gm_last_email");
          localStorage.removeItem("gm.last_email");
          localStorage.removeItem("gm_last_user_logo");
          localStorage.removeItem("gm_last_user_company");
          localStorage.removeItem("gm_remember_credentials");
        }
      } catch {}

      let postRedirect: string | null = null;
      try {
        postRedirect = sessionStorage.getItem(POST_LOGIN_REDIRECT_KEY);
        if (postRedirect) sessionStorage.removeItem(POST_LOGIN_REDIRECT_KEY);
      } catch {}

      navigate(postRedirect || "/", { replace: true });
    } catch (err: any) {
      let msg = err?.message || "Erro ao conectar.";

      if (msg.includes("Invalid login credentials") || msg.includes("invalid_grant")) {
        msg = "E-mail ou senha incorretos.";
      } else if (msg.includes("Email not confirmed")) {
        msg = "Por favor, confirme seu e-mail antes de fazer login.";
      }

      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }

  const handleGoogleLogin = async () => {
    setIsGoogleLoading(true);
    setErrorMessage("");
    try {
      await signInWithGoogle();
    } catch (err: any) {
      console.error("Erro ao iniciar login com Google:", err);
      setErrorMessage(
        err?.message || "Erro ao conectar com Google. Verifique a configuração no Supabase."
      );
      setIsGoogleLoading(false);
    }
  };

  const handleSwitchAccount = () => {
    setEmail("");
    setPassword("");
    try {
      localStorage.removeItem("gm_last_email");
      localStorage.removeItem("gm.last_email");
      localStorage.removeItem("gm_last_user_logo");
      localStorage.removeItem("gm_last_user_company");
      localStorage.removeItem("gm_remember_credentials");
      localStorage.removeItem("gm_has_logged_in_once");
    } catch {}
    setSavedProfile({
      email: "",
      logo: "",
      companyName: "",
      hasLoggedInOnce: false,
      rememberCredentials: false,
    });
  };

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");

    if (isForgotPassword) {
      setIsLoading(true);
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/`,
        });
        if (error) throw error;
        setSuccessMessage("Link de recuperação enviado! Verifique seu e-mail.");
      } catch (err: any) {
        setErrorMessage(err?.message || "Erro ao enviar e-mail de recuperação.");
      } finally {
        setIsLoading(false);
      }
      return;
    }

    if (isPinActiveForUser) {
      setShowPinVerifyModal(true);
      return;
    }

    await executeActualLogin();
  }

  const handlePinVerifySuccess = async () => {
    setShowPinVerifyModal(false);
    await executeActualLogin();
  };

  if (!checked) {
    return (
      <div className="gm-layout flex-col items-center justify-center p-6 min-h-screen bg-[#08090C]">
        <Card className="gm-compact text-center" style={{ maxWidth: 420, width: "100%" }}>
          <div className="flex items-center justify-center gap-2">
            <Loader2 className="animate-spin" />
            Carregando...
          </div>
        </Card>
      </div>
    );
  }

  const isReturningUser = savedProfile.hasLoggedInOnce;
  const showSavedAvatarPreview = Boolean(
    savedProfile.hasLoggedInOnce &&
      savedProfile.rememberCredentials &&
      savedProfile.email &&
      savedProfile.email.trim().length > 0 &&
      !isForgotPassword
  );

  const capabilities = [
    "Orçamentos",
    "Propostas",
    "Gráfica",
    "Financeiro",
    "Clientes",
    "Contratos",
  ];

  return (
    <div className="gm-login-page-root min-h-[100dvh] lg:h-[100dvh] w-full flex flex-col lg:flex-row bg-[#08090C] text-[#F4F4F6] relative overflow-x-hidden lg:overflow-hidden selection:bg-[var(--gm-primary)] selection:text-white">
      {/* ------------------------------------------------------------- */}
      {/* LADO ESQUERDO: Painel de Credenciais Premium                  */}
      {/* ------------------------------------------------------------- */}
      <div
        className="w-full lg:w-[490px] xl:w-[540px] 2xl:w-[580px] min-h-[100dvh] lg:min-h-0 lg:h-full flex flex-col justify-between shrink-0 bg-[#0A0B0F] lg:border-r border-white/[0.07] relative z-20 overflow-y-auto px-5 sm:px-9 lg:px-12 xl:px-14"
        style={{
          paddingTop: "max(1.5rem, env(safe-area-inset-top, 0px))",
          paddingBottom: "max(4.5rem, calc(env(safe-area-inset-bottom, 0px) + 3.75rem))",
          WebkitOverflowScrolling: "touch",
          touchAction: "pan-y",
          boxShadow: "18px 0 60px -24px rgba(0, 0, 0, 0.72)",
        }}
      >
        {/* Aura radial sutil no topo do painel de credenciais */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 inset-x-0 h-56 opacity-70"
          style={{
            background:
              "radial-gradient(ellipse 80% 60% at 18% 0%, rgba(254, 84, 11, 0.085) 0%, transparent 72%)",
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 inset-x-0 h-px bg-gradient-to-r from-transparent via-[#FE540B]/35 to-transparent"
        />

        {/* Topo: Logo Oficial + Indicador Limpo de Conexão Segura */}
        <div className="relative z-10 flex items-center justify-between gap-3 mb-5 sm:mb-6">
          {customLoginTopLogo ? (
            <div className="flex items-center min-h-[42px] min-w-0">
              <img
                src={customLoginTopLogo}
                alt="Logo Oficial do App"
                referrerPolicy="no-referrer"
                className="h-10 sm:h-11 w-auto max-w-[220px] object-contain object-left block"
              />
            </div>
          ) : (
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[11px] flex items-center justify-center overflow-hidden shrink-0 bg-[#1C1D24] border border-white/[0.10] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                <img
                  src={OFFICIAL_APP_LOGO_URL}
                  alt="Logo Oficial CardDigital GM"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover scale-[1.06] transform block"
                />
              </div>
              <div className="flex flex-col min-w-0">
                <div className="text-[17px] sm:text-[18px] font-black tracking-[-0.025em] text-white flex items-center gap-1 leading-tight whitespace-nowrap">
                  <span>CardDigital</span>
                  <span
                    className="text-[#FE540B] font-black"
                    style={{ fontFamily: "'Funnel Display', sans-serif", fontWeight: 800 }}
                  >
                    GM
                  </span>
                </div>
                <div className="text-[10.5px] font-semibold text-zinc-400 tracking-[0.06em] mt-0.5 truncate">
                  Plataforma de Orçamentos
                </div>
              </div>
            </div>
          )}

          <div className="hidden sm:inline-flex items-center gap-1.5 text-emerald-400/95 text-[11.5px] font-semibold shrink-0 whitespace-nowrap">
            <ShieldCheck size={14} className="shrink-0" />
            <span>Conexão segura</span>
          </div>
        </div>

        {/* VITRINE MOBILE (Formato exato 2:1, exibida apenas em telas < lg) */}
        <div className="lg:hidden relative z-10 mb-5 w-full max-w-[420px] mx-auto">
          <div className="relative w-full aspect-[2/1] rounded-[20px] overflow-hidden bg-[#06070A] border border-white/[0.09] shadow-[0_18px_40px_-16px_rgba(0,0,0,0.8)] select-none">
            {activeHeroUrl ? (
              <>
                {isActiveHeroVideo ? (
                  <video
                    key={activeHeroUrl}
                    src={activeHeroUrl}
                    autoPlay
                    muted
                    loop
                    playsInline
                    onError={() => setHeroMediaFailed(true)}
                    className="w-full h-full object-cover absolute inset-0"
                    style={{
                      objectPosition: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                      transform: `scale(${activeHeroVariant?.zoom ?? 1})`,
                      transformOrigin: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                    }}
                  />
                ) : (
                  <img
                    src={activeHeroUrl}
                    alt="Vitrine CardDigital GM"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroMediaFailed(true)}
                    className="w-full h-full object-cover absolute inset-0"
                    style={{
                      objectPosition: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                      transform: `scale(${activeHeroVariant?.zoom ?? 1})`,
                      transformOrigin: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                    }}
                  />
                )}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      "linear-gradient(180deg, rgba(6,7,10,0.16) 0%, rgba(6,7,10,0.08) 45%, rgba(6,7,10,0.68) 100%)",
                  }}
                />
              </>
            ) : (
              <div className="absolute inset-0 flex items-center justify-center">
                <div
                  className="absolute inset-0 opacity-[0.14]"
                  style={{
                    backgroundImage:
                      "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)",
                    backgroundSize: "28px 28px",
                  }}
                />
                <div className="absolute w-44 h-44 rounded-full bg-[#FE540B]/24 blur-3xl pointer-events-none" />
                <div className="relative z-10 flex items-center gap-3.5 px-4">
                  <motion.div
                    animate={{ y: [0, -4, 0] }}
                    transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
                    className="w-14 h-14 rounded-[18px] p-[1.5px] bg-gradient-to-br from-[#FE540B]/85 via-[#FE540B]/25 to-white/15 shadow-lg shrink-0"
                  >
                    <div className="w-full h-full rounded-[16.5px] overflow-hidden bg-[#24262E] flex items-center justify-center">
                      <img
                        src={customHeroLogo || OFFICIAL_APP_LOGO_URL}
                        alt="Logo Oficial do App"
                        referrerPolicy="no-referrer"
                        className={
                          customHeroLogo
                            ? "w-full h-full object-contain p-1.5 block"
                            : "w-full h-full object-cover scale-[1.06] block"
                        }
                      />
                    </div>
                  </motion.div>
                  <div className="min-w-0">
                    <div
                      className="text-[17px] font-extrabold tracking-tight leading-tight text-white"
                      style={{ fontFamily: "'Funnel Display', sans-serif" }}
                    >
                      CardDigital <span className="text-[#FE540B]">GM</span>
                    </div>
                    <p className="text-[11.5px] text-zinc-300/90 mt-0.5 leading-snug">
                      Seu estúdio criativo em um clique.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Lápis de edição ADM no canto superior direito da vitrine mobile */}
            {canShowAdminEditPencil && (
              <button
                type="button"
                onClick={handleOpenLoginBannerEditor}
                title="Editar vitrine do login (Banner, GIF ou Vídeo Loop)"
                aria-label="Editar vitrine do login"
                className="absolute top-2.5 right-2.5 z-20 w-8 h-8 rounded-full bg-black/55 hover:bg-[#FE540B] text-white/85 hover:text-white border border-white/20 backdrop-blur-md flex items-center justify-center transition-all duration-150 active:scale-95 cursor-pointer"
              >
                <Pencil size={13.5} strokeWidth={2} />
              </button>
            )}
          </div>
        </div>

        {/* Centro: Formulário de Login Refinado */}
        <div className="relative z-10 my-auto py-1 max-w-[420px] w-full mx-auto">
          <div className="mb-5">
            <h1
              className="text-[26px] sm:text-[31px] font-extrabold text-white tracking-[-0.03em] leading-[1.12]"
              style={{ textWrap: "balance" }}
            >
              {isForgotPassword
                ? "Recuperar acesso"
                : showSavedAvatarPreview
                  ? "Bem-vindo de volta"
                  : "Entrar na plataforma"}
            </h1>
            <p className="text-[13px] sm:text-[13.5px] text-zinc-400 mt-1.5 leading-relaxed">
              {isForgotPassword
                ? "Informe seu e-mail cadastrado para receber o link de redefinição."
                : showSavedAvatarPreview
                  ? "Entre na sua conta para continuar criando com agilidade."
                  : "Digite seu e-mail e senha para acessar seu estúdio."}
            </p>
          </div>

          {/* Card do Usuário Salvo (Refinado) */}
          {showSavedAvatarPreview && (
            <div className="mb-4 p-3 rounded-[14px] bg-[#12141B] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] flex items-center justify-between gap-3 transition-colors hover:border-white/[0.14]">
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative shrink-0">
                  <div className="w-11 h-11 rounded-[11px] overflow-hidden bg-[#0A0B0F] border border-[#FE540B]/45 flex items-center justify-center">
                    {savedProfile.logo ? (
                      <img
                        src={savedProfile.logo}
                        alt="Avatar da conta"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="text-[var(--gm-primary,#FE540B)] font-black text-sm uppercase">
                        {savedProfile.companyName
                          ? savedProfile.companyName.substring(0, 2)
                          : savedProfile.email
                            ? savedProfile.email.substring(0, 2)
                            : "GM"}
                      </div>
                    )}
                  </div>
                  <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-[#12141B] flex items-center justify-center">
                    <Check size={9} strokeWidth={3.2} className="text-[#052E16]" />
                  </div>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-white font-bold text-[13.5px] tracking-[-0.01em] truncate">
                    {savedProfile.companyName || savedProfile.email.split("@")[0]}
                  </span>
                  <span className="text-zinc-400 text-[12px] truncate">
                    {savedProfile.email}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSwitchAccount}
                className="text-[12px] font-semibold text-[#FE540B] hover:text-[#FF7838] shrink-0 inline-flex items-center gap-1.5 cursor-pointer px-2.5 py-1.5 rounded-[9px] bg-[#FE540B]/10 hover:bg-[#FE540B]/18 border border-[#FE540B]/20 transition-all whitespace-nowrap"
                title="Entrar com outro usuário"
              >
                <RefreshCw size={11.5} />
                <span>Trocar</span>
              </button>
            </div>
          )}

          {/* BOTÃO GOOGLE PREMIUM COM LOGO OFICIAL 4 CORES */}
          {!isForgotPassword && (
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isLoading || isGoogleLoading}
              className="w-full h-12 rounded-[13px] border border-white/[0.11] bg-[#151720] hover:bg-[#1C1F2B] hover:border-white/[0.22] active:scale-[0.99] text-white font-semibold text-[13.5px] tracking-[-0.01em] transition-all duration-150 flex items-center justify-center gap-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed touch-manipulation mb-4 shadow-[0_6px_20px_-10px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)]"
            >
              {isGoogleLoading ? (
                <Loader2 size={18} className="animate-spin text-white" />
              ) : (
                <span className="w-7 h-7 rounded-full bg-white flex items-center justify-center shrink-0 shadow-[0_2px_6px_rgba(0,0,0,0.25)]">
                  <GoogleOfficialLogo className="w-[17px] h-[17px]" />
                </span>
              )}
              <span className="whitespace-nowrap">
                {isGoogleLoading ? "Conectando ao Google..." : "Continuar com Google"}
              </span>
            </button>
          )}

          {/* Divisor Editorial Limpo */}
          {!isForgotPassword && (
            <div className="relative my-3.5 flex items-center justify-center">
              <div className="border-t border-white/[0.08] w-full" />
              <span className="bg-[#0A0B0F] px-3.5 text-[11px] font-medium tracking-[0.06em] text-zinc-500 shrink-0">
                ou entre com e-mail
              </span>
              <div className="border-t border-white/[0.08] w-full" />
            </div>
          )}

          {errorMessage && (
            <div className="bg-rose-500/12 border border-rose-500/30 rounded-[12px] px-3.5 py-2.5 text-rose-200 text-xs sm:text-[13px] mb-3.5 leading-snug">
              {errorMessage}
            </div>
          )}

          {successMessage && (
            <div className="bg-emerald-500/12 border border-emerald-500/30 rounded-[12px] px-3.5 py-2.5 text-emerald-200 text-xs sm:text-[13px] mb-3.5 leading-snug">
              {successMessage}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-3.5">
            <AnimatedInputField
              id="login-email"
              name="email"
              type="email"
              label="E-mail"
              value={email}
              onChange={setEmail}
              placeholder="seu@email.com"
              demoPlaceholder="gmedificacao@gmail.com"
              required
              autoComplete="email"
              isValid={/\S+@\S+\.\S+/.test(email.trim())}
              strokeColor="#10b981"
              icon={
                isReturningUser && savedProfile.email ? (
                  <UserCheck size={16} className="text-[var(--gm-primary,#FE540B)]" />
                ) : (
                  <Mail size={16} />
                )
              }
            />

            {!isForgotPassword && (
              <AnimatedInputField
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                label="Senha"
                value={password}
                onChange={setPassword}
                placeholder="••••••••"
                demoPlaceholder="••••••••"
                required
                autoComplete="current-password"
                isValid={password.length >= 6}
                strokeColor="#10b981"
                icon={<Lock size={16} />}
                headerRight={
                  <button
                    type="button"
                    onClick={() => {
                      setIsForgotPassword(true);
                      setErrorMessage("");
                      setSuccessMessage("");
                    }}
                    className="text-[11.5px] font-semibold text-[#FE540B] hover:text-[#FF7838] hover:underline cursor-pointer transition-colors"
                    tabIndex={-1}
                  >
                    Esqueceu a senha?
                  </button>
                }
                rightAction={
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="text-zinc-400 hover:text-white transition-colors focus:outline-none p-1 cursor-pointer touch-manipulation flex items-center justify-center rounded"
                    tabIndex={-1}
                    title={showPassword ? "Ocultar senha" : "Ver senha"}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                }
              />
            )}

            {!isForgotPassword && (
              <label className="flex items-center gap-2.5 px-0.5 py-0.5 cursor-pointer select-none text-[12.5px] text-zinc-300 hover:text-white transition-colors">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-white/20 bg-[#14151B] text-[var(--gm-primary,#FE540B)] focus:ring-0 focus:ring-offset-0 accent-[var(--gm-primary,#FE540B)] cursor-pointer"
                />
                <span className="font-medium">Salvar credenciais neste navegador</span>
              </label>
            )}

            <div>
              <SecurityVerifier onVerifyChange={setIsVerified} />
            </div>

            {/* CTA Primário Premium */}
            <button
              type="submit"
              className="login-submit-btn w-full h-12 rounded-[13px] bg-gradient-to-b from-[#FF6520] to-[#EA4804] text-white font-bold text-[13.5px] tracking-[0.02em] hover:brightness-110 active:scale-[0.99] transition-all duration-150 cursor-pointer flex items-center justify-center mt-1 disabled:cursor-not-allowed shadow-[0_12px_28px_-10px_rgba(254,84,11,0.58),inset_0_1px_0_rgba(255,255,255,0.28)]"
              disabled={!canSubmit || isLoading || isGoogleLoading}
            >
              {isLoading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="animate-spin" size={18} />
                  <span>{isForgotPassword ? "Enviando..." : "Entrando..."}</span>
                </span>
              ) : (
                <span>
                  {isForgotPassword ? "Enviar link de recuperação" : "Entrar na plataforma"}
                </span>
              )}
            </button>

            {isForgotPassword && (
              <button
                type="button"
                onClick={() => {
                  setIsForgotPassword(false);
                  setErrorMessage("");
                  setSuccessMessage("");
                }}
                className="w-full text-center text-xs sm:text-sm text-zinc-300 hover:text-white transition-colors mt-2 py-1 font-medium cursor-pointer"
              >
                Voltar para o login
              </button>
            )}

            {!isForgotPassword && (
              <div className="pt-1 text-center">
                <Link
                  to="/register"
                  className="w-full inline-flex items-center justify-center h-11 rounded-[13px] border border-white/[0.08] bg-[#12141B]/80 hover:bg-[#171A23] hover:border-white/[0.16] transition-all font-medium text-[12.5px] text-zinc-300 hover:text-white active:scale-[0.99]"
                >
                  <span>Ainda não tem conta?</span>
                  <span className="text-[#FE540B] ml-1.5 font-bold underline underline-offset-4">
                    Criar conta
                  </span>
                </Link>
              </div>
            )}
          </form>
        </div>

        {/* Rodapé discreto */}
        <div className="relative z-10 pt-5 text-center text-[11px] text-zinc-500 font-normal">
          Ao continuar você concorda com nossos{" "}
          <span className="underline hover:text-zinc-300 cursor-pointer transition-colors">
            Termos
          </span>{" "}
          e{" "}
          <span className="underline hover:text-zinc-300 cursor-pointer transition-colors">
            Política de Privacidade
          </span>
          .
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* LADO DIREITO (DESKTOP): Vitrine Cinematográfica Editável      */}
      {/* Suporta Banner Imagem, GIF Animado ou Vídeo em Loop           */}
      {/* ------------------------------------------------------------- */}
      <div className="hidden lg:flex flex-1 relative h-full overflow-hidden bg-[#06070A] flex-col justify-between p-10 xl:p-14 2xl:p-16 select-none">
        {/* Fundo: Mídia Personalizada (Vídeo Loop / GIF / Banner) OU Cenário Cinematográfico Padrão */}
        {activeHeroUrl ? (
          <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
            {isActiveHeroVideo ? (
              <video
                key={activeHeroUrl}
                src={activeHeroUrl}
                autoPlay
                muted
                loop
                playsInline
                onError={() => setHeroMediaFailed(true)}
                className="w-full h-full object-cover will-change-transform"
                style={{
                  objectPosition: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                  transform: `scale(${activeHeroVariant?.zoom ?? 1})`,
                  transformOrigin: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                }}
              />
            ) : (
              <img
                src={activeHeroUrl}
                alt="Vitrine da Tela de Login"
                referrerPolicy="no-referrer"
                onError={() => setHeroMediaFailed(true)}
                className="w-full h-full object-cover will-change-transform"
                style={{
                  objectPosition: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                  transform: `scale(${activeHeroVariant?.zoom ?? 1})`,
                  transformOrigin: `${activeHeroVariant?.posX ?? 50}% ${activeHeroVariant?.posY ?? 50}%`,
                }}
              />
            )}
            {/* Scrim editorial calibrado para contrastar tipografia na base e manter a mídia vibrante */}
            <div
              className="absolute inset-0"
              style={{
                background:
                  "linear-gradient(180deg, rgba(6,7,10,0.28) 0%, rgba(6,7,10,0.06) 38%, rgba(6,7,10,0.72) 76%, rgba(6,7,10,0.94) 100%)",
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0A0B0F]/60 via-transparent to-black/25" />
          </div>
        ) : (
          <div className="absolute inset-0 pointer-events-none overflow-hidden z-0">
            {/* Grade arquitetônica refinada */}
            <div
              className="absolute inset-0 opacity-[0.11]"
              style={{
                backgroundImage:
                  "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)",
                backgroundSize: "52px 52px",
                maskImage:
                  "radial-gradient(ellipse 75% 70% at 50% 45%, #000 25%, transparent 100%)",
                WebkitMaskImage:
                  "radial-gradient(ellipse 75% 70% at 50% 45%, #000 25%, transparent 100%)",
              }}
            />
            {/* Aura ember principal suave */}
            <motion.div
              animate={{
                scale: [1, 1.1, 1],
                opacity: [0.42, 0.68, 0.42],
              }}
              transition={{
                duration: 6,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              className="absolute top-[42%] left-1/2 -translate-x-1/2 -translate-y-1/2 w-[540px] h-[540px] rounded-full blur-3xl pointer-events-none"
              style={{
                background:
                  "radial-gradient(circle, rgba(254,84,11,0.28) 0%, rgba(254,84,11,0.07) 48%, transparent 74%)",
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#06070A] via-transparent to-black/40" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#0A0B0F]/75 via-transparent to-black/30" />
          </div>
        )}

        {/* Topo do painel direito: Botão Voltar (em modo preview) à esquerda + App Oficial e Lápis de Edição ADM no canto superior direito */}
        <div className="relative z-20 flex items-center justify-between gap-3 w-full">
          <div>
            {isAdminPreview && (
              <button
                type="button"
                onClick={() => navigate("/admin/banners?tab=login&slot=login_hero")}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-black/55 hover:bg-black/75 border border-white/15 backdrop-blur-md text-white text-xs font-semibold transition-all cursor-pointer"
              >
                <ArrowLeft size={14} />
                <span>Voltar ao Editor</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/45 border border-white/[0.12] backdrop-blur-md text-zinc-200 text-xs font-semibold">
              <ShieldCheck size={13.5} className="text-[#FE540B]" />
              <span>App Oficial</span>
            </div>

            {canShowAdminEditPencil && (
              <button
                type="button"
                onClick={handleOpenLoginBannerEditor}
                title="Editar vitrine do login (Banner, GIF animado ou Vídeo em loop)"
                aria-label="Editar vitrine do login"
                className="w-9 h-9 rounded-full bg-black/50 hover:bg-[#FE540B] text-white/85 hover:text-white border border-white/18 hover:border-[#FE540B] backdrop-blur-md inline-flex items-center justify-center transition-all duration-150 hover:scale-105 active:scale-95 cursor-pointer shadow-[0_8px_20px_-6px_rgba(0,0,0,0.65)]"
              >
                <Pencil size={14.5} strokeWidth={2} />
              </button>
            )}
          </div>
        </div>

        {/* Centro do painel direito: Logo Oficial Animado (visível quando não há mídia personalizada) */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center py-6">
          {!activeHeroUrl && (
            <>
              <div className="relative flex items-center justify-center">
                {/* Anéis orbitais de precisão */}
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
                  className="absolute -inset-7 rounded-[42px] border border-dashed border-[#FE540B]/28 pointer-events-none"
                />
                <motion.div
                  animate={{ rotate: -360 }}
                  transition={{ duration: 30, repeat: Infinity, ease: "linear" }}
                  className="absolute -inset-14 rounded-[56px] border border-white/[0.06] pointer-events-none"
                />

                {/* Caixa Esculpida do Logo Oficial Animado */}
                <motion.div
                  animate={{
                    y: [0, -10, 0],
                    scale: [1, 1.03, 1],
                  }}
                  transition={{
                    duration: 4.8,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                  className="relative w-36 h-36 xl:w-44 xl:h-44 rounded-[32px] p-[2px] bg-gradient-to-br from-[#FE540B]/90 via-[#FE540B]/25 to-white/20 shadow-[0_28px_72px_-12px_rgba(0,0,0,0.85),0_0_48px_-12px_rgba(254,84,11,0.28)]"
                >
                  <div className="w-full h-full rounded-[30px] overflow-hidden bg-[#272830] flex items-center justify-center border border-white/15">
                    <img
                      src={customHeroLogo || OFFICIAL_APP_LOGO_URL}
                      alt="Logo Oficial do App"
                      referrerPolicy="no-referrer"
                      className={
                        customHeroLogo
                          ? "w-full h-full object-contain p-3 block"
                          : "w-full h-full object-cover scale-[1.06] transform block"
                      }
                    />
                  </div>
                </motion.div>
              </div>

              <motion.div
                animate={{ opacity: [0.82, 1, 0.82] }}
                transition={{ duration: 4.8, repeat: Infinity, ease: "easeInOut" }}
                className="mt-8 flex items-center gap-1.5 text-xl xl:text-2xl font-extrabold tracking-tight"
                style={{ fontFamily: "'Funnel Display', sans-serif" }}
              >
                <span className="text-white">CardDigital</span>
                <span className="font-black text-[#FE540B]">GM</span>
              </motion.div>
            </>
          )}
        </div>

        {/* Rodapé do painel direito: Tipografia Editorial de Impacto */}
        <div className="relative z-10 flex items-end justify-between gap-6 w-full">
          <div className="max-w-xl">
            <div className="text-[11px] font-semibold tracking-[0.18em] uppercase text-[#FE540B] mb-2.5">
              CardDigital GM · Plataforma
            </div>
            <h2
              className="text-3xl xl:text-[42px] 2xl:text-[48px] font-black text-white tracking-[-0.03em] leading-[1.08] mb-3.5"
              style={{ textWrap: "balance" }}
            >
              Seu estúdio criativo, de volta em um clique.
            </h2>
            <p className="text-zinc-300/90 text-sm xl:text-[15px] font-normal leading-relaxed mb-5 max-w-lg">
              Geração de propostas comerciais, controle financeiro, gestão de clientes e produção gráfica numa única plataforma.
            </p>

            {/* Capacidades em tipografia limpa sem excesso de caixas */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] font-medium text-zinc-300/90">
              {capabilities.map((cap, idx) => (
                <React.Fragment key={cap}>
                  <span>{cap}</span>
                  {idx < capabilities.length - 1 && (
                    <span aria-hidden="true" className="text-[#FE540B]/70">
                      ·
                    </span>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="hidden xl:block mb-10 shrink-0">
            <a
              href="https://wa.me/5598984242784"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-black/50 hover:bg-black/70 border border-white/[0.12] hover:border-white/[0.24] backdrop-blur-md text-zinc-200 hover:text-white text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
            >
              <HelpCircle size={14} className="text-[#FE540B]" />
              <span>Suporte</span>
            </a>
          </div>
        </div>
      </div>

      <OfficialFooterBar variant="auth" />

      {showPinVerifyModal && (
        <PinLockModal
          open={showPinVerifyModal}
          mode="verify"
          email={email.trim()}
          title="PIN de Segurança"
          description="Digite seu PIN de 4 dígitos para autorizar o acesso com as credenciais salvas."
          onSuccess={handlePinVerifySuccess}
          onCancel={() => setShowPinVerifyModal(false)}
        />
      )}
    </div>
  );
}