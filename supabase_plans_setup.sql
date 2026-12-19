-- ============================================================================
-- CARD DIGITAL GM - SCRIPT DE CONFIGURAÇÃO DE PLANOS E ASSINATURAS
-- Execute este script no SQL Editor do seu Supabase (Database -> SQL Editor).
-- Script 100% idempotente (pode ser executado com segurança mais de uma vez).
-- ============================================================================

-- 1. Adiciona a coluna app_plans_config na tabela app_settings (se ainda não existir)
alter table public.app_settings
  add column if not exists app_plans_config jsonb default '{}'::jsonb;

-- 2. Garante a tabela public.subscriptions e adiciona as colunas necessárias
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references public.tenants(id) on delete cascade,
  user_email text,
  plan_id text default 'intermediario',
  status text default 'teste',
  gateway text default 'pix',
  starts_at timestamptz default now(),
  expires_at timestamptz default (now() + interval '7 days'),
  created_at timestamptz default now()
);

alter table public.subscriptions
  add column if not exists user_id uuid,
  add column if not exists user_name text,
  add column if not exists phone text,
  add column if not exists requested_plan_id text,
  add column if not exists requested_at timestamptz,
  add column if not exists notes text,
  add column if not exists updated_at timestamptz default now();

-- Garante que tenant_id possa ser opcional em registros prévios por e-mail
alter table public.subscriptions
  alter column tenant_id drop not null;

-- Índice único case-insensitive por e-mail para sincronização e upsert seguros
create unique index if not exists subscriptions_user_email_lower_idx
  on public.subscriptions (lower(user_email))
  where user_email is not null;

create index if not exists subscriptions_tenant_id_idx
  on public.subscriptions (tenant_id);

-- 3. Segurança RLS: sessão autenticada, tenant e proprietário.
create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $
  select auth.uid() is not null
     and p_tenant_id is not null
     and exists (
       select 1 from public.tenant_memberships m
       where m.tenant_id = p_tenant_id and m.user_id = auth.uid()
     );
$;

create or replace function public.is_master_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $
  select auth.uid() is not null
     and lower(coalesce(auth.jwt() ->> 'email','')) in (
       'gmedificacao@gmail.com',
       'carddigitalgm@gmail.com',
       'gmcomunicacao@gmail.com',
       'admin@carddigital.com'
     );
$;

revoke all on function public.is_tenant_member(uuid) from public, anon;
revoke all on function public.is_master_admin() from public, anon;
grant execute on function public.is_tenant_member(uuid) to authenticated, service_role;
grant execute on function public.is_master_admin() to authenticated, service_role;

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon;
grant select, insert, update, delete on public.subscriptions to authenticated, service_role;

drop policy if exists "subscriptions_allow" on public.subscriptions;
drop policy if exists subscriptions_select_scoped on public.subscriptions;
drop policy if exists subscriptions_insert_scoped on public.subscriptions;
drop policy if exists subscriptions_update_scoped on public.subscriptions;
drop policy if exists subscriptions_delete_admin_only on public.subscriptions;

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

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon;
grant select, insert, update, delete on public.app_settings to authenticated, service_role;

drop policy if exists "settings_allow_all" on public.app_settings;
drop policy if exists settings_select_scoped on public.app_settings;
drop policy if exists settings_insert_scoped on public.app_settings;
drop policy if exists settings_update_scoped on public.app_settings;
drop policy if exists settings_delete_scoped on public.app_settings;

create policy settings_select_scoped on public.app_settings
for select to authenticated
using (public.is_master_admin() or owner = auth.uid() or public.is_tenant_member(tenant_id));

create policy settings_insert_scoped on public.app_settings
for insert to authenticated
with check (
  public.is_master_admin()
  or (owner = auth.uid() and (tenant_id is null or public.is_tenant_member(tenant_id)))
  or public.is_tenant_member(tenant_id)
);

create policy settings_update_scoped on public.app_settings
for update to authenticated
using (public.is_master_admin() or owner = auth.uid() or public.is_tenant_member(tenant_id))
with check (
  public.is_master_admin()
  or (owner = auth.uid() and (tenant_id is null or public.is_tenant_member(tenant_id)))
  or public.is_tenant_member(tenant_id)
);

create policy settings_delete_scoped on public.app_settings
for delete to authenticated
using (public.is_master_admin() or owner = auth.uid() or public.is_tenant_member(tenant_id));

ALTER TABLE public.app_settings
  ADD COLUMN IF NOT EXISTS website_logo_url text;

CREATE OR REPLACE VIEW public.public_bio_settings
WITH (security_barrier = true)
AS
SELECT
  id, tenant_id, company_name, brand_primary, brand_accent, brand_bg,
  company_logo_url, website_logo_url, avatar_url, pix_key, pix_type,
  COALESCE(bio_config, '{}'::jsonb)
    - ARRAY[
        'mp_orders','mp_orders_updated_at','plans_config',
        'users_registry','users_registry_updated_at',
        'orders','orders_updated_at','admin_notes','private_data'
      ]::text[] AS bio_config
FROM public.app_settings;

REVOKE ALL ON public.public_bio_settings FROM PUBLIC;
GRANT SELECT ON public.public_bio_settings TO anon, authenticated;

-- 4. Garante o registro do Administrador Master com acesso irrestrito
insert into public.subscriptions (
  tenant_id,
  user_email,
  user_name,
  plan_id,
  status,
  gateway,
  starts_at,
  expires_at,
  notes,
  updated_at
)
select
  '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid,
  'gmedificacao@gmail.com',
  'GM Edificação (Administrador Master)',
  'adm',
  'adm',
  'master',
  now(),
  null,
  'Conta oficial do proprietário e desenvolvedor',
  now()
where exists (
  select 1 from public.tenants where id = '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid
)
on conflict ((lower(user_email))) where user_email is not null
do update set
  plan_id = 'adm',
  status = 'adm',
  expires_at = null,
  updated_at = now();

-- 5. Tabela dedicada de Notificações Direcionadas para o App dos Usuários
-- Garante que alterações de plano, confirmações de pagamento e avisos manuais
-- cheguem ao app/dispositivo instalado mesmo se o app estava fechado na hora do envio.
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid,
  user_email text,
  title text not null,
  message text not null,
  type text default 'system',
  url text default '/planos',
  read boolean default false,
  created_by text,
  created_at timestamptz default now()
);

create index if not exists user_notifications_tenant_created_idx
  on public.user_notifications (tenant_id, created_at desc);

create index if not exists user_notifications_email_created_idx
  on public.user_notifications (lower(user_email), created_at desc);

alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from anon, authenticated;
grant select, insert on public.user_notifications to authenticated;
grant update (read) on public.user_notifications to authenticated, service_role;

drop policy if exists "user_notifications_allow" on public.user_notifications;
drop policy if exists user_notifications_select_scoped on public.user_notifications;
drop policy if exists user_notifications_update_own_read on public.user_notifications;

create policy user_notifications_insert_admin on public.user_notifications
for insert to authenticated with check (public.is_master_admin());

create policy user_notifications_select_scoped on public.user_notifications
for select to authenticated
using (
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

-- Habilita entrega instantânea em tempo real via Supabase Realtime (idempotente)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.user_notifications;
    exception when duplicate_object then
      null;
    end;
    begin
      alter publication supabase_realtime add table public.subscriptions;
    exception when duplicate_object then
      null;
    end;
  end if;
end $$;

