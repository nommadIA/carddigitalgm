-- ============================================================================
-- CARDDIGITAL GM — WHITE LABEL MULTI-TENANT (VERSÃO SEGURA)
-- Não cria policies públicas de escrita nem concede EXECUTE em todas as funções.
-- Execute após criar tenants e tenant_memberships.
-- ============================================================================

begin;

-- 1) Adiciona tenant_id apenas às tabelas opcionais que já existem.
do $$
declare t text;
begin
  foreach t in array array[
    'budget_actions','budget_notifications','fcm_tokens',
    'market_recent_items','push_send_log','market_transactions'
  ] loop
    if to_regclass(format('public.%I', t)) is not null
       and not exists (
         select 1 from information_schema.columns
         where table_schema='public' and table_name=t and column_name='tenant_id'
       ) then
      execute format(
        'alter table public.%I add column tenant_id uuid references public.tenants(id) on delete cascade',
        t
      );
    end if;
  end loop;
end $$;

-- 2) Helpers seguros.
create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
     and p_tenant_id is not null
     and exists (
       select 1 from public.tenant_memberships m
       where m.tenant_id = p_tenant_id and m.user_id = auth.uid()
     );
$$;

create or replace function public.is_master_admin()
returns boolean language sql stable security definer set search_path = ''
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

-- 3) Tabelas auxiliares isoladas por tenant.
do $$
declare t text; p record;
begin
  foreach t in array array[
    'budget_actions','budget_notifications','market_recent_items','market_transactions'
  ] loop
    if to_regclass(format('public.%I', t)) is not null
       and exists (
         select 1 from information_schema.columns
         where table_schema='public' and table_name=t and column_name='tenant_id'
       ) then
      execute format('alter table public.%I enable row level security', t);
      for p in select policyname from pg_policies where schemaname='public' and tablename=t
      loop execute format('drop policy if exists %I on public.%I', p.policyname, t); end loop;
      execute format('revoke all on public.%I from anon', t);
      execute format('grant select, insert, update, delete on public.%I to authenticated', t);
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.is_master_admin() or public.is_tenant_member(tenant_id))',
        t || '_tenant_select', t
      );
      execute format(
        'create policy %I on public.%I for insert to authenticated with check (public.is_master_admin() or public.is_tenant_member(tenant_id))',
        t || '_tenant_insert', t
      );
      execute format(
        'create policy %I on public.%I for update to authenticated using (public.is_master_admin() or public.is_tenant_member(tenant_id)) with check (public.is_master_admin() or public.is_tenant_member(tenant_id))',
        t || '_tenant_update', t
      );
      execute format(
        'create policy %I on public.%I for delete to authenticated using (public.is_master_admin() or public.is_tenant_member(tenant_id))',
        t || '_tenant_delete', t
      );
    end if;
  end loop;
end $$;

-- 4) Tokens FCM: somente o próprio usuário.
do $$
declare p record;
begin
  if to_regclass('public.fcm_tokens') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema='public' and table_name='fcm_tokens' and column_name='user_id'
     ) then
    alter table public.fcm_tokens enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='fcm_tokens'
    loop execute format('drop policy if exists %I on public.fcm_tokens', p.policyname); end loop;
    revoke all on public.fcm_tokens from anon;
    grant select, insert, update, delete on public.fcm_tokens to authenticated;
    create policy fcm_tokens_own_select on public.fcm_tokens for select to authenticated
      using (user_id = auth.uid() or public.is_master_admin());
    create policy fcm_tokens_own_insert on public.fcm_tokens for insert to authenticated
      with check (user_id = auth.uid());
    create policy fcm_tokens_own_update on public.fcm_tokens for update to authenticated
      using (user_id = auth.uid()) with check (user_id = auth.uid());
    create policy fcm_tokens_own_delete on public.fcm_tokens for delete to authenticated
      using (user_id = auth.uid() or public.is_master_admin());
  end if;
end $$;

-- 5) Logs de push: somente o Master pode consultar; o servidor usa Service Role.
do $$
declare p record;
begin
  if to_regclass('public.push_send_log') is not null then
    alter table public.push_send_log enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='push_send_log'
    loop execute format('drop policy if exists %I on public.push_send_log', p.policyname); end loop;
    revoke all on public.push_send_log from anon, authenticated;
    grant select on public.push_send_log to authenticated;
    create policy push_send_log_master_read on public.push_send_log
      for select to authenticated using (public.is_master_admin());
  end if;
end $$;

-- 6) Perfis e identidade visual do usuário.
do $$
declare p record;
begin
  if to_regclass('public.profiles') is not null then
    alter table public.profiles enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='profiles'
    loop execute format('drop policy if exists %I on public.profiles', p.policyname); end loop;
    revoke all on public.profiles from anon;
    grant select, insert, update on public.profiles to authenticated;
    create policy profiles_own_access on public.profiles for all to authenticated
      using (auth.uid() = id or public.is_master_admin())
      with check (auth.uid() = id or public.is_master_admin());
  end if;

  if to_regclass('public.user_branding') is not null then
    alter table public.user_branding enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='user_branding'
    loop execute format('drop policy if exists %I on public.user_branding', p.policyname); end loop;
    revoke all on public.user_branding from anon;
    grant select, insert, update, delete on public.user_branding to authenticated;
    create policy user_branding_own_access on public.user_branding for all to authenticated
      using (auth.uid() = user_id or public.is_master_admin())
      with check (auth.uid() = user_id or public.is_master_admin());
  end if;

  if to_regclass('public.password_resets') is not null then
    alter table public.password_resets enable row level security;
    revoke all on public.password_resets from anon, authenticated;
  end if;
end $$;

-- 7) Storage: somente arquivos publicados são públicos; uploads exigem dono/tenant.
insert into storage.buckets (id, name, public)
values
  ('branding','branding',true),
  ('tenant-assets','tenant-assets',true),
  ('timbrados','timbrados',true),
  ('avatars','avatars',true)
on conflict (id) do nothing;

drop policy if exists storage_isolation_select on storage.objects;
drop policy if exists storage_isolation_insert on storage.objects;

drop policy if exists "Tenant assets can be uploaded" on storage.objects;
drop policy if exists "Tenant assets can be updated" on storage.objects;
drop policy if exists "Users can upload branding images" on storage.objects;
drop policy if exists "Users can update their branding images" on storage.objects;
drop policy if exists "Users can upload timbrados" on storage.objects;
drop policy if exists "Users can update their timbrados" on storage.objects;
drop policy if exists white_label_public_assets_read on storage.objects;
drop policy if exists white_label_tenant_assets_insert on storage.objects;
drop policy if exists white_label_tenant_assets_update on storage.objects;
drop policy if exists white_label_tenant_assets_delete on storage.objects;
drop policy if exists white_label_user_assets_insert on storage.objects;
drop policy if exists white_label_user_assets_update on storage.objects;
drop policy if exists white_label_user_assets_delete on storage.objects;

create policy white_label_public_assets_read on storage.objects
for select to anon, authenticated
using (bucket_id in ('branding','tenant-assets','timbrados','avatars'));

create policy white_label_tenant_assets_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'tenant-assets'
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy white_label_user_assets_insert on storage.objects
for insert to authenticated
with check (
  bucket_id in ('branding','timbrados','avatars')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);


create policy white_label_tenant_assets_update on storage.objects
for update to authenticated
using (
  bucket_id = 'tenant-assets'
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
)
with check (
  bucket_id = 'tenant-assets'
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy white_label_tenant_assets_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'tenant-assets'
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy white_label_user_assets_update on storage.objects
for update to authenticated
using (
  bucket_id in ('branding','timbrados','avatars')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
)
with check (
  bucket_id in ('branding','timbrados','avatars')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

create policy white_label_user_assets_delete on storage.objects
for delete to authenticated
using (
  bucket_id in ('branding','timbrados','avatars')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

commit;
