-- ============================================================================
-- CARDDIGITAL GM — ARMAZENAMENTO PRIVADO DO MOTOR DE DOWNLOAD POR USUÁRIO
-- Cada usuário possui apenas o próprio registro (RLS estrito por auth.uid()).
-- Nenhum outro usuário consegue ler ou alterar links, fila ou histórico alheio.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.user_media_downloads (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id uuid NULL,
  user_email text NOT NULL DEFAULT '',
  queues jsonb NOT NULL DEFAULT '{"video":[],"audio":[],"image":[]}'::jsonb,
  urls jsonb NOT NULL DEFAULT '{"video":[""],"audio":[""],"image":[""]}'::jsonb,
  qualities jsonb NOT NULL DEFAULT '{"video":"best","audio":"320k","image":"8k"}'::jsonb,
  mdm_connections integer NOT NULL DEFAULT 8 CHECK (mdm_connections >= 1 AND mdm_connections <= 16),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_media_downloads_tenant
  ON public.user_media_downloads (tenant_id);

ALTER TABLE public.user_media_downloads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.user_media_downloads FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_media_downloads TO authenticated, service_role;

DROP POLICY IF EXISTS "User can select own media downloads" ON public.user_media_downloads;
CREATE POLICY "User can select own media downloads"
  ON public.user_media_downloads
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "User can insert own media downloads" ON public.user_media_downloads;
CREATE POLICY "User can insert own media downloads"
  ON public.user_media_downloads
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "User can update own media downloads" ON public.user_media_downloads;
CREATE POLICY "User can update own media downloads"
  ON public.user_media_downloads
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "User can delete own media downloads" ON public.user_media_downloads;
CREATE POLICY "User can delete own media downloads"
  ON public.user_media_downloads
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
