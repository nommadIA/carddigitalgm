import React, { useState } from "react";
import { useAuth } from "../store/AuthContext";
import { Loader2, ArrowLeft, User, Mail, Lock, Eye, EyeOff } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { motion } from "framer-motion";
import { useOfficialBranding } from "../store/OfficialBrandingContext";
import OfficialFooterBar from "../components/ui/OfficialFooterBar";

const DEFAULT_ARCH_WALLPAPER =
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1600&q=80";

export default function Register() {
  const { signUpWithEmail, signInWithGoogle } = useAuth();
  const { resolvedLogos } = useOfficialBranding();
  const customTopLogo = resolvedLogos.loginTopLogo;
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const handleGoogleLogin = async () => {
    setIsGoogleLoading(true);
    setErrorMessage("");
    try {
      await signInWithGoogle();
    } catch (err: any) {
      console.error("Erro no login com Google:", err);
      setErrorMessage(err?.message || "Erro ao conectar com Google. Verifique a configuração no Supabase.");
      setIsGoogleLoading(false);
    }
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMessage("");

    if (password !== confirmPassword) return setErrorMessage("As senhas não coincidem.");
    if (password.length < 6) return setErrorMessage("A senha deve ter pelo menos 6 caracteres.");

    setIsLoading(true);
    try {
      await signUpWithEmail(email, password, fullName);
      localStorage.setItem("gm.isNewUser", "true");
      try {
        const { registerOrUpdateUser } = await import("../lib/adminUsersService");
        await registerOrUpdateUser({ email, name: fullName });
      } catch {}
      setTimeout(() => navigate("/login"), 800);
    } catch (err: any) {
      let msg = err?.message || "Erro ao criar conta.";
      
      // Traduzir erros comuns do Supabase
      if (msg.includes("email rate limit exceeded") || msg.includes("rate limit")) {
        msg = "Limite de e-mails excedido. Tente novamente mais tarde.";
      } else if (msg.includes("Error sending confirmation email")) {
        msg = "Erro ao enviar e-mail de confirmação. Verifique as configurações de SMTP no Supabase.";
      } else if (msg.includes("User already registered")) {
        msg = "Este e-mail já está cadastrado.";
      } else if (msg.includes("Password should be at least")) {
        msg = "A senha deve ter pelo menos 6 caracteres.";
      }
      
      setErrorMessage(msg);
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div
      className="min-h-[100dvh] w-full flex items-center justify-center px-3.5 sm:px-6 bg-[#0B0B0C] relative overflow-x-hidden overflow-y-auto selection:bg-[var(--gm-primary)] selection:text-white"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: "max(1.25rem, env(safe-area-inset-top, 0px))",
        paddingBottom: "max(1.25rem, env(safe-area-inset-bottom, 0px))",
        WebkitOverflowScrolling: "touch",
        touchAction: "pan-y",
      }}
    >
      {/* Background Wallpaper */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0 flex items-center justify-center" aria-hidden="true">
        <div
          className="w-full h-full bg-cover bg-center scale-[1.02]"
          style={{
            backgroundImage: `url("${DEFAULT_ARCH_WALLPAPER}")`,
            backgroundPosition: "50% 50%",
          }}
        />
        <div className="absolute inset-0 bg-black/75 pointer-events-none" />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="gm-login-card-square gm-login-card-compact relative z-10 m-auto flex flex-col justify-center"
        style={{
          width: "100%",
          maxWidth: "440px",
          marginLeft: "auto",
          marginRight: "auto",
          boxSizing: "border-box",
        }}
      >
        <Card
          className="gm-login-card-square gm-login-card-compact bg-[#131315] p-6 sm:p-8 relative overflow-hidden rounded-lg border border-[#26262A] shadow-2xl"
          style={{
            width: "100%",
            maxWidth: "440px",
            marginLeft: "auto",
            marginRight: "auto",
            boxSizing: "border-box",
          }}
        >
          {/* CABEÇALHO */}
          <div className="flex flex-col items-center mb-8">
            {customTopLogo ? (
              <img
                src={customTopLogo}
                alt="Logo Oficial do App"
                referrerPolicy="no-referrer"
                className="h-12 w-auto max-w-[240px] object-contain mb-3 block"
              />
            ) : (
              <>
                <motion.div 
                  initial={{ scale: 0.8, opacity: 0, rotate: -10 }}
                  animate={{ scale: 1, opacity: 1, rotate: 0 }}
                  transition={{ delay: 0.2, type: "spring", stiffness: 200 }}
                  className="relative mb-5"
                >
                  <div className="absolute inset-0 bg-[var(--gm-primary)] blur-2xl opacity-20 rounded-full"></div>
                  <img
                    src="https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/brand_assets_logo/FIVE%20ICON%20CARDDIGITAL%20GM.svg"
                    alt="Logo CardDigital GM"
                    className="w-24 h-24 rounded-lg shadow-lg shadow-black/60 hover:scale-105 transition-transform duration-500 relative z-10"
                  />
                </motion.div>

                <div className="text-3xl sm:text-4xl font-light text-white leading-none" style={{ fontFamily: "'Funnel Display', sans-serif" }}>
                  <span className="opacity-95 font-bold">CardDigital</span>{" "}
                  <span className="text-[#FE540B] font-black" style={{ fontFamily: "'Funnel Display', sans-serif", fontWeight: 800 }}>GM</span>
                </div>
              </>
            )}
            <div className="text-sm opacity-60 mt-3">Crie sua conta para começar</div>
          </div>

          {errorMessage && (
            <div className="text-red-200 text-sm text-center p-4 rounded-lg border border-red-500/20 bg-red-500/10 mb-4">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1">
              <label className="gm-label ml-1 text-[11px] uppercase tracking-wider font-bold text-[#8B8B92]">Nome Completo</label>
              <div className="relative group">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 z-10">
                  <User size={18} className="text-[#8B8B92] group-focus-within:text-[var(--gm-primary)] transition-colors" />
                </div>
                <input
                  className="gm-input !pl-11 h-12 text-sm bg-[#0B0B0C] border border-[#26262A] focus:border-[var(--gm-primary)] !outline-none !ring-0 focus:!ring-0 focus:!outline-none transition-colors rounded-[6px] w-full text-white"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="gm-label ml-1 text-[11px] uppercase tracking-wider font-bold text-[#8B8B92]">E-mail</label>
              <div className="relative group">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 z-10">
                  <Mail size={18} className="text-[#8B8B92] group-focus-within:text-[var(--gm-primary)] transition-colors" />
                </div>
                <input
                  className="gm-input !pl-11 h-12 text-sm bg-[#0B0B0C] border border-[#26262A] focus:border-[var(--gm-primary)] !outline-none !ring-0 focus:!ring-0 focus:!outline-none transition-colors rounded-[6px] w-full text-white"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="gm-label ml-1 text-[11px] uppercase tracking-wider font-bold text-[#8B8B92]">Senha</label>
              <div className="relative group">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 z-10">
                  <Lock size={18} className="text-[#8B8B92] group-focus-within:text-[var(--gm-primary)] transition-colors" />
                </div>
                <input
                  className="gm-input !pl-11 !pr-11 h-12 text-sm bg-[#0B0B0C] border border-[#26262A] focus:border-[var(--gm-primary)] !outline-none !ring-0 focus:!ring-0 focus:!outline-none transition-colors rounded-[6px] w-full text-white"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#8B8B92] hover:text-white transition-colors focus:outline-none cursor-pointer"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="gm-label ml-1 text-[11px] uppercase tracking-wider font-bold text-[#8B8B92]">Confirmar Senha</label>
              <div className="relative group">
                <div className="absolute left-3.5 top-1/2 -translate-y-1/2 z-10">
                  <Lock size={18} className="text-[#8B8B92] group-focus-within:text-[var(--gm-primary)] transition-colors" />
                </div>
                <input
                  className="gm-input !pl-11 h-12 text-sm bg-[#0B0B0C] border border-[#26262A] focus:border-[var(--gm-primary)] !outline-none !ring-0 focus:!ring-0 focus:!outline-none transition-colors rounded-[6px] w-full text-white"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading || isGoogleLoading}
              className="gm-btn !bg-[var(--gm-primary,#FE540B)] !text-white !border-none font-bold w-full h-11 hover:brightness-110 active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center rounded-[6px] text-sm"
            >
              {isLoading ? (
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="animate-spin" size={18} />
                  Criando...
                </span>
              ) : (
                "Criar Conta"
              )}
            </button>

            <div className="relative my-3 flex items-center justify-center">
              <div className="border-t border-[#26262A] w-full" />
              <span className="bg-[#131315] px-3 text-[11px] font-mono uppercase tracking-wider text-[#8B8B92] shrink-0">
                ou continue com
              </span>
              <div className="border-t border-[#26262A] w-full" />
            </div>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={isLoading || isGoogleLoading}
              className="w-full h-11 rounded-[6px] border border-[#26262A] bg-[#0B0B0C] hover:bg-[#1B1B1E] hover:border-[#3F3F46] active:scale-[0.99] text-white font-semibold text-sm transition-colors flex items-center justify-center gap-3 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed group touch-manipulation"
            >
              {isGoogleLoading ? (
                <Loader2 size={18} className="animate-spin text-white" />
              ) : (
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              )}
              <span>{isGoogleLoading ? "Conectando ao Google..." : "Cadastrar com o Google"}</span>
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-[#26262A] text-center">
            <Link to="/login" className="inline-flex items-center text-[#8B8B92] hover:text-white text-sm transition-colors gap-2 group">
              <ArrowLeft size={16} className="group-hover:-translate-x-1 transition-transform" /> Voltar para Login
            </Link>
          </div>
        </Card>
      </motion.div>
      <OfficialFooterBar variant="auth" />
    </div>
  );
}