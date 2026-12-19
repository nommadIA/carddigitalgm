-- =========================================================================
-- CORREÇÃO DA TABELA app_settings
-- Mantém owner opcional sem liberar acesso anônimo aos dados privados.
-- A bio pública deve usar public.public_bio_settings.
-- =========================================================================

ALTER TABLE public.app_settings ALTER COLUMN owner DROP NOT NULL;

REVOKE ALL ON TABLE public.app_settings FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.app_settings TO authenticated, service_role;
