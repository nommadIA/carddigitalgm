-- ============================================================================
-- CARD DIGITAL GM — SQL CONSOLIDADO PRÉ-DEPLOY (100% IDEMPOTENTE)
-- Execute no SQL Editor do Supabase (Database -> SQL Editor -> New Query)
--
-- O que este script garante:
--   1. Web Push em tempo real multi-dispositivo (app fechado) via push_subscriptions
--   2. Notificações persistentes + Realtime via user_notifications
--   3. Colunas completas na tabela expenses (recorrência, lembrete e lixeira)
--   4. Tabela app_global_banners + Storage liberado para GIF/MP4/WEBM/MOV (25 MB)
--   5. Publicação Supabase Realtime ativada nas tabelas essenciais
--   6. Reload imediato do cache de schema (PostgREST)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. WEB PUSH MULTI-DISPOSITIVO (APP FECHADO EM TEMPO REAL)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  tenant_id UUID,
  user_email TEXT,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
  platform TEXT NOT NULL DEFAULT 'web',
  user_agent TEXT,
  vapid_public_key TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS user_email TEXT,
  ADD COLUMN IF NOT EXISTS tenant_id UUID,
  ADD COLUMN IF NOT EXISTS vapid_public_key TEXT,
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions (user_id);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_tenant_active
  ON public.push_subscriptions (tenant_id, active)
  WHERE active = TRUE;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_email_lower
  ON public.push_subscriptions (LOWER(user_email))
  WHERE user_email IS NOT NULL AND active = TRUE;

CREATE OR REPLACE FUNCTION public.set_push_subscriptions_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_push_subscriptions_updated_at();

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;

DROP POLICY IF EXISTS "push_subscriptions_select_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_select_own"
  ON public.push_subscriptions
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR (user_email IS NOT NULL AND LOWER(user_email) = LOWER(COALESCE(auth.jwt() ->> 'email', '')))
  );

DROP POLICY IF EXISTS "push_subscriptions_insert_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_insert_own"
  ON public.push_subscriptions
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subscriptions_update_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_update_own"
  ON public.push_subscriptions
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subscriptions_delete_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_delete_own"
  ON public.push_subscriptions
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 2. NOTIFICAÇÕES PERSISTENTES & TEMPO REAL (user_notifications)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID,
  user_email TEXT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT DEFAULT 'system',
  url TEXT DEFAULT '/',
  read BOOLEAN DEFAULT FALSE,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS user_notifications_tenant_created_idx
  ON public.user_notifications (tenant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS user_notifications_email_created_idx
  ON public.user_notifications (LOWER(user_email), created_at DESC);

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_notifications TO authenticated, anon;

DROP POLICY IF EXISTS "user_notifications_allow" ON public.user_notifications;
CREATE POLICY "user_notifications_allow"
  ON public.user_notifications
  FOR ALL
  USING (TRUE)
  WITH CHECK (TRUE);

-- ----------------------------------------------------------------------------
-- 3. COLUNAS ESSENCIAIS EM DESPESAS (expenses)
-- ----------------------------------------------------------------------------
ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS reminder_time TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID;

-- ----------------------------------------------------------------------------
-- 4. BANNERS GLOBAIS (INCLUINDO VITRINE ANIMADA DA TELA DE LOGIN)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_global_banners (
  id TEXT PRIMARY KEY DEFAULT 'global',
  payload JSONB NOT NULL DEFAULT '{"version":1,"slots":{}}'::JSONB,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT app_global_banners_single_row CHECK (id = 'global')
);

INSERT INTO public.app_global_banners (id, payload, updated_by, updated_at)
VALUES ('global', '{"version":1,"slots":{}}'::JSONB, 'gmedificacao@gmail.com', NOW())
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.app_global_banners ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.app_global_banners TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.app_global_banners TO authenticated;

DROP POLICY IF EXISTS "app_global_banners_public_read" ON public.app_global_banners;
CREATE POLICY "app_global_banners_public_read"
  ON public.app_global_banners
  FOR SELECT
  TO anon, authenticated
  USING (TRUE);

-- Libera limites de upload (25 MB) e formatos de vídeo/GIF nos buckets de banners
UPDATE storage.buckets
SET
  public = TRUE,
  file_size_limit = GREATEST(COALESCE(file_size_limit, 0), 26214400),
  allowed_mime_types = NULL
WHERE id IN ('tenant-assets', 'app-branding');

-- ----------------------------------------------------------------------------
-- 5. SUPABASE REALTIME PUBLICATION (TEMPO REAL EM TODOS OS DISPOSITIVOS)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY ARRAY[
      'user_notifications',
      'subscriptions',
      'app_global_banners',
      'app_settings',
      'expenses',
      'budgets'
    ]
    LOOP
      IF EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = tbl
      ) THEN
        BEGIN
          EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
        EXCEPTION WHEN duplicate_object THEN
          NULL;
        END;
      END IF;
    END LOOP;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. RELOAD IMEDIATO DO SCHEMA NO POSTGREST
-- ----------------------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
