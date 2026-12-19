-- ============================================================================
-- CARDDIGITAL GM — CORREÇÃO SEGURA DE TENANTS / MEMBERSHIPS
-- Corrige o erro 42501 sem liberar acesso anônimo ou dados de outros tenants.
-- Execute após backup. Não concede GRANT ALL a anon/authenticated.
-- ============================================================================

begin;

grant usage on schema public to anon, authenticated, service_role;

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
revoke insert, update, delete on public.tenants, public.tenant_memberships from authenticated;
grant select on public.tenants, public.tenant_memberships to authenticated;

create policy tenants_select_own on public.tenants
for select to authenticated
using (
  exists (
    select 1 from public.tenant_memberships m
    where m.tenant_id = tenants.id and m.user_id = auth.uid()
  )
  or lower(coalesce(auth.jwt() ->> 'email','')) = 'gmedificacao@gmail.com'
);

create policy memberships_select_own on public.tenant_memberships
for select to authenticated
using (
  user_id = auth.uid()
  or lower(coalesce(auth.jwt() ->> 'email','')) = 'gmedificacao@gmail.com'
);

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
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;
  if v_name is null or length(v_name) > 120 then
    raise exception 'invalid_tenant_name';
  end if;

  insert into public.tenants (name)
  values (v_name)
  returning id into v_tenant_id;

  insert into public.tenant_memberships (tenant_id, user_id, role)
  values (v_tenant_id, auth.uid(), 'owner');

  if to_regclass('public.market_wallet') is not null then
    execute 'insert into public.market_wallet (tenant_id, balance) values ($1, 0) on conflict do nothing'
      using v_tenant_id;
  end if;

  return v_tenant_id;
end;
$$;

revoke all on function public.is_tenant_member(uuid) from public, anon;
revoke all on function public.get_my_tenants() from public, anon;
revoke all on function public.create_tenant(text) from public, anon;
grant execute on function public.is_tenant_member(uuid) to authenticated, service_role;
grant execute on function public.get_my_tenants() to authenticated, service_role;
grant execute on function public.create_tenant(text) to authenticated, service_role;

commit;
