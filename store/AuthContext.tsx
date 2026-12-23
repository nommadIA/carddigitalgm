import React, { createContext, useContext, useEffect, useMemo, useState, PropsWithChildren } from 'react';
import { supabase, purgeSupabaseAuthStorage } from '../lib/supabase';
import { UserProfile } from '../types';
import { ADMIN_EMAIL, isUserAdminEmail } from '../constants';
import { fetchSettingsSupabase, applySettingsToDOM, DEFAULT_SETTINGS } from '../lib/settings';
import {
  markNewDeviceLoginSession,
  registerOrHeartbeatDeviceSession,
  removeCurrentDeviceOnSignOut,
} from '../lib/deviceSessions';
import { registerOrUpdateUser } from '../lib/adminUsersService';
import { syncUserSubscriptionFromCloud } from '../lib/subscriptionPlans';

export const MASTER_ADMIN_EMAIL = "gmedificacao@gmail.com";
export const MASTER_TENANT_ID = "6f4ee596-eb5e-415f-9189-d571ad85ed95";

export const MASTER_ADMIN_PROFILE: UserProfile = {
  id: MASTER_TENANT_ID,
  email: MASTER_ADMIN_EMAIL,
  full_name: "GM edificação (Master ADM)",
  avatar_url: "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/logo.jpg?t=1790426179060",
  is_admin: true,
  role: 'admin'
};

interface AuthContextType {
  user: UserProfile | null;
  tenantId: string | null;
  loading: boolean;
  checked: boolean;
  isAdmin: boolean;
  signInWithGoogle: () => Promise<void>;
  signUpWithEmail: (email: string, password: string, fullName: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  loginAsMasterAdmin: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: PropsWithChildren) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const checkedRef = React.useRef(false);
  const initializingUserIdRef = React.useRef<string | null | undefined>(undefined);
  const lastUserIdRef = React.useRef<string | null | undefined>(undefined);

  const markChecked = () => {
    checkedRef.current = true;
    setChecked(true);
  };

  const initializeUser = async (sessionUser: any, force = false) => {
    const currentId = sessionUser?.id || null;
    if (!force && checkedRef.current && lastUserIdRef.current === currentId) {
      return;
    }
    if (!force && initializingUserIdRef.current === currentId) {
      return;
    }
    initializingUserIdRef.current = currentId;

    try {
      if (!sessionUser?.email) {
        if (localStorage.getItem("gm_master_admin_session") === "true") {
          lastUserIdRef.current = MASTER_TENANT_ID;
          setUser(MASTER_ADMIN_PROFILE);
          setTenantId(MASTER_TENANT_ID);
          setIsAdmin(true);
          localStorage.setItem("tenant_id", MASTER_TENANT_ID);
          fetchSettingsSupabase(MASTER_TENANT_ID).then((s) => {
            if (s) applySettingsToDOM(s, true, MASTER_TENANT_ID);
          }).catch(() => {});
          return;
        }
        lastUserIdRef.current = null;
        setUser(null);
        setTenantId(null);
        setIsAdmin(false);
        localStorage.removeItem("tenant_id");
        return;
      }
      lastUserIdRef.current = currentId;

      const email = String(sessionUser.email).trim().toLowerCase();
      const userIsAdmin = isUserAdminEmail(email);
      setIsAdmin(userIsAdmin);

      const profile: UserProfile = {
        id: sessionUser.id,
        email,
        full_name: userIsAdmin ? "GM edificação (Master ADM)" : (sessionUser.user_metadata?.full_name || sessionUser.user_metadata?.name),
        avatar_url: userIsAdmin ? "https://hbvqfpqnuzvzcvhnickt.supabase.co/storage/v1/object/public/tenant-assets/6f4ee596-eb5e-415f-9189-d571ad85ed95/logo.jpg?t=1790426179060" : sessionUser.user_metadata?.avatar_url,
        is_admin: userIsAdmin,
        role: userIsAdmin ? 'admin' : 'user'
      };

      setUser(profile);

      if (userIsAdmin) {
        localStorage.setItem("gm_master_admin_session", "true");
        setTenantId(MASTER_TENANT_ID);
        localStorage.setItem("tenant_id", MASTER_TENANT_ID);
        fetchSettingsSupabase(MASTER_TENANT_ID).then((s) => {
          if (s) applySettingsToDOM(s, true, MASTER_TENANT_ID);
        }).catch(() => {});
        return;
      }

      // tenantId via RPC
      let tenants: any = null;
      let error: any = null;
      try {
        let res = await supabase.rpc("get_my_tenants");
        if (res.error && String(res.error?.message || res.error).includes("future")) {
          // Token clock skew: wait 400ms and retry once
          await new Promise((r) => setTimeout(r, 400));
          res = await supabase.rpc("get_my_tenants");
        }
        tenants = res.data;
        error = res.error;
      } catch (err) {
        error = err;
      }

      if (error) {
        const errorMsg = error?.message || String(error);
        const isIgnored = errorMsg.includes("Failed to fetch") || errorMsg.includes("future") || errorMsg.includes("JWT") || errorMsg.includes("tenant_memberships") || errorMsg.includes("42501");
        if (!isIgnored) {
          console.warn("Erro ao buscar tenants:", errorMsg);
        }
        // não trava o app — usa tenant salvo se existir
        const cachedTenant = localStorage.getItem("tenant_id");
        setTenantId(cachedTenant || null);
        return;
      }

      let activeTenantId = tenants?.[0]?.tenant_id as string | undefined;

      if (!activeTenantId) {
        let newTenantId: any = null;
        let createError: any = null;
        try {
          const res = await supabase.rpc("create_tenant", {
            p_name: "Minha Conta"
          });
          newTenantId = res.data;
          createError = res.error;
        } catch (err) {
          createError = err;
        }

        if (createError) {
          const createMsg = createError?.message || String(createError);
          const isIgnored = createMsg.includes("Failed to fetch") || createMsg.includes("tenant_memberships") || createMsg.includes("42501");
          if (!isIgnored) {
            console.warn("Erro ao criar tenant inicial:", createMsg);
          }
          const cachedTenant = localStorage.getItem("tenant_id");
          setTenantId(cachedTenant || null);
          return;
        }
        activeTenantId = newTenantId as any;
      }

      setTenantId(activeTenantId || null);
      if (activeTenantId) {
        localStorage.setItem("tenant_id", activeTenantId);
        fetchSettingsSupabase(activeTenantId).then((s) => {
          if (s) applySettingsToDOM(s, true, activeTenantId);
        }).catch(() => {});
      }

      // Registra/atualiza usuário e sincroniza assinatura da nuvem
      registerOrUpdateUser({
        id: profile.id,
        email,
        name: profile.full_name,
        tenantId: activeTenantId,
      }).catch(() => {});
      syncUserSubscriptionFromCloud(activeTenantId || null, email).catch(() => {});

    } catch (e) {
      console.error("Auth init error:", e);
      setTenantId(null);
      localStorage.removeItem("tenant_id");
    } finally {
      initializingUserIdRef.current = undefined;
      markChecked();
    }
  };

  useEffect(() => {
    let mounted = true;

    // 1. Verificação instantânea do localStorage (Master ADM) para carregar sem delay
    try {
      if (localStorage.getItem("gm_master_admin_session") === "true") {
        lastUserIdRef.current = MASTER_TENANT_ID;
        setUser(MASTER_ADMIN_PROFILE);
        setTenantId(MASTER_TENANT_ID);
        setIsAdmin(true);
        markChecked();
      }
    } catch {}

    // 2. Chamada explícita a getSession (imprescindível no Supabase v2 para não travar em tela preta)
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (mounted) {
        initializeUser(session?.user);
      }
    }).catch(() => {
      if (mounted) {
        markChecked();
      }
    });

    // 3. Ouvinte para eventos de alteração de estado (ignora TOKEN_REFRESHED redundante para evitar recarregamentos em loop)
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        window.location.replace(`${window.location.origin}/update-password`);
        return;
      }
      if (event === 'TOKEN_REFRESHED' && checkedRef.current && session?.user?.id && lastUserIdRef.current === session.user.id) {
        return;
      }
      if (event === 'SIGNED_IN') {
        markNewDeviceLoginSession();
      }
      if (event === 'SIGNED_OUT') {
        if (mounted) initializeUser(null, true);
        return;
      }
      if (mounted) initializeUser(session?.user);
    });

    // 4. Timer de segurança rápido: garante que a tela nunca fique travada carregando
    const safetyTimer = setTimeout(() => {
      if (mounted) {
        markChecked();
      }
    }, 900);

    return () => {
      mounted = false;
      clearTimeout(safetyTimer);
      subscription.unsubscribe();
    };
  }, []);

  const signInWithGoogle = async () => {
    const REDIRECT_URL = `${window.location.origin}/auth/callback`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: REDIRECT_URL,
        queryParams: { access_type: 'offline', prompt: 'consent' }
      }
    });
    if (error) throw error;
  };

  const signInWithPassword = async (email: string, password: string) => {
    markNewDeviceLoginSession();
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password
    });
    if (error) throw error;
  };

  const signUpWithEmail = async (email: string, password: string, fullName: string) => {
    markNewDeviceLoginSession();
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName } }
    });
    if (error) throw error;
  };

  const loginAsMasterAdmin = async () => {
    markNewDeviceLoginSession();
    localStorage.setItem("gm_master_admin_session", "true");
    localStorage.setItem("tenant_id", MASTER_TENANT_ID);
    localStorage.setItem("gm_last_email", MASTER_ADMIN_EMAIL);
    localStorage.setItem("gm.last_email", MASTER_ADMIN_EMAIL);
    setUser(MASTER_ADMIN_PROFILE);
    setTenantId(MASTER_TENANT_ID);
    setIsAdmin(true);
    setChecked(true);
    try {
      const s = await fetchSettingsSupabase(MASTER_TENANT_ID);
      if (s) applySettingsToDOM(s, true, MASTER_TENANT_ID);
    } catch {}
  };

  const performSignOut = async (skipCloudRemoval = false) => {
    try {
      const { cleanupNotificationsOnLogout } = await import("../lib/notificationEngine");
      await cleanupNotificationsOnLogout();
    } catch {}
    if (!skipCloudRemoval && user?.email) {
      await removeCurrentDeviceOnSignOut({
        tenantId,
        userId: user.id,
        email: user.email,
      }).catch(() => {});
    }
    try {
      await supabase.auth.signOut({ scope: "local" });
    } catch {}
    purgeSupabaseAuthStorage();
    localStorage.removeItem("gm_master_admin_session");
    setUser(null);
    setTenantId(null);
    setIsAdmin(false);
    try {
      localStorage.removeItem("tenant_id");
      localStorage.removeItem("gm.settings.cache.v1");
      localStorage.removeItem("gm_colors_dark");
      localStorage.removeItem("gm_button_dark");
      localStorage.removeItem("gm.notifications");
      localStorage.removeItem("gm.isNewUser");
    } catch {}
    applySettingsToDOM(DEFAULT_SETTINGS, false, null);
  };

  const signOut = async () => {
    await performSignOut(false);
  };

  // Heartbeat multi-dispositivo + verificação automática de desvinculação remota (com throttle ULTRACARDDIGITAL)
  useEffect(() => {
    if (!checked || !user?.email) return;
    let active = true;
    let lastSyncAt = 0;

    const syncDevice = async (forceWrite = false) => {
      if (!active || !user?.email) return;
      const now = Date.now();
      if (!forceWrite && now - lastSyncAt < 20000) return;
      lastSyncAt = now;
      try {
        const res = await registerOrHeartbeatDeviceSession({
          tenantId,
          userId: user.id,
          email: user.email,
          forceWrite,
        });
        if (active && res.revoked) {
          try {
            sessionStorage.setItem(
              "gm_session_revoked_notice",
              "Este dispositivo foi desvinculado nas configurações de segurança de outro acesso."
            );
          } catch {}
          await performSignOut(true);
        }
      } catch {}
    };

    void syncDevice(true);

    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void syncDevice(false);
    }, 30000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void syncDevice(false);
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [checked, user?.id, user?.email, tenantId]);

  const value = useMemo(() => ({
    user,
    tenantId,
    loading: !checked,
    checked,
    isAdmin,
    signInWithGoogle,
    signInWithPassword,
    signUpWithEmail,
    loginAsMasterAdmin,
    signOut
  }), [user, tenantId, checked, isAdmin]);

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};