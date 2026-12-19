-- ============================================================================
-- CARDDIGITAL GM — WEBSITE / BIO PÚBLICA COM ACESSO CONTROLADO
-- A tabela app_settings contém dados privados. O visitante lê somente a view
-- public_bio_settings; gravações exigem sessão e vínculo com o tenant.
-- ============================================================================

begin;

alter table public.app_settings
  add column if not exists bio_config jsonb default '{}'::jsonb;

-- Garante tenant_id único para upsert. Revise duplicatas antes de executar
-- em bancos com histórico importante; mantém o registro mais recente.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'app_settings_tenant_id_key'
      and conrelid = 'public.app_settings'::regclass
  ) then
    delete from public.app_settings a
    where a.tenant_id is not null
      and a.id not in (
        select distinct on (tenant_id) id
        from public.app_settings
        where tenant_id is not null
        order by tenant_id, updated_at desc nulls last, created_at desc nulls last
      );
    alter table public.app_settings
      add constraint app_settings_tenant_id_key unique (tenant_id);
  end if;
end $$;

create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and p_tenant_id is not null
     and exists (
       select 1 from public.tenant_memberships m
       where m.tenant_id = p_tenant_id and m.user_id = auth.uid()
     );
$$;

create or replace function public.is_master_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and lower(coalesce(auth.jwt() ->> 'email','')) in (
       'gmedificacao@gmail.com',
       'carddigitalgm@gmail.com',
       'gmcomunicacao@gmail.com',
       'admin@carddigital.com'
     );
$$;

revoke all on function public.is_tenant_member(uuid) from public, anon;
revoke all on function public.is_master_admin() from public, anon;
grant execute on function public.is_tenant_member(uuid) to authenticated, service_role;
grant execute on function public.is_master_admin() to authenticated, service_role;

alter table public.app_settings enable row level security;

do $$
declare p record;
begin
  for p in select policyname from pg_policies
    where schemaname='public' and tablename='app_settings'
  loop
    execute format('drop policy if exists %I on public.app_settings', p.policyname);
  end loop;
end $$;

revoke all on public.app_settings from anon;
grant select, insert, update, delete on public.app_settings to authenticated, service_role;

create policy app_settings_select_scoped on public.app_settings
for select to authenticated
using (public.is_master_admin() or owner = auth.uid() or public.is_tenant_member(tenant_id));

create policy app_settings_insert_scoped on public.app_settings
for insert to authenticated
with check (
  public.is_master_admin()
  or (owner = auth.uid() and (tenant_id is null or public.is_tenant_member(tenant_id)))
  or public.is_tenant_member(tenant_id)
);

create policy app_settings_update_scoped on public.app_settings
for update to authenticated
using (public.is_master_admin() or owner = auth.uid() or public.is_tenant_member(tenant_id))
with check (
  public.is_master_admin()
  or (owner = auth.uid() and (tenant_id is null or public.is_tenant_member(tenant_id)))
  or public.is_tenant_member(tenant_id)
);

create policy app_settings_delete_scoped on public.app_settings
for delete to authenticated
using (public.is_master_admin() or owner = auth.uid() or public.is_tenant_member(tenant_id));

-- View pública com allowlist de colunas e remoção de chaves internas do JSON.
create or replace view public.public_bio_settings
with (security_barrier = true)
as
select
  id,
  tenant_id,
  company_name,
  brand_primary,
  brand_accent,
  brand_bg,
  company_logo_url,
  website_logo_url,
  avatar_url,
  pix_key,
  pix_type,
  coalesce(bio_config, '{}'::jsonb)
    - array[
        'mp_orders','mp_orders_updated_at','plans_config',
        'users_registry','users_registry_updated_at',
        'orders','orders_updated_at','admin_notes','private_data'
      ]::text[] as bio_config
from public.app_settings;

revoke all on public.public_bio_settings from public;
grant select on public.public_bio_settings to anon, authenticated;

-- Bucket público somente para leitura dos arquivos que compõem as páginas;
-- upload/edição continuam limitados a membros autenticados do tenant.
insert into storage.buckets (id, name, public)
values ('tenant-assets', 'tenant-assets', true)
on conflict (id) do update set public = true;

drop policy if exists "Allow public read tenant-assets" on storage.objects;
drop policy if exists "Allow auth upload tenant-assets" on storage.objects;
drop policy if exists "Allow auth update tenant-assets" on storage.objects;

create policy "Allow public read tenant-assets" on storage.objects
for select to anon, authenticated
using (bucket_id = 'tenant-assets');

create policy "Allow auth upload tenant-assets" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'tenant-assets'
  and auth.uid() is not null
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
);

create policy "Allow auth update tenant-assets" on storage.objects
for update to authenticated
using (
  bucket_id = 'tenant-assets'
  and auth.uid() is not null
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.is_tenant_member(((storage.foldername(name))[1])::uuid)
)
with check (
  bucket_id = 'tenant-assets'
  and auth.uid() is not null
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.is_tenant_member(((storage.foldername(name))[1])::uuid)
);

commit;

      then public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy "Allow auth update tenant-assets" on storage.objects
for update to authenticated
using (
  bucket_id = 'tenant-assets'
  and auth.uid() is not null
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.is_tenant_member(((storage.foldername(name))[1])::uuid)
)
with check (
  bucket_id = 'tenant-assets'
  and auth.uid() is not null
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.is_tenant_member(((storage.foldername(name))[1])::uuid)
);

commit;
