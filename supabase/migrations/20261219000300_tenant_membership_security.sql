-- CardDigital GM: remove permissive tenant membership policies.
-- Existing tenant records are preserved; creator is treated as owner if legacy membership is missing.

begin;

create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
     and p_tenant_id is not null
     and (
       exists (
         select 1
         from public.tenant_memberships m
         where m.tenant_id = p_tenant_id
           and m.user_id = auth.uid()
       )
       or exists (
         select 1
         from public.tenants t
         where t.id = p_tenant_id
           and t.created_by = auth.uid()
       )
     );
$$;

create or replace function public.is_tenant_admin(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select auth.uid() is not null
     and p_tenant_id is not null
     and (
       exists (
         select 1
         from public.tenant_memberships m
         where m.tenant_id = p_tenant_id
           and m.user_id = auth.uid()
           and m.role in ('owner', 'admin')
       )
       or exists (
         select 1
         from public.tenants t
         where t.id = p_tenant_id
           and t.created_by = auth.uid()
       )
     );
$$;

create or replace function public.is_tenant_member_as(p_tenant_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p_tenant_id is not null
     and p_user_id is not null
     and (
       exists (
         select 1 from public.tenant_memberships m
         where m.tenant_id = p_tenant_id and m.user_id = p_user_id
       )
       or exists (
         select 1 from public.tenants t
         where t.id = p_tenant_id and t.created_by = p_user_id
       )
     );
$$;

create or replace function public.create_tenant(p_name text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_tenant_id uuid;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'authentication_required';
  end if;
  if p_name is null or length(btrim(p_name)) = 0 then
    raise exception 'tenant_name_required';
  end if;

  insert into public.tenants (name, created_by)
  values (left(btrim(p_name), 160), v_user_id)
  returning id into v_tenant_id;

  insert into public.tenant_memberships (tenant_id, user_id, role)
  values (v_tenant_id, v_user_id, 'owner')
  on conflict (tenant_id, user_id) do update set role = 'owner';

  insert into public.market_wallet (tenant_id, user_id, balance)
  values (v_tenant_id, v_user_id, 0)
  on conflict (tenant_id, user_id) do nothing;

  return v_tenant_id;
end;
$$;

-- Membership is no longer publicly enumerable or self-assignable.
drop policy if exists "Users can view their memberships" on public.tenant_memberships;
drop policy if exists allow_insert_tenant_memberships on public.tenant_memberships;
drop policy if exists allow_select_tenant_memberships on public.tenant_memberships;
drop policy if exists allow_insert_tenant_memberships on public.tenant_memberships;
drop policy if exists tenant_isolation_policy on public.tenant_memberships;
drop policy if exists tenant_memberships_insert_own on public.tenant_memberships;
drop policy if exists tm_all_own on public.tenant_memberships;

create policy tenant_memberships_select_scoped
on public.tenant_memberships
for select
to authenticated
using (
  user_id = (select auth.uid())
  or public.is_tenant_member(tenant_id)
);

create policy tenant_memberships_insert_admin
on public.tenant_memberships
for insert
to authenticated
with check (
  role = 'member'
  and public.is_tenant_admin(tenant_id)
);

create policy tenant_memberships_update_admin
on public.tenant_memberships
for update
to authenticated
using (public.is_tenant_admin(tenant_id))
with check (
  role = 'member'
  and public.is_tenant_admin(tenant_id)
);

create policy tenant_memberships_delete_self_or_admin
on public.tenant_memberships
for delete
to authenticated
using (
  (user_id = (select auth.uid()) and role = 'member')
  or (user_id <> (select auth.uid()) and public.is_tenant_admin(tenant_id))
);

revoke all on function public.create_tenant(text) from public, anon;
grant execute on function public.create_tenant(text) to authenticated, service_role;

revoke all on function public.is_tenant_member_as(uuid, uuid) from public, anon;
grant execute on function public.is_tenant_member_as(uuid, uuid) to authenticated, service_role;

commit;
