
-- Habilita extensão pgcrypto
create extension if not exists pgcrypto;

-- 1. ESTRUTURA DE TENANTS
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

-- Permissões e RLS para Tenants e Memberships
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

-- 2. BRANDING TABLE
create table if not exists public.user_branding (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_name text,
  profile_name text,
  avatar_path text,
  logo_path text,
  background_path text,
  primary_color text default '#ff7a00',
  accent_color text default '#3B82F6',
  app_bg_color text default '#0b1220',
  font_family text default 'Inter',
  button_anim text default 'none',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.user_branding enable row level security;

create policy "Users can view own branding" on public.user_branding
  for select using (auth.uid() = user_id);

create policy "Users can insert own branding" on public.user_branding
  for insert with check (auth.uid() = user_id);

create policy "Users can update own branding" on public.user_branding
  for update using (auth.uid() = user_id);

-- 2. FUNÇÕES RPC (Backend Logic)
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
      and m.user_id = auth.uid()
  );
$$;

drop function if exists public.get_my_tenants();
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

  insert into public.tenant_memberships (tenant_id, user_id, role)
  values (v_tenant_id, auth.uid(), 'owner');

  -- Inicializa wallet zerada
  insert into public.market_wallet (tenant_id, balance) values (v_tenant_id, 0);

  return v_tenant_id;
end;
$$;

-- STORAGE BUCKET: branding
insert into storage.buckets (id, name, public) values ('branding', 'branding', true)
on conflict (id) do nothing;

create policy "Branding images are public" on storage.objects
  for select using ( bucket_id = 'branding' );

create policy "Users can upload branding images" on storage.objects
  for insert with check (
    bucket_id = 'branding' and auth.uid() = (storage.foldername(name))[1]::uuid
  );

create policy "Users can update their branding images" on storage.objects
  for update using (
    bucket_id = 'branding' and auth.uid() = (storage.foldername(name))[1]::uuid
  );

-- STORAGE BUCKET: tenant-assets
insert into storage.buckets (id, name, public) values ('tenant-assets', 'tenant-assets', true)
on conflict (id) do nothing;

create policy "Tenant assets are public" on storage.objects
  for select using ( bucket_id = 'tenant-assets' );

create policy "Tenant members can upload assets" on storage.objects
  for insert with check (
    bucket_id = 'tenant-assets' and
    public.is_tenant_member((storage.foldername(name))[1]::uuid)
  );

create policy "Tenant members can update assets" on storage.objects
  for update using (
    bucket_id = 'tenant-assets' and
    public.is_tenant_member((storage.foldername(name))[1]::uuid)
  );

grant execute on function public.get_my_tenants() to authenticated;
grant execute on function public.create_tenant(text) to authenticated;
grant execute on function public.is_tenant_member(uuid) to authenticated;

-- 3. ATUALIZAÇÃO DAS TABELAS EXISTENTES

create table if not exists public.app_settings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  owner uuid references auth.users(id), 
  company_name text,
  pix_key text,
  pix_type text,
  brand_primary text,
  brand_accent text,
  brand_bg text,
  font_family text,
  avatar_url text,
  company_logo_url text,
  timbrado_url text,
  theme_presets jsonb default '[]',
  app_background_url text,
  app_background_fit text default 'cover',
  app_background_opacity numeric default 1,
  app_background_pos_x text default '50%',
  app_background_pos_y text default '50%',
  app_background_scale numeric default 1,
  app_background_blur numeric default 10,
  mobile_app_background_url text,
  mobile_app_background_fit text default 'cover',
  mobile_app_background_opacity numeric default 0.18,
  mobile_app_background_pos_x text default '50%',
  mobile_app_background_pos_y text default '50%',
  mobile_app_background_scale numeric default 1.2,
  mobile_app_background_blur numeric default 10,
  budget_approved_reminder_enabled boolean default false,
  budget_approved_reminder_times jsonb default '[]',
  bio_config jsonb default '{}',
  app_scale numeric default 1.0,
  mobile_scale numeric default 1.5,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(tenant_id)
);

alter table public.app_settings enable row level security;

drop policy if exists "settings_select" on public.app_settings;
create policy "settings_select" on public.app_settings
  for select using (true);

drop policy if exists "settings_insert" on public.app_settings;
create policy "settings_insert" on public.app_settings
  for insert with check (
    (tenant_id is not null and public.is_tenant_member(tenant_id)) or
    (owner = auth.uid()) or
    (auth.uid() is not null)
  );

drop policy if exists "settings_update" on public.app_settings;
create policy "settings_update" on public.app_settings
  for update using (
    (tenant_id is not null and public.is_tenant_member(tenant_id)) or
    (owner = auth.uid()) or
    (auth.uid() is not null)
  );

alter table public.app_settings add column if not exists bio_config jsonb default '{}';
alter table public.app_settings add column if not exists website_logo_url text;

-- Clients
alter table public.clients 
add column if not exists tenant_id uuid references public.tenants(id);

alter table public.clients add column if not exists instagram text;
alter table public.clients add column if not exists deleted_at timestamptz;

-- Budgets
alter table public.budgets 
add column if not exists tenant_id uuid references public.tenants(id);

alter table public.budgets add column if not exists deleted_at timestamptz;

-- ✅ FIX: Add delivery_days column (Essential for saving budgets)
alter table public.budgets
add column if not exists delivery_days numeric default 5;

alter table public.budgets
add column if not exists validity_days numeric default 5;

-- FIX BUDGETS STATUS CONSTRAINT
do $$
begin
  alter table public.budgets drop constraint if exists budgets_status_check;
  alter table public.budgets add constraint budgets_status_check 
    check (status in ('AGUARDANDO', 'APROVADO', 'PRODUCAO', 'CONCLUIDO', 'CANCELADO'));
exception when others then null;
end $$;

-- FIX BUDGET ITEMS SERVICE TYPE CONSTRAINT
do $$
begin
  alter table public.budget_items drop constraint if exists budget_items_service_type_check;
exception when others then null;
end $$;

-- EXPENSES
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id),
  user_id uuid references auth.users(id) default auth.uid(),
  description text not null,
  amount numeric not null,
  due_date date,
  paid boolean default false,
  created_at timestamptz default now(),
  deleted_at timestamptz,
  deleted_by uuid
);

alter table public.expenses add column if not exists deleted_at timestamptz;
alter table public.expenses add column if not exists deleted_by uuid;
alter table public.expenses add column if not exists is_recurring boolean default false;
alter table public.expenses add column if not exists reminder_time text;

do $$
begin
  alter table public.expenses alter column user_id set default auth.uid();
exception
  when others then null;
end $$;

-- Budget Items
create table if not exists public.budget_items (
  id uuid primary key default gen_random_uuid(),
  budget_id uuid references public.budgets(id) on delete cascade,
  description text not null,
  service_type text default 'AGENCIA',
  quantity numeric default 1,
  unit_price numeric default 0,
  total numeric default 0,
  width numeric,
  height numeric,
  created_at timestamptz default now()
);

-- ==========================================
-- 4. MARKET / SHOPPING LIST TABLES
-- ==========================================

create table if not exists public.market_wallet (
  tenant_id uuid primary key references public.tenants(id) on delete cascade,
  balance numeric default 0,
  updated_at timestamptz default now()
);

create table if not exists public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  name text not null,
  quantity numeric default 1,
  unit_price numeric default 0,
  is_checked boolean default false,
  bought_at timestamptz,
  created_at timestamptz default now(),
  deleted_at timestamptz,
  deleted_by uuid
);

alter table public.shopping_items add column if not exists deleted_at timestamptz;
alter table public.shopping_items add column if not exists deleted_by uuid;

create table if not exists public.market_transactions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  amount numeric not null,
  note text,
  items jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz default now()
);

-- Adiciona a coluna items caso a tabela já exista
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

-- Seed básico
insert into public.market_catalog_items (name, category, typical_unit_price) values 
('Arroz 5kg', 'Alimentos', 28.90),
('Feijão Carioca 1kg', 'Alimentos', 8.50),
('Açúcar Refinado 1kg', 'Alimentos', 4.99),
('Óleo de Soja 900ml', 'Alimentos', 6.50),
('Leite Integral 1L', 'Bebidas', 5.20),
('Café em Pó 500g', 'Alimentos', 18.00),
('Sabão em Pó 800g', 'Limpeza', 14.50),
('Detergente Líquido', 'Limpeza', 2.50),
('Papel Higiênico 12un', 'Higiene', 22.00),
('Creme Dental', 'Higiene', 5.90),
('Refrigerante 2L', 'Bebidas', 9.00),
('Pão de Forma', 'Alimentos', 10.00),
('Manteiga 200g', 'Alimentos', 12.00),
('Ovos Dúzia', 'Hortifruti', 14.00),
('Banana Prata kg', 'Hortifruti', 6.99),
('Tomate kg', 'Hortifruti', 8.99),
('Cebola kg', 'Hortifruti', 5.99),
('Batata kg', 'Hortifruti', 6.99),
('Alcatra kg', 'Carnes', 45.90),
('Frango Inteiro kg', 'Carnes', 14.90)
on conflict do nothing;

-- Policies for Market
alter table public.market_wallet enable row level security;
alter table public.shopping_items enable row level security;
alter table public.market_transactions enable row level security;
alter table public.market_catalog_items enable row level security;

create policy "wallet_select" on public.market_wallet for select using (public.is_tenant_member(tenant_id));
create policy "wallet_update" on public.market_wallet for update using (public.is_tenant_member(tenant_id));

create policy "shopping_select" on public.shopping_items for select using (public.is_tenant_member(tenant_id));
create policy "shopping_insert" on public.shopping_items for insert with check (public.is_tenant_member(tenant_id));
create policy "shopping_update" on public.shopping_items for update using (public.is_tenant_member(tenant_id));
create policy "shopping_delete" on public.shopping_items for delete using (public.is_tenant_member(tenant_id));

create policy "trans_select" on public.market_transactions for select using (public.is_tenant_member(tenant_id));
create policy "catalog_select" on public.market_catalog_items for select using (true);

-- ==========================================
-- 5. MARKET RPC FUNCTIONS
-- ==========================================

create or replace function public.market_wallet_topup(p_tenant_id uuid, p_amount numeric, p_note text)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_balance numeric;
begin
  insert into public.market_wallet (tenant_id, balance)
  values (p_tenant_id, 0)
  on conflict (tenant_id) do nothing;

  update public.market_wallet
  set balance = balance + p_amount, updated_at = now()
  where tenant_id = p_tenant_id
  returning balance into v_new_balance;

  insert into public.market_transactions (tenant_id, amount, note, created_by)
  values (p_tenant_id, p_amount, p_note, auth.uid());

  return v_new_balance;
end;
$$;

create or replace function public.market_wallet_spend(p_tenant_id uuid, p_amount numeric, p_note text, p_items jsonb default null)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance numeric;
  v_new_balance numeric;
begin
  select balance into v_balance from public.market_wallet where tenant_id = p_tenant_id;
  
  if v_balance is null then 
     v_balance := 0; 
  end if;

  if v_balance < p_amount then
     raise exception 'Saldo insuficiente na carteira (Atual: %, Necessário: %)', v_balance, p_amount;
  end if;

  update public.market_wallet
  set balance = balance - p_amount, updated_at = now()
  where tenant_id = p_tenant_id
  returning balance into v_new_balance;

  insert into public.market_transactions (tenant_id, amount, note, created_by, items)
  values (p_tenant_id, -p_amount, p_note, auth.uid(), p_items);

  return v_new_balance;
end;
$$;

create or replace function public.market_trash_delete_permanently(p_tenant_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.shopping_items
  where tenant_id = p_tenant_id
    and deleted_at is not null;
    
  return 'ok';
end;
$$;

grant execute on function public.market_wallet_topup(uuid, numeric, text) to authenticated;
grant execute on function public.market_wallet_spend(uuid, numeric, text, jsonb) to authenticated;
grant execute on function public.market_trash_delete_permanently(uuid) to authenticated;

-- ==========================================
-- 6. POLÍTICAS RLS DAS OUTRAS TABELAS
-- ==========================================

-- CLIENTS POLICIES
do $$
begin
  alter table public.clients enable row level security;
  drop policy if exists "clients_select" on public.clients;
  create policy "clients_select" on public.clients for select using (public.is_tenant_member(tenant_id));

  drop policy if exists "clients_insert" on public.clients;
  create policy "clients_insert" on public.clients for insert with check (public.is_tenant_member(tenant_id));

  drop policy if exists "clients_update" on public.clients;
  create policy "clients_update" on public.clients for update using (public.is_tenant_member(tenant_id));

  drop policy if exists "clients_delete" on public.clients;
  create policy "clients_delete" on public.clients for delete using (public.is_tenant_member(tenant_id));
end $$;

-- BUDGETS POLICIES
do $$
begin
  alter table public.budgets enable row level security;
  drop policy if exists "budgets_select" on public.budgets;
  create policy "budgets_select" on public.budgets for select using (public.is_tenant_member(tenant_id));

  drop policy if exists "budgets_insert" on public.budgets;
  create policy "budgets_insert" on public.budgets for insert with check (public.is_tenant_member(tenant_id));

  drop policy if exists "budgets_update" on public.budgets;
  create policy "budgets_update" on public.budgets for update using (public.is_tenant_member(tenant_id));

  drop policy if exists "budgets_delete" on public.budgets;
  create policy "budgets_delete" on public.budgets for delete using (public.is_tenant_member(tenant_id));
end $$;

-- EXPENSES POLICIES
do $$
begin
  alter table public.expenses enable row level security;

  drop policy if exists "expenses_select" on public.expenses;
  create policy "expenses_select" on public.expenses for select using (public.is_tenant_member(tenant_id));

  drop policy if exists "expenses_insert" on public.expenses;
  create policy "expenses_insert" on public.expenses for insert with check (public.is_tenant_member(tenant_id));

  drop policy if exists "expenses_update" on public.expenses;
  create policy "expenses_update" on public.expenses for update using (public.is_tenant_member(tenant_id));

  drop policy if exists "expenses_delete" on public.expenses;
  create policy "expenses_delete" on public.expenses for delete using (public.is_tenant_member(tenant_id));
end $$;

-- BUDGET_ITEMS POLICIES
do $$
begin
  alter table public.budget_items enable row level security;
  drop policy if exists "budget_items_select" on public.budget_items;
  execute $p$
    create policy "budget_items_select"
    on public.budget_items for select
    using ( exists ( select 1 from public.budgets b where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id) ) );
  $p$;

  drop policy if exists "budget_items_insert" on public.budget_items;
  execute $p$
    create policy "budget_items_insert"
    on public.budget_items for insert
    with check ( exists ( select 1 from public.budgets b where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id) ) );
  $p$;
  
  drop policy if exists "budget_items_all" on public.budget_items;
  execute $p$
    create policy "budget_items_all"
    on public.budget_items for all
    using ( exists ( select 1 from public.budgets b where b.id = budget_items.budget_id and public.is_tenant_member(b.tenant_id) ) );
  $p$;
end $$;

-- LIXEIRA E SEGURANÇA
create table if not exists public.app_security (
  id int primary key default 1,
  password_hash text not null,
  pin_hash text
);

-- Não cria PIN/senha padrão conhecida; configure uma senha individual após a instalação.

grant select on public.app_security to authenticated;

create or replace function public.hard_delete_expense(p_expense_id uuid, p_password text)
returns text
language plpgsql
security definer
as $$
declare
  v_hash text;
begin
  select pin_hash into v_hash from public.app_security where id = 1;
  if v_hash is null or v_hash != crypt(p_password, v_hash) then
    raise exception 'invalid_app_password';
  end if;

  delete from public.expenses where id = p_expense_id;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_expenses_trash(pin text)
returns text
language plpgsql
security definer
as $$
declare
  v_hash text;
begin
  select pin_hash into v_hash from public.app_security where id = 1;
  if v_hash is null or v_hash != crypt(pin, v_hash) then
     raise exception 'invalid_app_password';
  end if;

  delete from public.expenses where deleted_at is not null;
  return 'ok';
end;
$$;

create or replace function public.hard_delete_trash(pin text)
returns text
language plpgsql
security definer
as $$
declare
  v_hash text;
begin
  select pin_hash into v_hash from public.app_security where id = 1;
  if v_hash is null or v_hash != crypt(pin, v_hash) then
     raise exception 'invalid_app_password';
  end if;

  delete from public.clients where deleted_at is not null;
  delete from public.budgets where deleted_at is not null;
  delete from public.expenses where deleted_at is not null;
  delete from public.shopping_items where deleted_at is not null;

  return 'ok';
end;
$$;

-- ==========================================
-- 7. FINANCE MONTHLY ARCHIVES
-- ==========================================

create table if not exists public.finance_monthly_archives (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  month date not null,
  totals jsonb default '{}',
  lists jsonb default '{}',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique(tenant_id, month)
);

alter table public.finance_monthly_archives enable row level security;
create policy "finance_archives_select" on public.finance_monthly_archives for select using (public.is_tenant_member(tenant_id));

create or replace function public.finance_archive_month(p_tenant_id uuid, p_month date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_start date := date_trunc('month', p_month);
  v_end date := v_start + interval '1 month';
  
  v_income numeric;
  v_expense numeric;
  v_net numeric;
  
  v_top_clients jsonb;
  v_top_categories jsonb;
begin
  select coalesce(sum(total_amount), 0) into v_income
  from budgets
  where tenant_id = p_tenant_id
    and status in ('APROVADO', 'CONCLUIDO')
    and created_at >= v_start and created_at < v_end
    and deleted_at is null;

  select coalesce(sum(amount), 0) into v_expense
  from expenses
  where tenant_id = p_tenant_id
    and due_date >= v_start and due_date < v_end
    and deleted_at is null;

  v_net := v_income - v_expense;

  select jsonb_agg(t) into v_top_clients
  from (
    select client_name as name, sum(total_amount) as total
    from budgets
    where tenant_id = p_tenant_id
      and status in ('APROVADO', 'CONCLUIDO')
      and created_at >= v_start and created_at < v_end
      and deleted_at is null
    group by client_name
    order by total desc
    limit 10
  ) t;

  select jsonb_agg(t) into v_top_categories
  from (
    select description as category, sum(amount) as total
    from expenses
    where tenant_id = p_tenant_id
      and due_date >= v_start and due_date < v_end
      and deleted_at is null
    group by description
    order by total desc
    limit 10
  ) t;

  insert into finance_monthly_archives (tenant_id, month, totals, lists, updated_at)
  values (
    p_tenant_id, 
    v_start, 
    jsonb_build_object('income', v_income, 'expense', v_expense, 'net', v_net),
    jsonb_build_object('top_clients', coalesce(v_top_clients, '[]'::jsonb), 'top_expense_categories', coalesce(v_top_categories, '[]'::jsonb)),
    now()
  )
  on conflict (tenant_id, month) do update
  set totals = excluded.totals,
      lists = excluded.lists,
      updated_at = now();

end;
$$;

grant execute on function public.finance_archive_month(uuid, date) to authenticated;

-- ==========================================
-- 8. FINANCE REPORTS (MANUAL/SAVED)
-- ==========================================

create table if not exists public.finance_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  created_by uuid references auth.users(id) default auth.uid(),
  title text not null,
  month_ref text,
  period_start date,
  period_end date,
  totals jsonb default '{}',
  items jsonb default '[]',
  archived_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.finance_reports enable row level security;

-- Garantir permissões de acesso
grant all on public.finance_reports to authenticated;
grant all on public.finance_reports to service_role;

do $$
begin
  drop policy if exists "finance_reports_select" on public.finance_reports;
  create policy "finance_reports_select" on public.finance_reports for select using (public.is_tenant_member(tenant_id));

  drop policy if exists "finance_reports_insert" on public.finance_reports;
  create policy "finance_reports_insert" on public.finance_reports for insert with check (public.is_tenant_member(tenant_id));

  drop policy if exists "finance_reports_update" on public.finance_reports;
  create policy "finance_reports_update" on public.finance_reports for update using (public.is_tenant_member(tenant_id));

  drop policy if exists "finance_reports_delete" on public.finance_reports;
  create policy "finance_reports_delete" on public.finance_reports for delete using (
    tenant_id in (
      select m.tenant_id 
      from public.tenant_memberships m 
      where m.user_id = auth.uid()
    )
  );
end $$;

-- ==========================================
-- 9. STORAGE BUCKETS & POLICIES
-- ==========================================

-- STORAGE BUCKET: timbrados
insert into storage.buckets (id, name, public) values ('timbrados', 'timbrados', true)
on conflict (id) do nothing;

create policy "Timbrados are public" on storage.objects
  for select using ( bucket_id = 'timbrados' );

create policy "Users can upload timbrados" on storage.objects
  for insert with check ( bucket_id = 'timbrados' );

create policy "Users can update their timbrados" on storage.objects
  for update using ( bucket_id = 'timbrados' );


-- ============================================================================
-- 10. PLANOS / ASSINATURAS (base mínima para instalação unificada)
-- ============================================================================
ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS app_plans_config JSONB DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id UUID,
  user_email TEXT,
  user_name TEXT,
  phone TEXT,
  plan_id TEXT DEFAULT 'intermediario',
  status TEXT DEFAULT 'teste',
  gateway TEXT DEFAULT 'pix',
  starts_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '7 days'),
  requested_plan_id TEXT,
  requested_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_user_email_lower_idx
  ON public.subscriptions (lower(user_email))
  WHERE user_email IS NOT NULL;

CREATE INDEX IF NOT EXISTS subscriptions_tenant_id_idx
  ON public.subscriptions (tenant_id);



-- ============================================================================
-- HARDENING FINAL: migração de segurança aplicada ao setup legado.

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
