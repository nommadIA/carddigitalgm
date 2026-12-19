-- CardDigital GM: hardening mínimo do checkout Mercado Pago.
-- Aplicar somente após revisar em ambiente de homologação.

create or replace function public.is_tenant_member(p_tenant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    auth.uid() is not null
    and p_tenant_id is not null
    and exists (
      select 1
      from public.tenant_memberships as m
      where m.tenant_id = p_tenant_id
        and m.user_id = auth.uid()
    );
$$;

-- Um pagamento Mercado Pago só pode estar associado a um pedido.
-- Índice parcial preserva pedidos pendentes sem mp_payment_id.
create unique index if not exists mp_orders_mp_payment_id_unique
  on public.mp_orders (mp_payment_id)
  where mp_payment_id is not null;

