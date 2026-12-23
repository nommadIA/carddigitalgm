-- ============================================================================
-- CARD DIGITAL GM - ENTREGA INTELIGENTE DE ARQUIVOS (AGÊNCIA & DESIGN)
-- Card 1080x1080px + Texto Personalizado + Link Drive/Site + Prévia OG (WhatsApp/Telegram)
-- Execute este script no SQL Editor do seu Supabase (Database -> SQL Editor).
-- Script 100% idempotente (pode ser executado com segurança mais de uma vez).
-- ============================================================================

-- 1. Adiciona os campos de entrega na tabela public.budgets
alter table public.budgets
  add column if not exists delivery_link text,
  add column if not exists delivery_card_url text,
  add column if not exists delivery_message text,
  add column if not exists delivery_updated_at timestamptz;

-- 2. Adiciona as personalizações individuais padrão de cada usuário em public.app_settings
alter table public.app_settings
  add column if not exists delivery_card_url text,
  add column if not exists delivery_custom_message text;

-- 3. Tabela pública segura para renderização do Card 1080x1080 no WhatsApp e Telegram
-- Armazena APENAS os dados públicos da entrega (nunca expõe valores financeiros, PIX ou dados sensíveis)
create table if not exists public.budget_delivery_shares (
  budget_id uuid primary key references public.budgets(id) on delete cascade,
  tenant_id uuid not null,
  client_name text,
  project_title text,
  company_name text,
  company_logo_url text,
  brand_primary text default '#FE540B',
  delivery_card_url text,
  delivery_headline text default 'Baixe seus arquivos no link abaixo',
  delivery_message text,
  delivery_link text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists budget_delivery_shares_tenant_idx
  on public.budget_delivery_shares (tenant_id);

-- 4. Segurança RLS: leitura pública apenas da entrega (necessária para WhatsApp, Telegram e cliente final)
--    e escrita/exclusão liberada para usuários autenticados do próprio tenant
alter table public.budget_delivery_shares enable row level security;

grant select on public.budget_delivery_shares to anon, authenticated;
grant insert, update, delete on public.budget_delivery_shares to authenticated;

drop policy if exists "budget_delivery_shares_public_read" on public.budget_delivery_shares;
create policy "budget_delivery_shares_public_read"
  on public.budget_delivery_shares
  for select
  to anon, authenticated
  using (true);

drop policy if exists "budget_delivery_shares_auth_insert" on public.budget_delivery_shares;
create policy "budget_delivery_shares_auth_insert"
  on public.budget_delivery_shares
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.budgets b
      where b.id = budget_delivery_shares.budget_id
        and b.tenant_id = budget_delivery_shares.tenant_id
    )
  );

drop policy if exists "budget_delivery_shares_auth_update" on public.budget_delivery_shares;
create policy "budget_delivery_shares_auth_update"
  on public.budget_delivery_shares
  for update
  to authenticated
  using (
    exists (
      select 1 from public.budgets b
      where b.id = budget_delivery_shares.budget_id
        and b.tenant_id = budget_delivery_shares.tenant_id
    )
  )
  with check (
    exists (
      select 1 from public.budgets b
      where b.id = budget_delivery_shares.budget_id
        and b.tenant_id = budget_delivery_shares.tenant_id
    )
  );

drop policy if exists "budget_delivery_shares_auth_delete" on public.budget_delivery_shares;
create policy "budget_delivery_shares_auth_delete"
  on public.budget_delivery_shares
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.budgets b
      where b.id = budget_delivery_shares.budget_id
        and b.tenant_id = budget_delivery_shares.tenant_id
    )
  );
