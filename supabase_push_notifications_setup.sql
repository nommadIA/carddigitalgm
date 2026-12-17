-- =========================================================================
-- CardDigital GM — Tabela de Assinaturas Web Push (Camada 3 · App Fechado)
-- Execute este script no SQL Editor do seu projeto Supabase
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  tenant_id uuid,
  user_email text,
  endpoint text NOT NULL UNIQUE,
  p256dh text NOT NULL,
  auth text NOT NULL,
  timezone text NOT NULL DEFAULT 'America/Sao_Paulo',
  platform text NOT NULL DEFAULT 'web',
  user_agent text,
  vapid_public_key text,
  reminders_json jsonb DEFAULT '[]'::jsonb,
  fired_keys_json jsonb DEFAULT '{}'::jsonb,
  muted boolean NOT NULL DEFAULT false,
  last_cron_check_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Migração idempotente para bases já criadas anteriormente
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS user_email text;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS reminders_json jsonb DEFAULT '[]'::jsonb;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS fired_keys_json jsonb DEFAULT '{}'::jsonb;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS muted boolean NOT NULL DEFAULT false;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS last_cron_check_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
  ON public.push_subscriptions (user_id);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_tenant_id
  ON public.push_subscriptions (tenant_id);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_email
  ON public.push_subscriptions (lower(user_email));

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_active
  ON public.push_subscriptions (active)
  WHERE active = true;

-- Atualiza updated_at automaticamente
CREATE OR REPLACE FUNCTION public.set_push_subscriptions_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_push_subscriptions_updated_at();

-- Segurança (Row Level Security — cada usuário gerencia apenas os seus dispositivos)
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "push_subscriptions_select_own" ON public.push_subscriptions;
CREATE POLICY "push_subscriptions_select_own"
  ON public.push_subscriptions
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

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
