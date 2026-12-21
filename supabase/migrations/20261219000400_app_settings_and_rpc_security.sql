-- CardDigital GM: hardening app_settings and privileged SECURITY DEFINER RPCs.
-- Review-only migration. Do not apply to production until the PR is reviewed and tested.

begin;

-- app_security was originally a single legacy row (id DEFAULT 1) and a trigger
-- mirrored PIN/password hashes. Convert it safely to independent per-user hashes.
-- Keep the legacy row intact while allowing one row per authenticated user.
create sequence if not exists public.app_security_id_seq;
select setval(
  'public.app_security_id_seq',
  coalesce((select max(id) from public.app_security), 1),
  exists (select 1 from public.app_security)
);
alter table public.app_security alter column id
  set default nextval('public.app_security_id_seq'::regclass);
alter sequence public.app_security_id_seq owned by public.app_security.id;
alter table public.app_security alter column pin_hash drop not null;
drop trigger if exists trg_sync_app_security_hash_cols on public.app_security;

-- app_settings contains tenant-specific business data. Remove every legacy policy
-- (several permissive policies used to OR together and bypass tenant isolation).
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = 'app_settings'
  loop
    execute format('drop policy if exists %I on public.app_settings', p.policyname);
  end loop;
end $$;

alter table public.app_settings enable row level security;

create policy app_settings_select_member
on public.app_settings for select to authenticated
using (
  (tenant_id is null and owner = (select auth.uid()))
  or (tenant_id is not null and public.is_tenant_member(tenant_id))
);

create policy app_settings_insert_admin
on public.app_settings for insert to authenticated
with check (
  (owner = (select auth.uid()) and tenant_id is null)
  or (tenant_id is not null and public.is_tenant_admin(tenant_id))
);

create policy app_settings_update_admin
on public.app_settings for update to authenticated
using (
  (tenant_id is null and owner = (select auth.uid()))
  or (tenant_id is not null and public.is_tenant_admin(tenant_id))
)
with check (
  (tenant_id is null and owner = (select auth.uid()))
  or (tenant_id is not null and public.is_tenant_admin(tenant_id))
);

create policy app_settings_delete_admin
on public.app_settings for delete to authenticated
using (
  (tenant_id is not null and public.is_tenant_admin(tenant_id))
  or (tenant_id is null and owner = (select auth.uid()) and public.is_master_admin())
);

revoke all on table public.app_settings from public, anon;
revoke all on table public.app_settings from authenticated;
grant select, insert, update, delete on table public.app_settings to authenticated;
grant all on table public.app_settings to service_role;

-- Publish only an explicit, sanitized projection of bio settings.
-- A SECURITY DEFINER view over app_settings bypasses its RLS and was flagged
-- by the database advisor. Replace it with a dedicated public-data table.
drop view if exists public.public_bio_settings;

create table public.public_bio_settings (
  id uuid primary key,
  tenant_id uuid,
  company_name text,
  brand_primary text,
  brand_accent text,
  brand_bg text,
  company_logo_url text,
  website_logo_url text,
  avatar_url text,
  pix_key text,
  pix_type text,
  bio_config jsonb not null default '{}'::jsonb
);

alter table public.public_bio_settings enable row level security;
create policy public_bio_settings_read_public
on public.public_bio_settings
for select
to anon, authenticated
using (true);

revoke all on table public.public_bio_settings from public, anon, authenticated;
grant select on table public.public_bio_settings to anon, authenticated, service_role;

create or replace function public.sync_public_bio_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'DELETE' then
    delete from public.public_bio_settings where id = old.id;
    return old;
  end if;

  insert into public.public_bio_settings (
    id, tenant_id, company_name, brand_primary, brand_accent, brand_bg,
    company_logo_url, website_logo_url, avatar_url, pix_key, pix_type, bio_config
  )
  values (
    new.id, new.tenant_id, new.company_name, new.brand_primary, new.brand_accent,
    new.brand_bg, new.company_logo_url, new.website_logo_url, new.avatar_url,
    new.pix_key, new.pix_type,
    coalesce(new.bio_config, '{}'::jsonb) - array[
      'mp_orders', 'mp_orders_updated_at', 'plans_config', 'users_registry',
      'users_registry_updated_at', 'orders', 'orders_updated_at',
      'admin_notes', 'private_data'
    ]::text[]
  )
  on conflict (id) do update set
    tenant_id = excluded.tenant_id,
    company_name = excluded.company_name,
    brand_primary = excluded.brand_primary,
    brand_accent = excluded.brand_accent,
    brand_bg = excluded.brand_bg,
    company_logo_url = excluded.company_logo_url,
    website_logo_url = excluded.website_logo_url,
    avatar_url = excluded.avatar_url,
    pix_key = excluded.pix_key,
    pix_type = excluded.pix_type,
    bio_config = excluded.bio_config;

  return new;
end;
$function$;

revoke all on function public.sync_public_bio_settings() from public, anon, authenticated;

drop trigger if exists trg_sync_public_bio_settings on public.app_settings;
create trigger trg_sync_public_bio_settings
after insert or update or delete on public.app_settings
for each row execute function public.sync_public_bio_settings();

insert into public.public_bio_settings (
  id, tenant_id, company_name, brand_primary, brand_accent, brand_bg,
  company_logo_url, website_logo_url, avatar_url, pix_key, pix_type, bio_config
)
select
  id, tenant_id, company_name, brand_primary, brand_accent, brand_bg,
  company_logo_url, website_logo_url, avatar_url, pix_key, pix_type,
  coalesce(bio_config, '{}'::jsonb) - array[
    'mp_orders', 'mp_orders_updated_at', 'plans_config', 'users_registry',
    'users_registry_updated_at', 'orders', 'orders_updated_at',
    'admin_notes', 'private_data'
  ]::text[]
from public.app_settings
on conflict (id) do update set
  tenant_id = excluded.tenant_id,
  company_name = excluded.company_name,
  brand_primary = excluded.brand_primary,
  brand_accent = excluded.brand_accent,
  brand_bg = excluded.brand_bg,
  company_logo_url = excluded.company_logo_url,
  website_logo_url = excluded.website_logo_url,
  avatar_url = excluded.avatar_url,
  pix_key = excluded.pix_key,
  pix_type = excluded.pix_type,
  bio_config = excluded.bio_config;

-- Remove anonymous execution from SECURITY DEFINER functions by default.
-- Public budget sharing is the only intentional anonymous RPC pair retained here.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and p.proname not in ('get_public_budget', 'public_budget_decision')
  loop
    execute format('revoke execute on function %s from public, anon', f.signature);
  end loop;
end $$;

revoke all on function public.get_public_budget(uuid) from public;
revoke all on function public.public_budget_decision(uuid, text, text, text, text) from public;
grant execute on function public.get_public_budget(uuid) to anon, authenticated, service_role;
grant execute on function public.public_budget_decision(uuid, text, text, text, text) to anon, authenticated, service_role;

-- Pin search_path on authenticated helper RPCs before restoring their grants.
alter function public.current_tenant_id() set search_path = '';
alter function public.get_my_tenants() set search_path = '';
alter function public.dashboard_overview_summary(uuid) set search_path = '';
alter function public.finance_archive_month(uuid, date) set search_path = '';
alter function public.is_tenant_member(uuid) set search_path = '';
alter function public.is_tenant_admin(uuid) set search_path = '';
alter function public.is_master_admin() set search_path = '';

-- Harden legacy dashboard and wallet RPCs before exposing them to authenticated users.
create or replace function public.calc_budget_total_final(p_budget_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tenant_id uuid;
  v_subtotal numeric;
  v_discount_value numeric;
  v_discount_type text;
  v_total numeric;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select b.tenant_id, b.discount_value, b.discount_type
    into v_tenant_id, v_discount_value, v_discount_type
  from public.budgets b
  where b.id = p_budget_id
  for update;

  if v_tenant_id is null or not public.is_tenant_member(v_tenant_id) then
    raise exception 'budget_not_found_or_not_allowed';
  end if;

  select coalesce(sum(coalesce(bi.unit_price, 0) * coalesce(bi.quantity, 1)), 0)
    into v_subtotal
  from public.budget_items bi
  where bi.budget_id = p_budget_id
    and bi.deleted_at is null;

  if v_discount_type = 'percent' then
    v_total := greatest(0, v_subtotal - (v_subtotal * (coalesce(v_discount_value, 0) / 100)));
  else
    v_total := greatest(0, v_subtotal - coalesce(v_discount_value, 0));
  end if;

  update public.budgets
     set total_final = v_total, updated_at = now()
   where id = p_budget_id and tenant_id = v_tenant_id;

  return v_total;
end;
$function$;

create or replace function public.ensure_market_wallet(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'tenant_access_denied';
  end if;

  insert into public.market_wallet (tenant_id, user_id, balance)
  values (p_tenant_id, auth.uid(), 0)
  on conflict (tenant_id, user_id) do nothing;
end;
$function$;

alter function public.dashboard_summary(uuid) set search_path = '';
revoke all on function public.calc_budget_total_final(uuid) from public, anon;
grant execute on function public.calc_budget_total_final(uuid) to authenticated, service_role;
revoke all on function public.ensure_market_wallet(uuid) from public, anon;
grant execute on function public.ensure_market_wallet(uuid) to authenticated, service_role;
revoke all on function public.dashboard_summary(uuid) from public, anon;
grant execute on function public.dashboard_summary(uuid) to authenticated, service_role;

-- Legacy dashboard_overview had no tenant membership check; replace it before granting access.
create or replace function public.dashboard_overview(p_tenant_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $function$
declare
  result json;
begin
  if auth.uid() is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'tenant_access_denied';
  end if;

  select json_build_object(
    'total_clients', (select count(*) from public.clients where tenant_id = p_tenant_id),
    'total_budgets', (select count(*) from public.budgets where tenant_id = p_tenant_id),
    'total_expenses', (select count(*) from public.expenses where tenant_id = p_tenant_id),
    'total_budget_value', (select coalesce(sum(total_amount), 0) from public.budgets where tenant_id = p_tenant_id),
    'total_expense_value', (select coalesce(sum(amount), 0) from public.expenses where tenant_id = p_tenant_id),
    'budgets_pending', (select count(*) from public.budgets where tenant_id = p_tenant_id and status = 'pending'),
    'budgets_approved', (select count(*) from public.budgets where tenant_id = p_tenant_id and status = 'approved'),
    'expenses_this_month', (
      select coalesce(sum(amount), 0) from public.expenses
      where tenant_id = p_tenant_id
        and date_trunc('month', created_at) = date_trunc('month', now())
    ),
    'revenue_this_month', (
      select coalesce(sum(total_amount), 0) from public.budgets
      where tenant_id = p_tenant_id and status = 'approved'
        and date_trunc('month', created_at) = date_trunc('month', now())
    ),
    'last_5_budgets', (
      select json_agg(b) from (
        select id, title, total_amount, status, created_at
        from public.budgets where tenant_id = p_tenant_id
        order by created_at desc limit 5
      ) b
    )
  ) into result;

  return result;
end;
$function$;

revoke all on function public.dashboard_overview(uuid) from public, anon;
grant execute on function public.dashboard_overview(uuid) to authenticated, service_role;

-- These helpers are called from tenant-scoped RLS policies. Revoking PUBLIC
-- also removes inherited EXECUTE from authenticated, so grant them explicitly.
grant execute on function public.is_tenant_member(uuid) to authenticated, service_role;
grant execute on function public.is_tenant_admin(uuid) to authenticated, service_role;
grant execute on function public.is_master_admin() to authenticated, service_role;

-- Authenticated application RPCs that scope results to auth.uid() or tenant membership.
grant execute on function public.current_tenant_id() to authenticated, service_role;
grant execute on function public.get_my_tenants() to authenticated, service_role;
grant execute on function public.dashboard_overview_summary(uuid) to authenticated, service_role;
grant execute on function public.finance_archive_month(uuid, date) to authenticated, service_role;

-- Administrative/schema-management functions are server-side only.
revoke all on function public.admin_delete_user(uuid) from public, anon, authenticated;
grant execute on function public.admin_delete_user(uuid) to service_role;

revoke all on function public.set_global_app_password(text) from public, anon, authenticated;
grant execute on function public.set_global_app_password(text) to service_role;

revoke all on function public.hard_delete_trash_global(text) from public, anon, authenticated;
grant execute on function public.hard_delete_trash_global(text) to service_role;

revoke all on function public._drop_policy_if_exists(regclass, text) from public, anon, authenticated;
grant execute on function public._drop_policy_if_exists(regclass, text) to service_role;

revoke all on function public.apply_tenant_rls(regclass) from public, anon, authenticated;
grant execute on function public.apply_tenant_rls(regclass) to service_role;

-- These legacy overloads operate globally across tenants. Keep them server-side only.
revoke all on function public.hard_delete_trash(text) from public, anon, authenticated;
grant execute on function public.hard_delete_trash(text) to service_role;

revoke all on function public.hard_delete_budgets_trash(text) from public, anon, authenticated;
grant execute on function public.hard_delete_budgets_trash(text) to service_role;

-- Deletion passwords are per-user. A tenant admin can set only their own hash.
create or replace function public.set_delete_password(new_pass text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if new_pass is null or length(new_pass) < 6 then raise exception 'password_too_short'; end if;

  insert into public.app_security(user_id, password_hash, updated_at)
  values (auth.uid(), extensions.crypt(new_pass, extensions.gen_salt('bf')), now())
  on conflict (user_id) where user_id is not null
  do update set password_hash = excluded.password_hash, updated_at = now();

  perform public.audit_log('set_delete_password', 'app_security', jsonb_build_object('scope','user'));
end;
$function$;

revoke all on function public.set_delete_password(text) from public, anon;
grant execute on function public.set_delete_password(text) to authenticated, service_role;

create or replace function public.set_tenant_delete_password(p_tenant_id uuid, p_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then
    raise exception 'not_allowed';
  end if;
  if p_password is null or length(p_password) < 6 then raise exception 'password_too_short'; end if;

  insert into public.app_security(user_id, password_hash, updated_at)
  values (auth.uid(), extensions.crypt(p_password, extensions.gen_salt('bf')), now())
  on conflict (user_id) where user_id is not null
  do update set password_hash = excluded.password_hash, updated_at = now();
end;
$function$;

create or replace function public.verify_tenant_delete_password(p_tenant_id uuid, pass text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare v_hash text;
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then return false; end if;

  select password_hash into v_hash
  from public.app_security
  where user_id = auth.uid();

  return coalesce(v_hash is not null and extensions.crypt(pass, v_hash) = v_hash, false);
end;
$function$;

revoke all on function public.set_tenant_delete_password(uuid, text) from public, anon;
grant execute on function public.set_tenant_delete_password(uuid, text) to authenticated, service_role;
revoke all on function public.verify_tenant_delete_password(uuid, text) from public, anon;
grant execute on function public.verify_tenant_delete_password(uuid, text) to authenticated, service_role;

-- The single-budget destructive RPC previously deleted by ID alone, without
-- checking authentication, tenant ownership, or trash state.
create or replace function public.hard_delete_budget(
  p_budget_id uuid,
  p_password text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tenant_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select b.tenant_id
    into v_tenant_id
  from public.budgets b
  where b.id = p_budget_id
    and (
      b.deleted_at is not null
      or coalesce(b.is_deleted, false) = true
      or lower(coalesce(b.status, '')) = 'lixeira'
    )
  for update;

  if v_tenant_id is null then
    raise exception 'budget_not_found_or_not_in_trash';
  end if;

  if not public.is_tenant_admin(v_tenant_id) then
    raise exception 'not_allowed';
  end if;

  if not public.verify_tenant_delete_password(v_tenant_id, coalesce(p_password, '')) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.budget_items
  where budget_id = p_budget_id;

  delete from public.budgets
  where id = p_budget_id
    and tenant_id = v_tenant_id;

  return 'ok';
end;
$function$;

revoke all on function public.hard_delete_budget(uuid, text) from public, anon;
grant execute on function public.hard_delete_budget(uuid, text) to authenticated, service_role;

-- Tenant-scoped trash RPCs must require membership-admin authority in addition
-- to the tenant PIN. The old one-argument global overloads remain service-only.
create or replace function public.hard_delete_clients_trash(p_tenant_id uuid, pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then
    raise exception 'not_allowed';
  end if;

  if not public.verify_tenant_delete_password(p_tenant_id, pin) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.clients
  where tenant_id = p_tenant_id
    and deleted_at is not null;
end;
$function$;

create or replace function public.hard_delete_budgets_trash(p_tenant_id uuid, pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then
    raise exception 'not_allowed';
  end if;

  if not public.verify_tenant_delete_password(p_tenant_id, pin) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.budget_items bi
  using public.budgets b
  where bi.budget_id = b.id
    and b.tenant_id = p_tenant_id
    and (b.deleted_at is not null or b.is_deleted = true or lower(coalesce(b.status,'')) = 'lixeira');

  delete from public.budgets
  where tenant_id = p_tenant_id
    and (deleted_at is not null or is_deleted = true or lower(coalesce(status,'')) = 'lixeira');
end;
$function$;

revoke all on function public.hard_delete_clients_trash(uuid, text) from public, anon;
grant execute on function public.hard_delete_clients_trash(uuid, text) to authenticated, service_role;

revoke all on function public.hard_delete_budgets_trash(uuid, text) from public, anon;
grant execute on function public.hard_delete_budgets_trash(uuid, text) to authenticated, service_role;


-- Expense hard-delete by ID: bind it to the owning tenant and that admin's password.
create or replace function public.hard_delete_expense(p_expense_id uuid, p_password text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tenant_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select e.tenant_id into v_tenant_id
  from public.expenses e
  where e.id = p_expense_id
    and e.deleted_at is not null
  for update;

  if v_tenant_id is null then
    raise exception 'expense_not_found_or_not_in_trash';
  end if;

  if not public.is_tenant_admin(v_tenant_id) then
    raise exception 'not_allowed';
  end if;

  if not public.verify_tenant_delete_password(v_tenant_id, p_password) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.expenses
  where id = p_expense_id and tenant_id = v_tenant_id;
end;
$function$;

revoke all on function public.hard_delete_expense(uuid, text) from public, anon;
grant execute on function public.hard_delete_expense(uuid, text) to authenticated, service_role;


create or replace function public.hard_delete_expenses_trash(p_tenant_id uuid, pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then
    raise exception 'not_allowed';
  end if;

  if not public.verify_tenant_delete_password(p_tenant_id, pin) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.expenses
  where tenant_id = p_tenant_id and deleted_at is not null;
end;
$function$;

revoke all on function public.hard_delete_expenses_trash(uuid, text) from public, anon;
grant execute on function public.hard_delete_expenses_trash(uuid, text) to authenticated, service_role;


-- Atomic full-trash cleanup: all three tables are cleared in one transaction.
create or replace function public.hard_delete_tenant_trash(p_tenant_id uuid, pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then
    raise exception 'not_allowed';
  end if;

  if not public.verify_tenant_delete_password(p_tenant_id, pin) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.budget_items bi
  using public.budgets b
  where bi.budget_id = b.id
    and b.tenant_id = p_tenant_id
    and (b.deleted_at is not null or b.is_deleted = true or lower(coalesce(b.status,'')) = 'lixeira');

  delete from public.budgets
  where tenant_id = p_tenant_id
    and (deleted_at is not null or is_deleted = true or lower(coalesce(status,'')) = 'lixeira');

  delete from public.clients
  where tenant_id = p_tenant_id and deleted_at is not null;

  delete from public.expenses
  where tenant_id = p_tenant_id and deleted_at is not null;

  delete from public.shopping_items
  where tenant_id = p_tenant_id and deleted_at is not null;
end;
$function$;

revoke all on function public.hard_delete_tenant_trash(uuid, text) from public, anon;
grant execute on function public.hard_delete_tenant_trash(uuid, text) to authenticated, service_role;


-- Close additional destructive/global RPCs found during the SECURITY DEFINER review.
revoke all on function public.excluir_lixeira_completa(text) from public, anon, authenticated;
grant execute on function public.excluir_lixeira_completa(text) to service_role;

revoke all on function public.verify_delete_password(text) from public, anon, authenticated;
grant execute on function public.verify_delete_password(text) to service_role;

revoke all on function public.verify_global_app_password(text) from public, anon, authenticated;
grant execute on function public.verify_global_app_password(text) to service_role;

revoke all on function public.audit_log(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.audit_log(text, text, jsonb) to service_role;

create or replace function public.market_trash_delete_permanently(p_tenant_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare n integer;
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then
    raise exception 'not_allowed';
  end if;

  delete from public.shopping_items
  where tenant_id = p_tenant_id and deleted_at is not null;

  get diagnostics n = row_count;
  return n;
end;
$function$;

revoke all on function public.market_trash_delete_permanently(uuid) from public, anon;
grant execute on function public.market_trash_delete_permanently(uuid) to authenticated, service_role;

create or replace function public.set_current_tenant(tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_member(tenant_id) then
    raise exception 'not_allowed';
  end if;
  perform set_config('app.current_tenant_id', tenant_id::text, true);
end;
$function$;

revoke all on function public.set_current_tenant(uuid) from public, anon;
grant execute on function public.set_current_tenant(uuid) to authenticated, service_role;

-- Legacy one-argument expense deletion had no password/admin check.
create or replace function public.hard_delete_expense(p_expense_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_tenant_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select e.tenant_id into v_tenant_id
  from public.expenses e
  where e.id = p_expense_id and e.deleted_at is not null
  for update;

  if v_tenant_id is null or not public.is_tenant_admin(v_tenant_id) then
    raise exception 'not_allowed_or_not_in_trash';
  end if;

  delete from public.expenses
  where id = p_expense_id and tenant_id = v_tenant_id;
end;
$function$;

revoke all on function public.hard_delete_expense(uuid) from public, anon, authenticated;
grant execute on function public.hard_delete_expense(uuid) to service_role;


-- Client hard-delete: replace the master-email-only legacy routine with a
-- tenant-scoped owner/admin check and the acting admin's own deletion password.
create or replace function public.hard_delete_client(p_client_id uuid, p_password text)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tenant_id uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select c.tenant_id into v_tenant_id
  from public.clients c
  where c.id = p_client_id
    and c.deleted_at is not null
  for update;

  if v_tenant_id is null then
    raise exception 'client_not_found_or_not_in_trash';
  end if;

  if not public.is_tenant_admin(v_tenant_id) then
    raise exception 'not_allowed';
  end if;

  if not public.verify_tenant_delete_password(v_tenant_id, p_password) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.budget_items bi
  using public.budgets b
  where bi.budget_id = b.id
    and b.client_id = p_client_id
    and b.tenant_id = v_tenant_id;

  delete from public.budgets
  where client_id = p_client_id and tenant_id = v_tenant_id;

  delete from public.clients
  where id = p_client_id and tenant_id = v_tenant_id;

  return 'ok';
end;
$function$;

revoke all on function public.hard_delete_client(uuid, text) from public, anon;
grant execute on function public.hard_delete_client(uuid, text) to authenticated, service_role;


-- Remaining SECURITY DEFINER helpers that could read or mutate another tenant.
create or replace function public.calc_budget_total_final(p_budget_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tenant_id uuid;
  v_subtotal numeric;
  v_discount_value numeric;
  v_discount_type text;
  v_total numeric;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;

  select tenant_id, coalesce(discount_value, 0), discount_type
    into v_tenant_id, v_discount_value, v_discount_type
  from public.budgets
  where id = p_budget_id
  for update;

  if v_tenant_id is null or not public.is_tenant_member(v_tenant_id) then
    raise exception 'not_allowed';
  end if;

  select coalesce(sum(coalesce(unit_price,0) * coalesce(quantity,1)),0)
    into v_subtotal
  from public.budget_items
  where budget_id = p_budget_id
    and deleted_at is null;

  if v_discount_type = 'percent' then
    v_total := greatest(0, v_subtotal - (v_subtotal * (v_discount_value / 100)));
  else
    v_total := greatest(0, v_subtotal - v_discount_value);
  end if;

  update public.budgets
  set total_final = v_total, updated_at = now()
  where id = p_budget_id and tenant_id = v_tenant_id;

  return v_total;
end;
$function$;

revoke all on function public.calc_budget_total_final(uuid) from public, anon;
grant execute on function public.calc_budget_total_final(uuid) to authenticated, service_role;

create or replace function public.dashboard_overview(p_tenant_id uuid)
returns json
language plpgsql
security definer
set search_path = ''
as $function$
declare result json;
begin
  if auth.uid() is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'not_allowed';
  end if;

  select json_build_object(
    'total_clients', (select count(*) from public.clients where tenant_id = p_tenant_id),
    'total_budgets', (select count(*) from public.budgets where tenant_id = p_tenant_id),
    'total_expenses', (select count(*) from public.expenses where tenant_id = p_tenant_id),
    'total_budget_value', (select coalesce(sum(total_amount),0) from public.budgets where tenant_id = p_tenant_id),
    'total_expense_value', (select coalesce(sum(amount),0) from public.expenses where tenant_id = p_tenant_id),
    'budgets_pending', (select count(*) from public.budgets where tenant_id = p_tenant_id and status = 'pending'),
    'budgets_approved', (select count(*) from public.budgets where tenant_id = p_tenant_id and status = 'approved'),
    'expenses_this_month', (select coalesce(sum(amount),0) from public.expenses where tenant_id = p_tenant_id and date_trunc('month', created_at) = date_trunc('month', now())),
    'revenue_this_month', (select coalesce(sum(total_amount),0) from public.budgets where tenant_id = p_tenant_id and status = 'approved' and date_trunc('month', created_at) = date_trunc('month', now())),
    'last_5_budgets', (
      select json_agg(b) from (
        select id, title, total_amount, status, created_at
        from public.budgets
        where tenant_id = p_tenant_id
        order by created_at desc
        limit 5
      ) b
    )
  ) into result;

  return result;
end;
$function$;

revoke all on function public.dashboard_overview(uuid) from public, anon;
grant execute on function public.dashboard_overview(uuid) to authenticated, service_role;

create or replace function public.ensure_market_wallet(p_tenant_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.is_tenant_member(p_tenant_id) then
    raise exception 'not_allowed';
  end if;

  insert into public.market_wallet (tenant_id, balance)
  values (p_tenant_id, 0)
  on conflict (tenant_id) do nothing;
end;
$function$;

revoke all on function public.ensure_market_wallet(uuid) from public, anon;
grant execute on function public.ensure_market_wallet(uuid) to authenticated, service_role;

create or replace function public.set_app_pin(new_pin text)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if new_pin is null or length(new_pin) < 4 then
    raise exception 'pin_too_short';
  end if;

  insert into public.app_security(user_id, pin_hash, updated_at)
  values (auth.uid(), extensions.crypt(new_pin, extensions.gen_salt('bf')), now())
  on conflict (user_id) where user_id is not null
  do update set pin_hash = excluded.pin_hash, updated_at = now();
end;
$function$;

revoke all on function public.set_app_pin(text) from public, anon;
grant execute on function public.set_app_pin(text) to authenticated, service_role;


create or replace function public.verify_app_pin(pin text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare v_hash text;
begin
  if auth.uid() is null then return false; end if;

  select pin_hash into v_hash
  from public.app_security
  where user_id = auth.uid();

  return coalesce(v_hash is not null and extensions.crypt(pin, v_hash) = v_hash, false);
end;
$function$;

revoke all on function public.verify_app_pin(text) from public, anon;
grant execute on function public.verify_app_pin(text) to authenticated, service_role;


-- Membership lookup with an explicit tenant-admin gate to prevent enumeration.
create or replace function public.is_tenant_member_as(p_tenant_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
     and public.is_tenant_admin(p_tenant_id)
     and (
       exists (
         select 1
         from public.tenant_memberships tm
         where tm.tenant_id = p_tenant_id
           and tm.user_id = p_user_id
       )
       or exists (
         select 1
         from public.tenants t
         where t.id = p_tenant_id
           and t.created_by = p_user_id
       )
     );
$function$;

revoke all on function public.is_tenant_member_as(uuid, uuid) from public, anon;
grant execute on function public.is_tenant_member_as(uuid, uuid) to authenticated, service_role;

commit;
