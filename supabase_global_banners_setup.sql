-- ============================================================================
-- CARD DIGITAL GM - BANNERS GLOBAIS (TOPO DAS PÁGINAS + CARDS ANIMADOS INÍCIO)
-- Execute este script no SQL Editor do Supabase caso deseje tabela dedicada.
-- Script 100% idempotente.
--
-- Permissões aplicadas:
--   - LEITURA (SELECT): Liberada para TODOS os usuários do app
--   - ESCRITA (INSERT/UPDATE/DELETE): Exclusiva da conta ADM Master
-- ============================================================================

create table if not exists public.app_global_banners (
  id text primary key default 'global',
  payload jsonb not null default '{"version":1,"slots":{}}'::jsonb,
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint app_global_banners_single_row check (id = 'global')
);

insert into public.app_global_banners (id, payload, updated_by, updated_at)
values ('global', '{"version":1,"slots":{}}'::jsonb, 'gmedificacao@gmail.com', now())
on conflict (id) do nothing;

alter table public.app_global_banners enable row level security;

revoke all on public.app_global_banners from anon, authenticated;
grant select on public.app_global_banners to anon, authenticated;
grant insert, update, delete on public.app_global_banners to authenticated;

drop policy if exists "app_global_banners_public_read" on public.app_global_banners;
create policy "app_global_banners_public_read"
  on public.app_global_banners
  for select
  to anon, authenticated
  using (true);

drop policy if exists "app_global_banners_admin_insert" on public.app_global_banners;
create policy "app_global_banners_admin_insert"
  on public.app_global_banners
  for insert
  to authenticated
  with check (public.is_official_branding_admin());

drop policy if exists "app_global_banners_admin_update" on public.app_global_banners;
create policy "app_global_banners_admin_update"
  on public.app_global_banners
  for update
  to authenticated
  using (public.is_official_branding_admin())
  with check (public.is_official_branding_admin());

drop policy if exists "app_global_banners_admin_delete" on public.app_global_banners;
create policy "app_global_banners_admin_delete"
  on public.app_global_banners
  for delete
  to authenticated
  using (public.is_official_branding_admin());

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.app_global_banners;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;
