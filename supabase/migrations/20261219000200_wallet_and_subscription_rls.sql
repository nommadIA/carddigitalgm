-- CardDigital GM: restringe assinaturas e protege as operações da carteira.
-- Não aplicar em produção sem homologar os fluxos de planos e Mercado.

begin;

-- Assinaturas: leitura apenas do próprio usuário; administração pelo ADM Master.
drop policy if exists subscriptions_allow on public.subscriptions;
drop policy if exists subscriptions_owner_read on public.subscriptions;
drop policy if exists subscriptions_admin_manage on public.subscriptions;

create policy subscriptions_owner_read
on public.subscriptions
for select
to authenticated
using (
  user_id = (select auth.uid())
  or lower(coalesce(user_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

create policy subscriptions_admin_manage
on public.subscriptions
for all
to authenticated
using (
  lower(coalesce(auth.jwt() ->> 'email', '')) in (
    'gmedificacao@gmail.com',
    'carddigitalgm@gmail.com',
    'gmcomunicacao@gmail.com'
  )
)
with check (
  lower(coalesce(auth.jwt() ->> 'email', '')) in (
    'gmedificacao@gmail.com',
    'carddigitalgm@gmail.com',
    'gmcomunicacao@gmail.com'
  )
);

-- Compra: debita atomicamente somente a carteira do usuário autenticado.
create or replace function public.market_wallet_spend(
  p_tenant_id uuid,
  p_amount numeric,
  p_note text,
  p_items jsonb default null
)
returns numeric
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_new_balance numeric;
begin
  if v_user_id is null then
    raise exception 'authentication_required';
  end if;
  if p_tenant_id is null or p_amount is null or p_amount <= 0 then
    raise exception 'invalid_wallet_spend';
  end if;
  if not public.is_tenant_member(p_tenant_id) then
    raise exception 'tenant_access_denied';
  end if;

  update public.market_wallet
     set balance = coalesce(balance, 0) - p_amount,
         updated_at = now()
   where tenant_id = p_tenant_id
     and user_id = v_user_id
     and coalesce(balance, 0) >= p_amount
  returning balance into v_new_balance;

  if not found then
    raise exception 'insufficient_balance_or_wallet_not_found';
  end if;

  insert into public.market_transactions
    (tenant_id, user_id, amount, note, created_by, items, type)
  values
    (p_tenant_id, v_user_id, -p_amount, p_note, v_user_id, p_items, 'SPEND');

  return v_new_balance;
end;
$$;

-- Recarga somente por proprietário/administrador do tenant; valores positivos.
create or replace function public.market_wallet_topup(
  p_tenant_id uuid,
  p_user_id uuid,
  p_amount numeric,
  p_note text
)
returns numeric
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_new_balance numeric;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;
  if p_tenant_id is null or p_user_id is null or p_amount is null or p_amount <= 0 then
    raise exception 'invalid_wallet_topup';
  end if;
  if not public.is_tenant_admin(p_tenant_id) then
    raise exception 'tenant_admin_required_for_topup';
  end if;
  if not public.is_tenant_member_as(p_tenant_id, p_user_id) then
    raise exception 'target_user_not_in_tenant';
  end if;

  insert into public.market_wallet (tenant_id, user_id, balance)
  values (p_tenant_id, p_user_id, 0)
  on conflict (tenant_id, user_id) do nothing;

  update public.market_wallet
     set balance = coalesce(balance, 0) + p_amount,
         updated_at = now()
   where tenant_id = p_tenant_id and user_id = p_user_id
  returning balance into v_new_balance;

  insert into public.market_transactions
    (tenant_id, user_id, amount, note, created_by, type)
  values
    (p_tenant_id, p_user_id, p_amount, p_note, auth.uid(), 'TOPUP');

  return v_new_balance;
end;
$$;

-- Ajuste manual de saldo também exige administrador do tenant.
create or replace function public.market_wallet_set_balance(
  p_tenant_id uuid,
  p_balance numeric
)
returns numeric
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null or not public.is_tenant_admin(p_tenant_id) then
    raise exception 'tenant_admin_required';
  end if;
  if p_balance is null or p_balance < 0 then
    raise exception 'invalid_wallet_balance';
  end if;

  update public.market_wallet
     set balance = p_balance, updated_at = now()
   where tenant_id = p_tenant_id;

  return p_balance;
end;
$$;

-- RPCs financeiras não ficam disponíveis para usuários anônimos.
revoke all on function public.market_wallet_spend(uuid, numeric, text, jsonb) from public, anon;
revoke all on function public.market_wallet_topup(uuid, uuid, numeric, text) from public, anon;
revoke all on function public.market_wallet_set_balance(uuid, numeric) from public, anon;
grant execute on function public.market_wallet_spend(uuid, numeric, text, jsonb) to authenticated, service_role;
grant execute on function public.market_wallet_topup(uuid, uuid, numeric, text) to authenticated, service_role;
grant execute on function public.market_wallet_set_balance(uuid, numeric) to authenticated, service_role;

-- Remove políticas permissivas que permitiam alterar saldo diretamente.
drop policy if exists tenant_isolation_policy on public.market_wallet;
drop policy if exists wallet_owner_access on public.market_wallet;

create policy market_wallet_read_own_or_admin
on public.market_wallet
for select
to authenticated
using (user_id = (select auth.uid()) or public.is_tenant_admin(tenant_id));

create policy market_wallet_reset_own_or_admin
on public.market_wallet
for update
to authenticated
using (user_id = (select auth.uid()) or public.is_tenant_admin(tenant_id))
with check (
  (user_id = (select auth.uid()) and coalesce(balance, 0) = 0)
  or public.is_tenant_admin(tenant_id)
);

-- Histórico: leitura e exclusão somente do próprio usuário (ou leitura do admin).
drop policy if exists "Users can delete their own market transactions" on public.market_transactions;
drop policy if exists market_transactions_delete on public.market_transactions;
drop policy if exists market_transactions_insert on public.market_transactions;
drop policy if exists market_transactions_rw on public.market_transactions;
drop policy if exists market_transactions_select on public.market_transactions;
drop policy if exists market_transactions_insert on public.market_transactions;
drop policy if exists market_transactions_update on public.market_transactions;
drop policy if exists trans_delete on public.market_transactions;
drop policy if exists market_transactions_update on public.market_transactions;
drop policy if exists tenant_isolation_policy on public.market_transactions;
drop policy if exists trans_delete on public.market_transactions;

create policy market_transactions_read_own_or_admin
on public.market_transactions
for select
to authenticated
using (created_by = (select auth.uid()) or public.is_tenant_admin(tenant_id));

create policy market_transactions_delete_own
on public.market_transactions
for delete
to authenticated
using (created_by = (select auth.uid()) or public.is_tenant_admin(tenant_id));

commit;
