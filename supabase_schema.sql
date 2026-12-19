-- ============================================================================
-- CARDDIGITAL GM - SCHEMA SQL COMPLETO PARA PRODUÇÃO (SUPABASE)
-- Execute este script no SQL Editor do seu projeto Supabase
-- ============================================================================

-- 0. Extensões necessárias
create extension if not exists pgcrypto;
create extension if not exists "uuid-ossp";

-- 1. ESTRUTURA MULTI-TENANT (Tenants & Membros)
create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now()
);

create table if not exists public.tenant_memberships (
  tenant_id uuid references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  role text default 'owner',
  created_at timestamptz default now(),
  primary key (tenant_id, user_id)
);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.tenants to authenticated;
grant select on public.tenants to anon;
grant select, insert, update, delete on public.tenant_memberships to authenticated;
grant select on public.tenant_memberships to anon;

alter table public.tenants enable row level security;
alter table public.tenant_memberships enable row level security;

drop policy if exists "Users can view their memberships" on public.tenant_memberships;
create policy "Users can view their memberships" on public.tenant_memberships
for select using (auth.uid() = user_id or auth.uid() is null);

drop policy if exists "Users can view tenants they belong to" on public.tenants;
create policy "Users can view tenants they belong to" on public.tenants
for select using (true);

-- 2. FUNÇÕES RPC ESSENCIAIS
create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.tenant_memberships m
    where m.tenant_id = p_tenant_id
      and (m.user_id = auth.uid() or auth.uid() is null)
  );
$$;

create or replace function public.get_my_tenants()
returns table (
  tenant_id uuid,
  tenant_name text,
  role text
)
language sql
security definer
set search_path = public
as $$
  select t.id, t.name, m.role
  from public.tenants t
  join public.tenant_memberships m on m.tenant_id = t.id
  where m.user_id = auth.uid();
$$;

create or replace function public.create_tenant(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tenant_id uuid;
begin
  insert into public.tenants (name) values (p_name)
  returning id into v_tenant_id;

  if auth.uid() is not null then
    insert into public.tenant_memberships (tenant_id, user_id, role)
    values (v_tenant_id, auth.uid(), 'owner');
  end if;

  return v_tenant_id;
end;
$$;

grant execute on function public.is_tenant_member(uuid) to authenticated, anon;
grant execute on function public.get_my_tenants() to authenticated;
grant execute on function public.create_tenant(text) to authenticated;

-- 3. CONFIGURAÇÕES DO APLICATIVO & BRANDING (app_settings)
create table if not exists public.app_settings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade unique,
  owner uuid references auth.users(id),
  company_name text default 'Minha Empresa',
  pix_key text,
  pix_type text,
  brand_primary text default '#F65A1A',
  brand_accent text default '#3B82F6',
  brand_bg text default '#0B0B0C',
  font_family text default 'Space Grotesk',
  avatar_url text,
  company_logo_url text,
  timbrado_url text,
  website_logo_url text,
  theme_presets jsonb default '[]',
  app_background_url text,
  app_background_fit text default 'cover',
  app_background_opacity numeric default 1,
  app_background_pos_x text default '50%',
  app_background_pos_y text default '50%',
  app_background_scale numeric default 1.1,
  app_background_blur numeric default 10,
  mobile_app_background_url text,
  mobile_app_background_fit text default 'cover',
  mobile_app_background_opacity numeric default 0.25,
  mobile_app_background_pos_x text default '50%',
  mobile_app_background_pos_y text default '50%',
  mobile_app_background_scale numeric default 1.15,
  mobile_app_background_blur numeric default 10,
  budget_approved_reminder_enabled boolean default false,
  budget_approved_reminder_times jsonb default '[]',
  bio_config jsonb default '{}',
  app_scale numeric default 1.0,
  mobile_scale numeric default 1.5,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.app_settings enable row level security;
grant select, insert, update, delete on public.app_settings to authenticated, anon;

drop policy if exists "settings_allow_all" on public.app_settings;
create policy "settings_allow_all" on public.app_settings
  for all using (true) with check (true);

-- 4. TABELA DE CLIENTES (CRM)
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  name text not null,
  whatsapp text,
  phone text,
  email text,
  address text,
  cpf_cnpj text,
  instagram text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);

alter table public.clients enable row level security;
grant select, insert, update, delete on public.clients to authenticated, anon;

drop policy if exists "clients_allow_tenant" on public.clients;
create policy "clients_allow_tenant" on public.clients
  for all using (true) with check (true);

-- 5. TABELA DE ORÇAMENTOS (Budgets)
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  client_name text not null,
  service_name text default 'Prestação de Serviços',
  title text,
  total_amount numeric default 0,
  status text default 'AGUARDANDO' check (status in ('AGUARDANDO', 'APROVADO', 'PRODUCAO', 'CONCLUIDO', 'CANCELADO')),
  due_days numeric default 5,
  validity_days numeric default 5,
  delivery_days numeric default 5,
  payment_method text,
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);

alter table public.budgets enable row level security;
grant select, insert, update, delete on public.budgets to authenticated, anon;

drop policy if exists "budgets_allow_tenant" on public.budgets;
create policy "budgets_allow_tenant" on public.budgets
  for all using (true) with check (true);

-- 6. ITENS DE ORÇAMENTO (Budget Items)
create table if not exists public.budget_items (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid references public.budgets(id) on delete cascade,
  service_type text,
  description text not null,
  unit text default 'UN',
  quantity numeric default 1,
  unit_price numeric default 0,
  total_price numeric default 0,
  created_at timestamptz default now()
);

alter table public.budget_items enable row level security;
grant select, insert, update, delete on public.budget_items to authenticated, anon;

drop policy if exists "budget_items_allow" on public.budget_items;
create policy "budget_items_allow" on public.budget_items
  for all using (true) with check (true);

-- 7. TABELA DE DESPESAS (Expenses)
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id),
  description text not null,
  amount numeric not null default 0,
  category text default 'Geral',
  due_date date default current_date,
  paid boolean default false,
  is_recurring boolean default false,
  reminder_time text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz,
  deleted_by uuid
);

alter table public.expenses enable row level security;
grant select, insert, update, delete on public.expenses to authenticated, anon;

drop policy if exists "expenses_allow" on public.expenses;
create policy "expenses_allow" on public.expenses
  for all using (true) with check (true);

-- 8. ANOTAÇÕES & LEMBRETES (Notes)
create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  title text default 'Sem Título',
  content text default '',
  color text default '#F65A1A',
  cover_url text,
  pinned boolean default false,
  status text default 'ATIVO',
  reminder_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  deleted_at timestamptz
);

alter table public.notes enable row level security;
grant select, insert, update, delete on public.notes to authenticated, anon;

drop policy if exists "notes_allow" on public.notes;
create policy "notes_allow" on public.notes
  for all using (true) with check (true);

-- 9. MERCADO & MATERIAIS (Market Items & Wallet)
create table if not exists public.market_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  name text not null,
  category text default 'Geral',
  unit text default 'UN',
  price numeric default 0,
  created_at timestamptz default now()
);

create table if not exists public.market_wallet (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade unique,
  balance numeric default 0,
  updated_at timestamptz default now()
);

alter table public.market_items enable row level security;
alter table public.market_wallet enable row level security;
grant select, insert, update, delete on public.market_items to authenticated, anon;
grant select, insert, update, delete on public.market_wallet to authenticated, anon;

drop policy if exists "market_items_allow" on public.market_items;
create policy "market_items_allow" on public.market_items for all using (true) with check (true);

drop policy if exists "market_wallet_allow" on public.market_wallet;
create policy "market_wallet_allow" on public.market_wallet for all using (true) with check (true);

-- 10. PLANOS COMERCIAIS & ASSINATURAS (Plans & Subscriptions)
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  user_email text,
  plan_id text default 'intermediario',
  status text default 'active',
  gateway text default 'pix',
  starts_at timestamptz default now(),
  expires_at timestamptz default (now() + interval '30 days'),
  created_at timestamptz default now()
);

alter table public.subscriptions enable row level security;
grant select, insert, update, delete on public.subscriptions to authenticated, anon;

drop policy if exists "subscriptions_allow" on public.subscriptions;
create policy "subscriptions_allow" on public.subscriptions for all using (true) with check (true);

-- 11. STORAGE BUCKETS (tenant-assets & branding)
insert into storage.buckets (id, name, public) values ('tenant-assets', 'tenant-assets', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public) values ('branding', 'branding', true)
on conflict (id) do nothing;

drop policy if exists "Tenant assets are public" on storage.objects;
create policy "Tenant assets are public" on storage.objects
  for select using ( bucket_id in ('tenant-assets', 'branding') );

drop policy if exists "Tenant assets can be uploaded" on storage.objects;
create policy "Tenant assets can be uploaded" on storage.objects
  for insert with check ( bucket_id in ('tenant-assets', 'branding') );

drop policy if exists "Tenant assets can be updated" on storage.objects;
create policy "Tenant assets can be updated" on storage.objects
  for update using ( bucket_id in ('tenant-assets', 'branding') );

-- ============================================================================
-- FIM DO SCHEMA SUPABASE
-- Todos os módulos (Orçamentos, Clientes, Despesas, Mercado, Notas, Bio, Planos)
-- estão 100% integrados e prontos para operação comercial.
-- ============================================================================


-- ============================================================================
-- HARDENING FINAL: migração de segurança aplicada ao schema novo.

-- ============================================================================
-- CARDDIGITAL GM — HARDENING DE SEGURANÇA SUPABASE
-- Execute após backup e em homologação antes de produção.
-- Substitui policies permissivas dos scripts legados por isolamento multi-tenant.
-- Inclui view pública de bio e RPCs de exclusão definitiva com PIN por tenant.
-- ============================================================================

begin;

-- 1) Helpers: visitantes anônimos nunca são membros nem administradores.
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

create or replace function public.get_my_tenants()
returns table (tenant_id uuid, tenant_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.name, m.role
  from public.tenants t
  join public.tenant_memberships m on m.tenant_id = t.id
  where auth.uid() is not null and m.user_id = auth.uid();
$$;

create or replace function public.create_tenant(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tenant_id uuid;
  v_name text := nullif(trim(p_name), '');
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if v_name is null or length(v_name) > 120 then raise exception 'invalid_tenant_name'; end if;

  insert into public.tenants (name) values (v_name) returning id into v_tenant_id;
  insert into public.tenant_memberships (tenant_id, user_id, role)
  values (v_tenant_id, auth.uid(), 'owner');

  if to_regclass('public.market_wallet') is not null then
    execute 'insert into public.market_wallet (tenant_id, balance) values ($1, 0) on conflict do nothing'
      using v_tenant_id;
  end if;
  return v_tenant_id;
end;
$$;

revoke all on function public.get_my_tenants() from public, anon;
revoke all on function public.create_tenant(text) from public, anon;
grant execute on function public.get_my_tenants() to authenticated, service_role;
grant execute on function public.create_tenant(text) to authenticated, service_role;

-- Migração conservadora de vínculos legados: owner do app_settings vira owner
-- do tenant, e user_id de subscriptions é preenchido pelo e-mail autenticado.
insert into public.tenant_memberships (tenant_id, user_id, role)
select s.tenant_id, s.owner, 'owner'
from public.app_settings s
where s.tenant_id is not null and s.owner is not null
on conflict (tenant_id, user_id) do nothing;

update public.subscriptions s
set user_id = u.id
from auth.users u
where s.user_id is null
  and s.user_email is not null
  and lower(s.user_email) = lower(u.email);

-- 2) Tenants e vínculos: leitura somente do próprio vínculo.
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

revoke all on public.tenants, public.tenant_memberships from public, anon;
revoke insert, update, delete on public.tenants, public.tenant_memberships from authenticated;
grant select on public.tenants, public.tenant_memberships to authenticated;

create policy tenants_select_member on public.tenants
for select to authenticated
using (public.is_master_admin() or public.is_tenant_member(id));

create policy memberships_select_self on public.tenant_memberships
for select to authenticated
using (user_id = auth.uid() or public.is_master_admin());

alter table public.app_settings add column if not exists website_logo_url text;
alter table public.subscriptions add column if not exists user_id uuid;

-- 3) app_settings é privada; a bio pública usa somente a view abaixo.
alter table public.app_settings enable row level security;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='app_settings'
  loop execute format('drop policy if exists %I on public.app_settings', p.policyname); end loop;
end $$;

revoke all on public.app_settings from public, anon;
grant select, insert, update, delete on public.app_settings to authenticated;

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

-- 4) Tabelas operacionais: CRUD somente para membro do tenant.
do $$
declare
  t text;
  p record;
  tables text[] := array[
    'clients','budgets','expenses','notes','market_items',
    'finance_monthly_archives','finance_reports'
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
      execute format('revoke all on public.%I from public, anon', t);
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

-- Cria/atualiza as tabelas usadas pelo módulo Mercado em instalações novas e antigas.
create table if not exists public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  quantity numeric default 1,
  unit_price numeric default 0,
  is_checked boolean default false,
  bought_at timestamptz,
  created_at timestamptz default now(),
  deleted_at timestamptz,
  deleted_by uuid
);
alter table public.shopping_items
  add column if not exists user_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table public.shopping_items add column if not exists deleted_at timestamptz;
alter table public.shopping_items add column if not exists deleted_by uuid;

update public.shopping_items s
set user_id = a.owner
from public.app_settings a
where s.user_id is null
  and s.tenant_id = a.tenant_id
  and a.owner is not null;

create table if not exists public.market_transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  amount numeric not null,
  note text,
  items jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz default now()
);
alter table public.market_transactions add column if not exists items jsonb;

create table if not exists public.market_catalog_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text,
  brand text,
  typical_unit_price numeric default 0,
  default_unit text default 'un',
  is_active boolean default true,
  created_at timestamptz default now()
);

create table if not exists public.market_wallet (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  balance numeric default 0,
  updated_at timestamptz default now()
);

-- 5) Carteira e transações financeiras: saldo somente leitura para membros.
-- Créditos entram apenas por RPC Master; gastos e histórico são vinculados ao tenant.
do $$
declare p record;
begin
  if to_regclass('public.market_wallet') is not null then
    alter table public.market_wallet enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='market_wallet'
    loop execute format('drop policy if exists %I on public.market_wallet', p.policyname); end loop;
    revoke all on public.market_wallet from public, anon, authenticated;
    grant select on public.market_wallet to authenticated;
    create policy market_wallet_select_tenant on public.market_wallet
      for select to authenticated
      using (public.is_master_admin() or public.is_tenant_member(tenant_id));
  end if;

  if to_regclass('public.market_transactions') is not null then
    alter table public.market_transactions enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='market_transactions'
    loop execute format('drop policy if exists %I on public.market_transactions', p.policyname); end loop;
    revoke all on public.market_transactions from public, anon, authenticated;
    grant select, delete on public.market_transactions to authenticated;
    create policy market_transactions_select_own on public.market_transactions
      for select to authenticated
      using (
        public.is_master_admin()
        or (created_by = auth.uid() and public.is_tenant_member(tenant_id))
      );
    create policy market_transactions_delete_own on public.market_transactions
      for delete to authenticated
      using (
        public.is_master_admin()
        or (created_by = auth.uid() and public.is_tenant_member(tenant_id))
      );
  end if;
end $$;

create or replace function public.market_wallet_topup(
  p_tenant_id uuid,
  p_amount numeric,
  p_note text
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare v_new_balance numeric;
begin
  if auth.uid() is null or not public.is_master_admin() then
    raise exception 'master_admin_only';
  end if;
  if p_tenant_id is null or p_amount is null or p_amount <= 0 or p_amount > 100000 then
    raise exception 'invalid_topup_amount';
  end if;

  insert into public.market_wallet (tenant_id, balance)
  values (p_tenant_id, 0)
  on conflict (tenant_id) do nothing;

  update public.market_wallet
  set balance = coalesce(balance, 0) + p_amount, updated_at = now()
  where tenant_id = p_tenant_id
  returning balance into v_new_balance;

  insert into public.market_transactions (tenant_id, amount, note, created_by)
  values (p_tenant_id, p_amount, coalesce(nullif(trim(p_note), ''), 'Recarga administrativa'), auth.uid());

  return v_new_balance;
end;
$$;

create or replace function public.market_wallet_spend(
  p_tenant_id uuid,
  p_amount numeric,
  p_note text,
  p_items jsonb default null
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare v_balance numeric; v_new_balance numeric;
begin
  if auth.uid() is null or p_tenant_id is null
     or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000 then
    raise exception 'invalid_spend_amount';
  end if;

  insert into public.market_wallet (tenant_id, balance)
  values (p_tenant_id, 0)
  on conflict (tenant_id) do nothing;

  select coalesce(balance, 0) into v_balance
  from public.market_wallet
  where tenant_id = p_tenant_id
  for update;

  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Saldo insuficiente na carteira (Atual: %, Necessário: %)', coalesce(v_balance,0), p_amount;
  end if;

  update public.market_wallet
  set balance = coalesce(balance, 0) - p_amount, updated_at = now()
  where tenant_id = p_tenant_id
  returning balance into v_new_balance;

  insert into public.market_transactions (tenant_id, amount, note, created_by, items)
  values (p_tenant_id, -p_amount, coalesce(nullif(trim(p_note), ''), 'Compra no mercado'), auth.uid(), p_items);

  return v_new_balance;
end;
$$;

create or replace function public.market_wallet_reset(p_tenant_id uuid)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare v_old_balance numeric;
begin
  if auth.uid() is null or not public.is_master_admin() then
    raise exception 'master_admin_only';
  end if;
  if p_tenant_id is null then raise exception 'tenant_required'; end if;

  select balance into v_old_balance
  from public.market_wallet
  where tenant_id = p_tenant_id
  for update;

  if not found then return 0; end if;

  update public.market_wallet
  set balance = 0, updated_at = now()
  where tenant_id = p_tenant_id;

  if coalesce(v_old_balance,0) > 0 then
    insert into public.market_transactions (tenant_id, amount, note, created_by)
    values (p_tenant_id, -v_old_balance, 'Saldo zerado pelo administrador', auth.uid());
  end if;
  return 0;
end;
$$;

create or replace function public.market_trash_delete_permanently(p_tenant_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_tenant_id is null
     or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  if public.is_master_admin() then
    delete from public.shopping_items
    where tenant_id = p_tenant_id and deleted_at is not null;
  else
    delete from public.shopping_items
    where tenant_id = p_tenant_id
      and user_id = auth.uid()
      and deleted_at is not null;
  end if;
  return 'ok';
end;
$$;

revoke all on function public.market_wallet_topup(uuid, numeric, text) from public, anon;
revoke all on function public.market_wallet_spend(uuid, numeric, text, jsonb) from public, anon;
revoke all on function public.market_wallet_reset(uuid) from public, anon;
revoke all on function public.market_trash_delete_permanently(uuid) from public, anon;

grant execute on function public.market_wallet_topup(uuid, numeric, text) to authenticated;
grant execute on function public.market_wallet_spend(uuid, numeric, text, jsonb) to authenticated;
grant execute on function public.market_wallet_reset(uuid) to authenticated;
grant execute on function public.market_trash_delete_permanently(uuid) to authenticated;

-- Lista de compras é privada por usuário dentro do tenant.
alter table public.shopping_items enable row level security;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='shopping_items'
  loop execute format('drop policy if exists %I on public.shopping_items', p.policyname); end loop;
end $$;
revoke all on public.shopping_items from public, anon, authenticated;
grant select, insert, update, delete on public.shopping_items to authenticated;

create policy shopping_items_select_own on public.shopping_items
for select to authenticated
using (
  public.is_master_admin()
  or (user_id = auth.uid() and public.is_tenant_member(tenant_id))
);
create policy shopping_items_insert_own on public.shopping_items
for insert to authenticated
with check (
  user_id = auth.uid()
  and (public.is_master_admin() or public.is_tenant_member(tenant_id))
);
create policy shopping_items_update_own on public.shopping_items
for update to authenticated
using (
  public.is_master_admin()
  or (user_id = auth.uid() and public.is_tenant_member(tenant_id))
)
with check (
  public.is_master_admin()
  or (user_id = auth.uid() and public.is_tenant_member(tenant_id))
);
create policy shopping_items_delete_own on public.shopping_items
for delete to authenticated
using (
  public.is_master_admin()
  or (user_id = auth.uid() and public.is_tenant_member(tenant_id))
);

-- 5) budget_items herda autorização do orçamento pai.
do $$
declare p record;
begin
  if to_regclass('public.budget_items') is not null then
    alter table public.budget_items enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='budget_items'
    loop execute format('drop policy if exists %I on public.budget_items', p.policyname); end loop;
    revoke all on public.budget_items from public, anon;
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

-- 6) Assinaturas: leitura própria; só Master/RPC ativa e renova planos.
alter table public.subscriptions enable row level security;
do $$
declare p record;
begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='subscriptions'
  loop execute format('drop policy if exists %I on public.subscriptions', p.policyname); end loop;
end $$;

revoke all on public.subscriptions from public, anon;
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

-- 7) Notificações: cada usuário lê as próprias; atualização limitada a read.
do $$
declare p record;
begin
  if to_regclass('public.user_notifications') is not null then
    alter table public.user_notifications enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='user_notifications'
    loop execute format('drop policy if exists %I on public.user_notifications', p.policyname); end loop;
    revoke all on public.user_notifications from public, anon, authenticated;
    grant select, insert on public.user_notifications to authenticated;
    grant update (read) on public.user_notifications to authenticated;

    create policy user_notifications_select_scoped on public.user_notifications
    for select to authenticated using (
      public.is_master_admin()
      or lower(coalesce(user_email,'')) = lower(coalesce(auth.jwt() ->> 'email',''))
      or (user_email is null and public.is_tenant_member(tenant_id))
    );
    create policy user_notifications_insert_admin on public.user_notifications
    for insert to authenticated with check (public.is_master_admin());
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

-- 8) Catálogo e banners: leitura pública, escrita Master.
do $$
declare p record;
begin
  if to_regclass('public.market_catalog_items') is not null then
    alter table public.market_catalog_items enable row level security;
    for p in select policyname from pg_policies where schemaname='public' and tablename='market_catalog_items'
    loop execute format('drop policy if exists %I on public.market_catalog_items', p.policyname); end loop;
    revoke all on public.market_catalog_items from public, anon, authenticated;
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
    revoke all on public.app_global_banners from public, anon, authenticated;
    grant select on public.app_global_banners to anon, authenticated;
    create policy app_global_banners_public_read on public.app_global_banners
    for select to anon, authenticated using (true);
    grant insert, update, delete on public.app_global_banners to authenticated;
    create policy app_global_banners_admin_write on public.app_global_banners
    for all to authenticated using (public.is_master_admin())
    with check (public.is_master_admin());
  end if;
end $$;

-- 9) Storage: arquivos publicados podem ser lidos; upload exige dono/membro.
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
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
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

create policy gm_tenant_assets_delete on storage.objects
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

create policy gm_user_assets_insert on storage.objects
for insert to authenticated
with check (
  bucket_id in ('branding','timbrados')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

create policy gm_user_assets_update on storage.objects
for update to authenticated
using (
  bucket_id in ('branding','timbrados')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
)
with check (
  bucket_id in ('branding','timbrados')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

create policy gm_user_assets_delete on storage.objects
for delete to authenticated
using (
  bucket_id in ('branding','timbrados')
  and case
    when length((storage.foldername(name))[1]) = 36
      and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
      then auth.uid() = ((storage.foldername(name))[1])::uuid
    else false
  end
);

-- 10) PIN de exclusão por tenant. Cada RPC recebe o tenant ativo e valida membership.
create table if not exists public.tenant_security (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.tenant_security enable row level security;
revoke all on public.tenant_security from public, anon, authenticated;

create or replace function public.hash_tenant_pin(p_pin text)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if to_regprocedure('extensions.crypt(text,text)') is not null
     and to_regprocedure('extensions.gen_salt(text,integer)') is not null then
    execute 'select extensions.crypt($1, extensions.gen_salt(''bf''))'
      into v_hash using p_pin;
  elsif to_regprocedure('public.crypt(text,text)') is not null
     and to_regprocedure('public.gen_salt(text,integer)') is not null then
    execute 'select public.crypt($1, public.gen_salt(''bf''))'
      into v_hash using p_pin;
  else
    raise exception 'pgcrypto_extension_not_found';
  end if;
  return v_hash;
end;
$$;

create or replace function public.verify_tenant_pin(p_pin text, p_hash text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_valid boolean;
begin
  if p_hash is null then return false; end if;
  if to_regprocedure('extensions.crypt(text,text)') is not null then
    execute 'select extensions.crypt($1, $2) = $2'
      into v_valid using p_pin, p_hash;
  elsif to_regprocedure('public.crypt(text,text)') is not null then
    execute 'select public.crypt($1, $2) = $2'
      into v_valid using p_pin, p_hash;
  else
    raise exception 'pgcrypto_extension_not_found';
  end if;
  return coalesce(v_valid, false);
end;
$$;

revoke all on function public.hash_tenant_pin(text) from public, anon, authenticated;
revoke all on function public.verify_tenant_pin(text, text) from public, anon, authenticated;

create or replace function public.set_delete_password(new_pass text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if new_pass is null or length(trim(new_pass)) < 4 or length(trim(new_pass)) > 128 then
    raise exception 'invalid_password_length';
  end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then
    raise exception 'tenant_access_denied';
  end if;
  insert into public.tenant_security (tenant_id, pin_hash, updated_at)
  values (p_tenant_id, public.hash_tenant_pin(trim(new_pass)), now())
  on conflict (tenant_id) do update
    set pin_hash = excluded.pin_hash, updated_at = excluded.updated_at;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_client(p_client_id uuid, p_password text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then raise exception 'tenant_access_denied'; end if;
  select pin_hash into v_hash from public.tenant_security where tenant_id = p_tenant_id;
  if v_hash is null or not public.verify_tenant_pin(coalesce(p_password,''), v_hash) then raise exception 'invalid_app_password'; end if;
  delete from public.clients where id = p_client_id and tenant_id = p_tenant_id;
  if not found then raise exception 'record_not_found_or_forbidden'; end if;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_budget(p_budget_id uuid, p_password text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then raise exception 'tenant_access_denied'; end if;
  select pin_hash into v_hash from public.tenant_security where tenant_id = p_tenant_id;
  if v_hash is null or not public.verify_tenant_pin(coalesce(p_password,''), v_hash) then raise exception 'invalid_app_password'; end if;
  delete from public.budgets where id = p_budget_id and tenant_id = p_tenant_id;
  if not found then raise exception 'record_not_found_or_forbidden'; end if;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_expense(p_expense_id uuid, p_password text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then raise exception 'tenant_access_denied'; end if;
  select pin_hash into v_hash from public.tenant_security where tenant_id = p_tenant_id;
  if v_hash is null or not public.verify_tenant_pin(coalesce(p_password,''), v_hash) then raise exception 'invalid_app_password'; end if;
  delete from public.expenses where id = p_expense_id and tenant_id = p_tenant_id;
  if not found then raise exception 'record_not_found_or_forbidden'; end if;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_clients_trash(pin text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then raise exception 'tenant_access_denied'; end if;
  select pin_hash into v_hash from public.tenant_security where tenant_id = p_tenant_id;
  if v_hash is null or not public.verify_tenant_pin(coalesce(pin,''), v_hash) then raise exception 'invalid_app_password'; end if;
  delete from public.clients where tenant_id = p_tenant_id and deleted_at is not null;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_budgets_trash(pin text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then raise exception 'tenant_access_denied'; end if;
  select pin_hash into v_hash from public.tenant_security where tenant_id = p_tenant_id;
  if v_hash is null or not public.verify_tenant_pin(coalesce(pin,''), v_hash) then raise exception 'invalid_app_password'; end if;
  delete from public.budgets where tenant_id = p_tenant_id and deleted_at is not null;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_expenses_trash(pin text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then raise exception 'tenant_access_denied'; end if;
  select pin_hash into v_hash from public.tenant_security where tenant_id = p_tenant_id;
  if v_hash is null or not public.verify_tenant_pin(coalesce(pin,''), v_hash) then raise exception 'invalid_app_password'; end if;
  delete from public.expenses where tenant_id = p_tenant_id and deleted_at is not null;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_trash(pin text, p_tenant_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_hash text;
begin
  if auth.uid() is null then raise exception 'authentication_required'; end if;
  if p_tenant_id is null or not (public.is_master_admin() or public.is_tenant_member(p_tenant_id)) then raise exception 'tenant_access_denied'; end if;
  select pin_hash into v_hash from public.tenant_security where tenant_id = p_tenant_id;
  if v_hash is null or not public.verify_tenant_pin(coalesce(pin,''), v_hash) then raise exception 'invalid_app_password'; end if;
  delete from public.clients where tenant_id = p_tenant_id and deleted_at is not null;
  delete from public.budgets where tenant_id = p_tenant_id and deleted_at is not null;
  delete from public.expenses where tenant_id = p_tenant_id and deleted_at is not null;
  if to_regclass('public.shopping_items') is not null then
    execute 'delete from public.shopping_items where tenant_id = $1 and deleted_at is not null' using p_tenant_id;
  end if;
  return 'ok';
end;
$$;

-- Remove assinaturas antigas das RPCs que não recebiam tenant_id.
drop function if exists public.set_delete_password(text);
drop function if exists public.hard_delete_client(uuid, text);
drop function if exists public.hard_delete_budget(uuid, text);
drop function if exists public.hard_delete_expense(uuid, text);
drop function if exists public.hard_delete_clients_trash(text);
drop function if exists public.hard_delete_budgets_trash(text);
drop function if exists public.hard_delete_expenses_trash(text);
drop function if exists public.hard_delete_trash(text);

revoke all on function public.set_delete_password(text, uuid) from public, anon;
revoke all on function public.hard_delete_client(uuid, text, uuid) from public, anon;
revoke all on function public.hard_delete_budget(uuid, text, uuid) from public, anon;
revoke all on function public.hard_delete_expense(uuid, text, uuid) from public, anon;
revoke all on function public.hard_delete_clients_trash(text, uuid) from public, anon;
revoke all on function public.hard_delete_budgets_trash(text, uuid) from public, anon;
revoke all on function public.hard_delete_expenses_trash(text, uuid) from public, anon;
revoke all on function public.hard_delete_trash(text, uuid) from public, anon;

grant execute on function public.set_delete_password(text, uuid) to authenticated;
grant execute on function public.hard_delete_client(uuid, text, uuid) to authenticated;
grant execute on function public.hard_delete_budget(uuid, text, uuid) to authenticated;
grant execute on function public.hard_delete_expense(uuid, text, uuid) to authenticated;
grant execute on function public.hard_delete_clients_trash(text, uuid) to authenticated;
grant execute on function public.hard_delete_budgets_trash(text, uuid) to authenticated;
grant execute on function public.hard_delete_expenses_trash(text, uuid) to authenticated;
grant execute on function public.hard_delete_trash(text, uuid) to authenticated;

-- 11) Dados de segurança: nunca disponibilizar hashes de PIN/senha ao navegador.
do $$
begin
  if to_regclass('public.app_security') is not null then
    alter table public.app_security enable row level security;
    revoke all on public.app_security from public, anon, authenticated;
  end if;
end $$;

commit;

-- Após aplicar, teste login, criação de tenant, leitura/gravação das configurações,
-- CRUD de clientes/orçamentos/despesas/notas, notificações e planos em conta de teste.
-- Service Role do backend continua bypassando RLS conforme o comportamento do Supabase.
