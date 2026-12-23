-- ============================================================================
-- CARD DIGITAL GM - LOGO OFICIAL DO APP (BRANDING GLOBAL)
-- Execute este script no SQL Editor do seu Supabase (Database -> SQL Editor).
-- Script 100% idempotente (pode ser executado com segurança mais de uma vez).
--
-- Permissões aplicadas:
--   - LEITURA (SELECT): Liberada para TODOS os usuários (inclusive tela de login)
--   - ESCRITA (INSERT/UPDATE/DELETE): Exclusiva da conta ADM Master (gmedificacao@gmail.com)
-- ============================================================================

-- 1. Tabela global de identidade visual oficial do aplicativo (linha única 'global')
create table if not exists public.official_app_branding (
  id text primary key default 'global',
  menu_logo_url text,
  footer_logo_url text,
  favicon_url text,
  intro_logo_url text,
  login_top_logo_url text,
  intro_video_mobile_url text,
  intro_video_desktop_url text,
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint official_app_branding_single_row check (id = 'global')
);

-- Garante compatibilidade idempotente com bancos já criados
alter table public.official_app_branding
  add column if not exists intro_video_mobile_url text,
  add column if not exists intro_video_desktop_url text;

-- Garante que o registro inicial global exista
insert into public.official_app_branding (id, updated_by, updated_at)
values ('global', 'gmedificacao@gmail.com', now())
on conflict (id) do nothing;

-- 2. Função auxiliar segura para validar se o usuário autenticado é o ADM Master
create or replace function public.is_official_branding_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in (
    'gmedificacao@gmail.com',
    'admin@carddigital.com'
  );
$$;

-- 3. Row Level Security (RLS) na tabela public.official_app_branding
alter table public.official_app_branding enable row level security;

-- Permissões de leitura para todos (anon + authenticated) e escrita apenas autenticada (filtrada por RLS)
revoke all on public.official_app_branding from anon, authenticated;
grant select on public.official_app_branding to anon, authenticated;
grant insert, update, delete on public.official_app_branding to authenticated;

drop policy if exists "official_branding_public_read" on public.official_app_branding;
create policy "official_branding_public_read"
  on public.official_app_branding
  for select
  to anon, authenticated
  using (true);

drop policy if exists "official_branding_admin_insert" on public.official_app_branding;
create policy "official_branding_admin_insert"
  on public.official_app_branding
  for insert
  to authenticated
  with check (public.is_official_branding_admin());

drop policy if exists "official_branding_admin_update" on public.official_app_branding;
create policy "official_branding_admin_update"
  on public.official_app_branding
  for update
  to authenticated
  using (public.is_official_branding_admin())
  with check (public.is_official_branding_admin());

drop policy if exists "official_branding_admin_delete" on public.official_app_branding;
create policy "official_branding_admin_delete"
  on public.official_app_branding
  for delete
  to authenticated
  using (public.is_official_branding_admin());

-- 4. Bucket público dedicado no Supabase Storage para arquivos SVG / EPS / PNG / MP4 oficiais
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'app-branding',
  'app-branding',
  true,
  15728640, -- 15 MB
  array[
    'image/svg+xml',
    'application/postscript',
    'application/eps',
    'application/x-eps',
    'image/eps',
    'image/x-eps',
    'application/octet-stream',
    'image/png',
    'image/webp',
    'image/x-icon',
    'image/vnd.microsoft.icon',
    'video/mp4',
    'video/webm'
  ]
)
on conflict (id) do update set
  public = true,
  file_size_limit = 15728640,
  allowed_mime_types = excluded.allowed_mime_types;

-- 5. Políticas RLS do Storage: leitura pública para todos, escrita exclusiva do ADM Master
drop policy if exists "app_branding_storage_public_read" on storage.objects;
create policy "app_branding_storage_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'app-branding');

drop policy if exists "app_branding_storage_admin_insert" on storage.objects;
create policy "app_branding_storage_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'app-branding'
    and public.is_official_branding_admin()
  );

drop policy if exists "app_branding_storage_admin_update" on storage.objects;
create policy "app_branding_storage_admin_update"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'app-branding'
    and public.is_official_branding_admin()
  )
  with check (
    bucket_id = 'app-branding'
    and public.is_official_branding_admin()
  );

drop policy if exists "app_branding_storage_admin_delete" on storage.objects;
create policy "app_branding_storage_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'app-branding'
    and public.is_official_branding_admin()
  );

-- 6. Ativa sincronização em tempo real (Realtime) para propagar alterações a todos os usuários
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.official_app_branding;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;
