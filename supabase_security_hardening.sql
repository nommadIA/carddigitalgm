-- ============================================================================
-- CARDDIGITAL GM — HARDENING DE SEGURANÇA SUPABASE (RLS)
-- Execute SOMENTE após backup e revisão em ambiente de teste.
-- Substitui policies permissivas dos scripts legados por isolamento multi-tenant.
-- Não altera dados existentes.
-- ============================================================================

begin;

-- 1) Funções auxiliares: nunca considerar visitante anônimo como membro.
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
       select 1
       from public.tenant_memberships m
       where m.tenant_id = p_tenant_id
         and m.user_id = auth.uid()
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
     and lower(coalesce(auth.jwt() ->> 'email', '')) in (
       'gmedificacao@gmail.com',
       'carddigitalgm@gmail.com',
       'gmcomunicacao@gmail.com',
       'admin@carddigital.com'
     );
$$;

revoke all on function public.is_tenant_member(uuid) from public, anon;
grant execute on function public.is_tenant_member(uuid) to authenticated, service_role;
revoke all on function public.is_master_admin() from public, anon;
grant execute on function public.is_master_admin() to authenticated, service_role;

-- 2) Tenants e vínculos: o usuário só enxerga seus próprios vínculos/tenants.
alter table public.tenants enable row level security;
alter table public.tenant_memberships enable row level security;

do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='tenants'
  loop execute format('drop policy if exists %I on public.tenants', p.policyname); end loop;
  for p in select policyname from pg_policies where schemaname='public' and tablename='tenant_memberships'
  loop execute format('drop policy if exists %I on public.tenant_memberships', p.policyname); end loop;
end $$;

revoke all on public.tenants, public.tenant_memberships from anon;
revoke insert, update, delete on public.tenants from authenticated;
revoke insert, update, delete on public.tenant_memberships from authenticated;
grant select on public.tenants, public.tenant_memberships to authenticated;

create policy tenants_select_member on public.tenants
for select to authenticated
using (public.is_master_admin() or public.is_tenant_member(id));

create policy memberships_select_self on public.tenant_memberships
for select to authenticated
using (user_id = auth.uid() or public.is_master_admin());

-- 3) Configurações: acesso limitado ao tenant, proprietário autenticado ou master.
alter table public.app_settings enable row level security;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='app_settings'
  loop execute format('drop policy if exists %I on public.app_settings', p.policyname); end loop;
end $$;

revoke all on public.app_settings from anon;
grant select, insert, update, delete on public.app_settings to authenticated;

create policy app_settings_select_scoped on public.app_settings
for select to authenticated
using (
  public.is_master_admin()
  or (owner = auth.uid())
  or public.is_tenant_member(tenant_id)
);

create policy app_settings_insert_scoped on public.app_settings
for insert to authenticated
with check (
  public.is_master_admin()
  or (owner = auth.uid() and (tenant_id is null or public.is_tenant_member(tenant_id)))
  or public.is_tenant_member(tenant_id)
);

create policy app_settings_update_scoped on public.app_settings
for update to authenticated
using (
  public.is_master_admin()
  or owner = auth.uid()
  or public.is_tenant_member(tenant_id)
)
with check (
  public.is_master_admin()
  or (owner = auth.uid() and (tenant_id is null or public.is_tenant_member(tenant_id)))
  or public.is_tenant_member(tenant_id)
);

create policy app_settings_delete_scoped on public.app_settings
for delete to authenticated
using (public.is_master_admin() or owner = auth.uid() or public.is_tenant_member(tenant_id));

-- A bio pública não deve consultar app_settings diretamente: a tabela contém
-- dados administrativos, registros de pedidos e configurações privadas.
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
        'mp_orders',
        'mp_orders_updated_at',
        'plans_config',
        'users_registry',
        'users_registry_updated_at',
        'orders',
        'orders_updated_at',
        'admin_notes',
        'private_data'
      ]::text[] as bio_config
from public.app_settings;

revoke all on public.public_bio_settings from public;
grant select on public.public_bio_settings to anon, authenticated;

-- 4) Tabelas operacionais com tenant_id: CRUD apenas por membro do tenant.
do $$
declare
  t text;
  p record;
  tables text[] := array[
    'clients','budgets','expenses','notes','market_items','market_wallet',
    'shopping_items','market_transactions','finance_monthly_archives','finance_reports'
  ];
begin
  foreach t in array tables loop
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

-- 5) Itens de orçamento: autorização herdada do orçamento pai.
do $$
declare p record;
begin
  if to_regclass('public.budget_items') is not null then
    alter table public.budget_items enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='budget_items'
    loop execute format('drop policy if exists %I on public.budget_items', p.policyname); end loop;
    revoke all on public.budget_items from anon;
    grant select, insert, update, delete on public.budget_items to authenticated;

    create policy budget_items_select_scoped on public.budget_items
    for select to authenticated using (
      public.is_master_admin() or exists (
        select 1 from public.budgets b
        where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id)
      )
    );
    create policy budget_items_insert_scoped on public.budget_items
    for insert to authenticated with check (
      public.is_master_admin() or exists (
        select 1 from public.budgets b
        where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id)
      )
    );
    create policy budget_items_update_scoped on public.budget_items
    for update to authenticated using (
      public.is_master_admin() or exists (
        select 1 from public.budgets b
        where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id)
      )
    ) with check (
      public.is_master_admin() or exists (
        select 1 from public.budgets b
        where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id)
      )
    );
    create policy budget_items_delete_scoped on public.budget_items
    for delete to authenticated using (
      public.is_master_admin() or exists (
        select 1 from public.budgets b
        where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id)
      )
    );
  end if;
end $$;

-- 6) Assinaturas: usuários leem apenas o próprio registro.
-- Usuário comum só pode criar/atualizar seu período de teste/solicitação;
-- ativação, renovação, status ativo e alteração de plano ficam com o Master/RPC.
alter table public.subscriptions enable row level security;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='subscriptions'
  loop execute format('drop policy if exists %I on public.subscriptions', p.policyname); end loop;
end $$;

revoke all on public.subscriptions from anon;
grant select, insert, update, delete on public.subscriptions to authenticated;

create policy subscriptions_select_scoped on public.subscriptions
for select to authenticated
using (
  public.is_master_admin()
  or lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
  or public.is_tenant_member(tenant_id)
);

create policy subscriptions_insert_scoped on public.subscriptions
for insert to authenticated
with check (
  public.is_master_admin()
  or (
    lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
    and user_id = auth.uid()
    and plan_id = 'intermediario'
    and status = 'teste'
    and expires_at <= now() + interval '8 days'
    and (tenant_id is null or public.is_tenant_member(tenant_id))
  )
);

create policy subscriptions_update_scoped on public.subscriptions
for update to authenticated
using (
  public.is_master_admin()
  or (
    lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
    and user_id = auth.uid()
    and status in ('teste','solicitou_liberacao')
  )
)
with check (
  public.is_master_admin()
  or (
    lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
    and user_id = auth.uid()
    and plan_id = 'intermediario'
    and status in ('teste','solicitou_liberacao')
    and expires_at <= now() + interval '8 days'
    and (tenant_id is null or public.is_tenant_member(tenant_id))
  )
);

create policy subscriptions_delete_admin_only on public.subscriptions
for delete to authenticated using (public.is_master_admin());

-- 7) Notificações: leitura do próprio e-mail; notificações gerais do tenant
-- somente quando user_email for NULL. O backend Service Role mantém envio.
do $$
declare p record;
begin
  if to_regclass('public.user_notifications') is not null then
    alter table public.user_notifications enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='user_notifications'
    loop execute format('drop policy if exists %I on public.user_notifications', p.policyname); end loop;
    revoke all on public.user_notifications from anon;
    revoke all on public.user_notifications from authenticated;
    grant select on public.user_notifications to authenticated;
    grant update (read) on public.user_notifications to authenticated;

    create policy user_notifications_select_scoped on public.user_notifications
    for select to authenticated using (
      public.is_master_admin()
      or lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
      or (user_email is null and public.is_tenant_member(tenant_id))
    );
    create policy user_notifications_update_own_read on public.user_notifications
    for update to authenticated
    using (
      lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
      or (user_email is null and public.is_tenant_member(tenant_id))
    )
    with check (
      lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
      or (user_email is null and public.is_tenant_member(tenant_id))
    );
  end if;
end $$;

-- 8) Catálogo global e banners: leitura pública, escrita administrativa.
do $$
declare p record;
begin
  if to_regclass('public.market_catalog_items') is not null then
    alter table public.market_catalog_items enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='market_catalog_items'
    loop execute format('drop policy if exists %I on public.market_catalog_items', p.policyname); end loop;
    revoke insert, update, delete on public.market_catalog_items from anon, authenticated;
    grant select on public.market_catalog_items to anon, authenticated;
    create policy market_catalog_public_read on public.market_catalog_items
    for select to anon, authenticated using (true);
    grant insert, update, delete on public.market_catalog_items to authenticated;
    create policy market_catalog_admin_write on public.market_catalog_items
    for all to authenticated using (public.is_master_admin())
    with check (public.is_master_admin());
  end if;

  if to_regclass('public.app_global_banners') is not null then
    alter table public.app_global_banners enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='app_global_banners'
    loop execute format('drop policy if exists %I on public.app_global_banners', p.policyname); end loop;
    revoke insert, update, delete on public.app_global_banners from anon, authenticated;
    grant select on public.app_global_banners to anon, authenticated;
    create policy app_global_banners_public_read on public.app_global_banners
    for select to anon, authenticated using (true);
    grant insert, update, delete on public.app_global_banners to authenticated;
    create policy app_global_banners_admin_write on public.app_global_banners
    for all to authenticated using (public.is_master_admin())
    with check (public.is_master_admin());
  end if;
end $$;

-- 9) Storage: leitura pública dos arquivos publicados; escrita somente pelo dono
-- da pasta ou por membro do tenant. Remove policies antigas com WITH CHECK (true).
alter table storage.objects enable row level security;

drop policy if exists "Tenant assets are public" on storage.objects;
drop policy if exists "Tenant assets can be uploaded" on storage.objects;
drop policy if exists "Tenant assets can be updated" on storage.objects;
drop policy if exists "Branding images are public" on storage.objects;
drop policy if exists "Users can upload branding images" on storage.objects;
drop policy if exists "Users can update their branding images" on storage.objects;
drop policy if exists "Timbrados are public" on storage.objects;
drop policy if exists "Users can upload timbrados" on storage.objects;
drop policy if exists "Users can update their timbrados" on storage.objects;
drop policy if exists gm_public_assets_read on storage.objects;
drop policy if exists gm_tenant_assets_insert on storage.objects;
drop policy if exists gm_tenant_assets_update on storage.objects;
drop policy if exists gm_tenant_assets_delete on storage.objects;
drop policy if exists gm_user_assets_insert on storage.objects;
drop policy if exists gm_user_assets_update on storage.objects;
drop policy if exists gm_user_assets_delete on storage.objects;

create policy gm_public_assets_read on storage.objects
for select to anon, authenticated
using (bucket_id in ('tenant-assets','branding','timbrados'));

create policy gm_tenant_assets_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'tenant-assets'
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy gm_tenant_assets_update on storage.objects
for update to authenticated
using (
  bucket_id = 'tenant-assets'
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
)
with check (
  bucket_id = 'tenant-assets'
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy gm_tenant_assets_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'tenant-assets'
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then public.is_master_admin()
        or public.is_tenant_member(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy gm_user_assets_insert on storage.objects
for insert to authenticated
with check (
  bucket_id in ('branding','timbrados')
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

create policy gm_user_assets_update on storage.objects
for update to authenticated
using (
  bucket_id in ('branding','timbrados')
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
)
with check (
  bucket_id in ('branding','timbrados')
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

create policy gm_user_assets_delete on storage.objects
for delete to authenticated
using (
  bucket_id in ('branding','timbrados')
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.

      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

-- 10) PIN para exclusão definitiva: hash isolado por tenant e RPCs com escopo.
-- Não usa mais a senha padrão pública do legado app_security.
create table if not exists public.tenant_security (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.tenant_security enable row level security;
revoke all on public.tenant_security from public, anon, authenticated;

create or replace function public.set_delete_password(new_pass text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare
  v_tenant_id uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;
  if new_pass is null or length(trim(new_pass)) < 4 or length(trim(new_pass)) > 128 then
    raise exception 'invalid_password_length';
  end if;

  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id
    from public.tenant_memberships m
    where m.user_id = auth.uid()
    order by m.created_at asc
    limit 1;
  end if;

  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;

  insert into public.tenant_security (tenant_id, pin_hash, updated_at)
  values (v_tenant_id, crypt(trim(new_pass), gen_salt('bf')), now())
  on conflict (tenant_id) do update
    set pin_hash = excluded.pin_hash, updated_at = excluded.updated_at;

  return 'ok';
end;
$;

create or replace function public.hard_delete_client(p_client_id uuid, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare v_tenant_id uuid; v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id from public.tenant_memberships m
    where m.user_id = auth.uid() order by m.created_at asc limit 1;
  end if;
  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  select s.pin_hash into v_hash from public.tenant_security s where s.tenant_id = v_tenant_id;
  if v_hash is null or v_hash <> crypt(coalesce(p_password,''), v_hash) then
    raise exception 'invalid_app_password';
  end if;
  delete from public.clients where id = p_client_id and tenant_id = v_tenant_id;
  if not found then raise exception 'record_not_found_or_forbidden'; end if;
  return 'ok';
end;
$;

create or replace function public.hard_delete_budget(p_budget_id uuid, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare v_tenant_id uuid; v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id from public.tenant_memberships m
    where m.user_id = auth.uid() order by m.created_at asc limit 1;
  end if;
  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  select s.pin_hash into v_hash from public.tenant_security s where s.tenant_id = v_tenant_id;
  if v_hash is null or v_hash <> crypt(coalesce(p_password,''), v_hash) then
    raise exception 'invalid_app_password';
  end if;
  delete from public.budgets where id = p_budget_id and tenant_id = v_tenant_id;
  if not found then raise exception 'record_not_found_or_forbidden'; end if;
  return 'ok';
end;
$;

create or replace function public.hard_delete_expense(p_expense_id uuid, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare v_tenant_id uuid; v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id from public.tenant_memberships m
    where m.user_id = auth.uid() order by m.created_at asc limit 1;
  end if;
  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  select s.pin_hash into v_hash from public.tenant_security s where s.tenant_id = v_tenant_id;
  if v_hash is null or v_hash <> crypt(coalesce(p_password,''), v_hash) then
    raise exception 'invalid_app_password';
  end if;
  delete from public.expenses where id = p_expense_id and tenant_id = v_tenant_id;
  if not found then raise exception 'record_not_found_or_forbidden'; end if;
  return 'ok';
end;
$;

create or replace function public.hard_delete_clients_trash(pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare v_tenant_id uuid; v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id from public.tenant_memberships m
    where m.user_id = auth.uid() order by m.created_at asc limit 1;
  end if;
  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  select s.pin_hash into v_hash from public.tenant_security s where s.tenant_id = v_tenant_id;
  if v_hash is null or v_hash <> crypt(coalesce(pin,''), v_hash) then
    raise exception 'invalid_app_password';
  end if;
  delete from public.clients where tenant_id = v_tenant_id and deleted_at is not null;
  return 'ok';
end;
$;

create or replace function public.hard_delete_budgets_trash(pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare v_tenant_id uuid; v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id from public.tenant_memberships m
    where m.user_id = auth.uid() order by m.created_at asc limit 1;
  end if;
  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  select s.pin_hash into v_hash from public.tenant_security s where s.tenant_id = v_tenant_id;
  if v_hash is null or v_hash <> crypt(coalesce(pin,''), v_hash) then
    raise exception 'invalid_app_password';
  end if;
  delete from public.budgets where tenant_id = v_tenant_id and deleted_at is not null;
  return 'ok';
end;
$;

create or replace function public.hard_delete_expenses_trash(pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare v_tenant_id uuid; v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id from public.tenant_memberships m
    where m.user_id = auth.uid() order by m.created_at asc limit 1;
  end if;
  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  select s.pin_hash into v_hash from public.tenant_security s where s.tenant_id = v_tenant_id;
  if v_hash is null or v_hash <> crypt(coalesce(pin,''), v_hash) then
    raise exception 'invalid_app_password';
  end if;
  delete from public.expenses where tenant_id = v_tenant_id and deleted_at is not null;
  return 'ok';
end;
$;

create or replace function public.hard_delete_trash(pin text)
returns text
language plpgsql
security definer
set search_path = ''
as $
declare v_tenant_id uuid; v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if public.is_master_admin() then
    v_tenant_id := '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;
  else
    select m.tenant_id into v_tenant_id from public.tenant_memberships m
    where m.user_id = auth.uid() order by m.created_at asc limit 1;
  end if;
  if v_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(v_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  select s.pin_hash into v_hash from public.tenant_security s where s.tenant_id = v_tenant_id;
  if v_hash is null or v_hash <> crypt(coalesce(pin,''), v_hash) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.clients where tenant_id = v_tenant_id and deleted_at is not null;
  delete from public.budgets where tenant_id = v_tenant_id and deleted_at is not null;
  delete from public.expenses where tenant_id = v_tenant_id and deleted_at is not null;
  if to_regclass('public.shopping_items') is not null then
    execute 'delete from public.shopping_items where tenant_id = $1 and deleted_at is not null'
      using v_tenant_id;
  end if;
  return 'ok';
end;
$;

revoke all on function public.set_delete_password(text) from public, anon;
revoke all on function public.hard_delete_client(uuid, text) from public, anon;
revoke all on function public.hard_delete_budget(uuid, text) from public, anon;
revoke all on function public.hard_delete_expense(uuid, text) from public, anon;
revoke all on function public.hard_delete_clients_trash(text) from public, anon;
revoke all on function public.hard_delete_budgets_trash(text) from public, anon;
revoke all on function public.hard_delete_expenses_trash(text) from public, anon;
revoke all on function public.hard_delete_trash(text) from public, anon;

grant execute on function public.set_delete_password(text) to authenticated;
grant execute on function public.hard_delete_client(uuid, text) to authenticated;
grant execute on function public.hard_delete_budget(uuid, text) to authenticated;
grant execute on function public.hard_delete_expense(uuid, text) to authenticated;
grant execute on function public.hard_delete_clients_trash(text) to authenticated;
grant execute on function public.hard_delete_budgets_trash(text) to authenticated;
grant execute on function public.hard_delete_expenses_trash(text) to authenticated;
grant execute on function public.hard_delete_trash(text) to authenticated;

-- 11) Dados de segurança: nunca disponibilizar hashes de PIN/senha ao navegador.
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.
