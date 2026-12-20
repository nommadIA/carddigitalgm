-- Atomic Mercado Pago payment activation and refund revocation.
-- Applied to Supabase project hbvqfpqnuzvzcvhnickt.

create table if not exists public.mp_order_activations (
  order_id uuid primary key references public.mp_orders(id) on delete restrict,
  mp_payment_id text not null unique,
  user_email text not null,
  activated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  subscription_id uuid,
  created_at timestamptz not null default now()
);
alter table public.mp_order_activations enable row level security;
revoke all on public.mp_order_activations from public, anon, authenticated;
grant select, insert, update, delete on public.mp_order_activations to service_role;

create or replace function public.mp_activate_order_atomic(
  p_order_id uuid, p_mp_payment_id text, p_paid_amount numeric, p_currency text,
  p_payment_method text, p_mp_status text, p_mp_status_detail text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_order public.mp_orders%rowtype;
  v_now timestamptz := clock_timestamp();
  v_subscription_id uuid;
  v_activated_at timestamptz;
  v_expires_at timestamptz;
  v_existing_payment_id text;
  v_plans jsonb;
  v_registry jsonb;
  v_next_record jsonb;
  v_found boolean := false;
  v_email text;
  v_plan_name text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_order_id is null or coalesce(trim(p_mp_payment_id), '') = ''
     or lower(coalesce(p_mp_status,'')) <> 'approved'
     or upper(coalesce(p_currency,'')) <> 'BRL' or p_paid_amount is null then
    raise exception 'invalid_payment_confirmation' using errcode = '22023';
  end if;
  select * into v_order from public.mp_orders where id=p_order_id for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if round(p_paid_amount,2) <> round(v_order.amount,2) then
    raise exception 'payment_amount_mismatch' using errcode = '22023';
  end if;
  if v_order.status='refunded' or v_order.mp_status in ('refunded','charged_back') then
    raise exception 'refunded_order_cannot_be_activated' using errcode = '22023';
  end if;
  select a.activated_at,a.expires_at,a.subscription_id,a.mp_payment_id
    into v_activated_at,v_expires_at,v_subscription_id,v_existing_payment_id
  from public.mp_order_activations a where a.order_id=p_order_id;
  if found then
    if v_existing_payment_id <> p_mp_payment_id then
      raise exception 'order_already_activated_by_another_payment' using errcode = '23505';
    end if;
    return jsonb_build_object('activated_at',v_activated_at,'expires_at',v_expires_at,
      'subscription_id',v_subscription_id,'already_applied',true);
  end if;

  v_email := lower(trim(v_order.user_email));
  v_plan_name := coalesce(nullif(v_order.plan_name,''),v_order.plan_id);
  insert into public.subscriptions (
    user_email,user_name,phone,user_id,tenant_id,plan_id,status,gateway,starts_at,expires_at,notes,updated_at
  ) values (
    v_email,v_order.user_name,v_order.whatsapp,v_order.user_id,v_order.tenant_id,v_order.plan_id,
    'ativo','mercadopago',v_now,v_now+make_interval(days=>v_order.period_days),
    concat('Pago via Mercado Pago · Pedido ',v_order.id,' · Pagamento ',p_mp_payment_id),v_now
  )
  on conflict (lower(user_email)) where user_email is not null
  do update set
    user_name=excluded.user_name, phone=excluded.phone,
    user_id=coalesce(excluded.user_id,public.subscriptions.user_id),
    tenant_id=coalesce(excluded.tenant_id,public.subscriptions.tenant_id),
    plan_id=excluded.plan_id,status='ativo',gateway='mercadopago',starts_at=v_now,
    expires_at=greatest(coalesce(public.subscriptions.expires_at,v_now),v_now)+make_interval(days=>v_order.period_days),
    notes=concat_ws(' · ',nullif(public.subscriptions.notes,''),concat('Pedido ',v_order.id),concat('Pagamento ',p_mp_payment_id)),
    updated_at=v_now
  returning id,starts_at,expires_at into v_subscription_id,v_activated_at,v_expires_at;

  insert into public.mp_order_activations(order_id,mp_payment_id,user_email,activated_at,expires_at,subscription_id)
  values(p_order_id,p_mp_payment_id,v_email,v_activated_at,v_expires_at,v_subscription_id);

  select coalesce(app_plans_config,'{}'::jsonb) into v_plans
  from public.app_settings where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid for update;
  if not found then raise exception 'master_app_settings_not_found' using errcode = 'P0002'; end if;
  v_registry := case when jsonb_typeof(v_plans->'users_registry')='array'
    then v_plans->'users_registry' else '[]'::jsonb end;
  select exists(select 1 from jsonb_array_elements(v_registry) e
    where lower(coalesce(e->>'email',''))=v_email
      or (v_order.tenant_id is not null and e->>'tenantId'=v_order.tenant_id::text)) into v_found;

  select jsonb_build_object(
    'id',coalesce(e->>'id',coalesce(v_order.user_id::text,concat('mp_',v_order.id::text))),
    'tenantId',coalesce(e->'tenantId',to_jsonb(v_order.tenant_id)),
    'name',v_order.user_name,'email',v_email,
    'phone',coalesce(to_jsonb(v_order.whatsapp),e->'phone'),
    'createdAt',coalesce(e->'createdAt',to_jsonb(v_activated_at)),
    'status','ativo','planId',v_order.plan_id,'planName',v_plan_name,
    'daysRemaining',v_order.period_days,'expiresAt',v_expires_at,
    'requestedPlanId',null,'requestedAt',null,'requestedGateway','mercadopago',
    'receiptSent',true,
    'notes',concat('Pago via Mercado Pago · Pedido ',v_order.id,' · Pagamento ',p_mp_payment_id)
  ) into v_next_record
  from jsonb_array_elements(v_registry) e
  where lower(coalesce(e->>'email',''))=v_email
     or (v_order.tenant_id is not null and e->>'tenantId'=v_order.tenant_id::text) limit 1;

  if v_next_record is null then
    v_next_record := jsonb_build_object(
      'id',coalesce(v_order.user_id::text,concat('mp_',v_order.id::text)),
      'tenantId',v_order.tenant_id,'name',v_order.user_name,'email',v_email,
      'phone',v_order.whatsapp,'createdAt',v_activated_at,'status','ativo',
      'planId',v_order.plan_id,'planName',v_plan_name,'daysRemaining',v_order.period_days,
      'expiresAt',v_expires_at,'requestedPlanId',null,'requestedAt',null,
      'requestedGateway','mercadopago','receiptSent',true,
      'notes',concat('Pago via Mercado Pago · Pedido ',v_order.id,' · Pagamento ',p_mp_payment_id)
    );
  end if;
  select coalesce(jsonb_agg(case
    when lower(coalesce(e->>'email',''))=v_email
      or (v_order.tenant_id is not null and e->>'tenantId'=v_order.tenant_id::text)
    then v_next_record else e end order by ord),'[]'::jsonb)
  into v_registry from jsonb_array_elements(v_registry) with ordinality t(e,ord);
  if not v_found then v_registry := jsonb_build_array(v_next_record)||v_registry; end if;

  update public.app_settings
  set app_plans_config=jsonb_set(jsonb_set(v_plans,'{users_registry}',v_registry,true),
      '{users_registry_updated_at}',to_jsonb(v_now),true),updated_at=v_now
  where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid;
  update public.mp_orders set status='approved',mp_payment_id=p_mp_payment_id,mp_status='approved',
    mp_status_detail=p_mp_status_detail,payment_method=p_payment_method,
    activated_at=v_activated_at,expires_at=v_expires_at,updated_at=v_now where id=p_order_id;
  return jsonb_build_object('activated_at',v_activated_at,'expires_at',v_expires_at,
    'subscription_id',v_subscription_id,'already_applied',false);
end;
$$;
revoke all on function public.mp_activate_order_atomic(uuid,text,numeric,text,text,text,text) from public,anon,authenticated;
grant execute on function public.mp_activate_order_atomic(uuid,text,numeric,text,text,text,text) to service_role;

create or replace function public.mp_revoke_order_atomic(
  p_order_id uuid,p_mp_payment_id text,p_mp_status text,p_mp_status_detail text
) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  v_order public.mp_orders%rowtype;
  v_activation public.mp_order_activations%rowtype;
  v_now timestamptz := clock_timestamp();
  v_sub_notes text;
  v_registry jsonb;
  v_plans jsonb;
  v_revoked boolean := false;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_order_id is null or coalesce(trim(p_mp_payment_id),'')=''
     or lower(coalesce(p_mp_status,'')) not in ('refunded','charged_back') then
    raise exception 'invalid_refund_confirmation' using errcode = '22023';
  end if;
  select * into v_order from public.mp_orders where id=p_order_id for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  select * into v_activation from public.mp_order_activations where order_id=p_order_id for update;
  if not found or v_activation.mp_payment_id<>p_mp_payment_id then
    raise exception 'refund_payment_does_not_match_activation' using errcode = '22023';
  end if;
  select notes into v_sub_notes from public.subscriptions where id=v_activation.subscription_id for update;
  if found and v_sub_notes like '%'||'Pedido '||p_order_id::text||' · Pagamento '||p_mp_payment_id then
    update public.subscriptions set status='cancelado',expires_at=v_now,updated_at=v_now,
      notes=concat(coalesce(notes,''),' · Estorno/chargeback ',p_order_id::text)
    where id=v_activation.subscription_id;
    v_revoked := true;
  end if;
  select app_plans_config into v_plans from public.app_settings
  where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid for update;
  if not found then raise exception 'master_app_settings_not_found' using errcode = 'P0002'; end if;
  v_registry := case when jsonb_typeof(v_plans->'users_registry')='array'
    then v_plans->'users_registry' else '[]'::jsonb end;
  select coalesce(jsonb_agg(case
    when lower(coalesce(e->>'email',''))=lower(v_order.user_email)
      and coalesce(e->>'notes','') like '%'||'Pedido '||p_order_id::text||' · Pagamento '||p_mp_payment_id
    then e||jsonb_build_object('status','cancelado','daysRemaining',0,'expiresAt',v_now,
      'notes',concat(coalesce(e->>'notes',''),' · Estorno/chargeback ',p_order_id::text))
    else e end order by ord),'[]'::jsonb)
  into v_registry from jsonb_array_elements(v_registry) with ordinality t(e,ord);
  update public.app_settings set app_plans_config=jsonb_set(v_plans,'{users_registry}',v_registry,true),
    updated_at=v_now where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid;
  update public.mp_orders set status='refunded',mp_status=lower(p_mp_status),
    mp_status_detail=p_mp_status_detail,updated_at=v_now where id=p_order_id;
  return jsonb_build_object('revoked',v_revoked,'order_id',p_order_id,'updated_at',v_now);
end;
$$;
revoke all on function public.mp_revoke_order_atomic(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.mp_revoke_order_atomic(uuid,text,text,text) to service_role;
