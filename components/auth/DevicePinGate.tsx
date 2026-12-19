import React, { useState, useEffect } from "react";
import { useAuth } from "../../store/AuthContext";
import {
  isPinSecurityActive,
  isSessionUnlocked,
  setSessionUnlocked,
  isPinRecoveryAuthorized,
  clearPinResetData,
} from "../../lib/securityPin";
import PinLockModal from "./PinLockModal";

interface DevicePinGateProps {
  children: React.ReactNode;
}

export default function DevicePinGate({ children }: DevicePinGateProps) {
  const { user, signOut } = useAuth();
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [justUnlocked, setJustUnlocked] = useState<boolean>(false);
  const [isResettingViaUrl, setIsResettingViaUrl] = useState<boolean>(false);

  useEffect(() => {
    if (!user?.email) {
      setIsLocked(false);
      return;
    }

    // Só permite redefinir o PIN após o Supabase emitir PASSWORD_RECOVERY.
    const params = new URLSearchParams(window.location.search);
    const isPinResetRoute = params.get("reset_pin") === "true";
    if (isPinResetRoute && isPinRecoveryAuthorized(user.email)) {
      setIsResettingViaUrl(true);
      setIsLocked(false);
      return;
    }

    const handleRecoveryAuthorized = (event: Event) => {
      const detail = (event as CustomEvent<{ email?: string }>).detail;
      if (
        isPinResetRoute &&
        detail?.email?.trim().toLowerCase() === user.email.trim().toLowerCase()
      ) {
        setIsResettingViaUrl(true);
        setIsLocked(false);
      }
    };
    window.addEventListener("gm:pin_recovery_authorized", handleRecoveryAuthorized);

    const checkLockStatus = () => {
      const pinActive = isPinSecurityActive(user.email);
      const unlocked = isSessionUnlocked(user.email);
      setIsLocked(pinActive && !unlocked);
    };

    checkLockStatus();

    const handleLockEvent = () => {
      checkLockStatus();
    };

    window.addEventListener("gm:lock_session", handleLockEvent);
    window.addEventListener("storage", handleLockEvent);

    return () => {
      window.removeEventListener("gm:pin_recovery_authorized", handleRecoveryAuthorized);
      window.removeEventListener("gm:lock_session", handleLockEvent);
      window.removeEventListener("storage", handleLockEvent);
    };
  }, [user]);

  const handleUnlock = () => {
    if (user?.email) setSessionUnlocked(true, user.email);
    setIsLocked(false);
    setJustUnlocked(true);
    setTimeout(() => {
      setJustUnlocked(false);
    }, 800);
  };

  const handleResetSuccess = () => {
    if (user?.email) {
      clearPinResetData(user.email);
    }
    // Remove os parâmetros de redefinição da URL sem recarregar a página
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("reset_pin");
      url.searchParams.delete("token");
      url.searchParams.delete("email");
      window.history.replaceState(
        {},
        document.title,
        url.pathname + (url.search ? url.search : "")
      );
    } catch {}

    setIsResettingViaUrl(false);
    handleUnlock();
  };

  const handleCancelAndSignOut = async () => {
    await signOut();
    setIsLocked(false);
    setIsResettingViaUrl(false);
  };

  return (
    <>
      <div
        className={`w-full min-h-screen transition-all duration-700 ease-out ${
          isLocked || isResettingViaUrl
            ? "filter blur-lg pointer-events-none select-none scale-[0.985] origin-center opacity-80"
            : justUnlocked
            ? "animate-fade-in filter blur-none scale-100 opacity-100"
            : ""
        }`}
      >
        {children}
      </div>

      {isResettingViaUrl && user && (
        <PinLockModal
          open={true}
          mode="setup"
          email={user.email}
          userName={user.full_name || user.email.split("@")[0]}
          title="Redefinir PIN de Segurança"
          description="Você acessou pelo link seguro de autorização do e-mail. Crie seu novo PIN de 4 dígitos para este dispositivo."
          onSuccess={handleResetSuccess}
          onCancel={handleCancelAndSignOut}
        />
      )}

      {isLocked && !isResettingViaUrl && user && (
        <PinLockModal
          open={true}
          mode="verify"
          email={user.email}
          userName={user.full_name || user.email.split("@")[0]}
          title="Dispositivo Protegido por PIN"
          description="Este dispositivo possui credenciais salvas protegidas por PIN. Digite os 4 dígitos para continuar."
          onSuccess={handleUnlock}
          onCancel={handleCancelAndSignOut}
        />
      )}
    </>
  );
}
