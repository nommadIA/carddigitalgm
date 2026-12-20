-- CardDigital GM: atomic Mercado Pago activation/refund.
-- Same DDL has already been applied to the linked Supabase project.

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
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public as $$
declare
  o public.mp_orders%rowtype; a public.mp_order_activations%rowtype;
  n timestamptz := clock_timestamp(); sid uuid; started timestamptz; expiry timestamptz;
  plans jsonb; reg jsonb; rec jsonb; found_user boolean; email_clean text; pname text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'forbidden' using errcode='42501'; end if;
  if p_order_id is null or coalesce(trim(p_mp_payment_id),'')='' or lower(coalesce(p_mp_status,''))<>'approved'
    or upper(coalesce(p_currency,''))<>'BRL' or p_paid_amount is null then
    raise exception 'invalid_payment_confirmation' using errcode='22023';
  end if;
  select * into o from public.mp_orders where id=p_order_id for update;
  if not found then raise exception 'order_not_found' using errcode='P0002'; end if;
  if round(p_paid_amount,2)<>round(o.amount,2) then raise exception 'payment_amount_mismatch' using errcode='22023'; end if;
  if o.status='refunded' or o.mp_status in ('refunded','charged_back') then
    raise exception 'refunded_order_cannot_be_activated' using errcode='22023';
  end if;
  select * into a from public.mp_order_activations where order_id=p_order_id;
  if found then
    if a.mp_payment_id<>p_mp_payment_id then raise exception 'order_already_activated_by_another_payment' using errcode='23505'; end if;
    return jsonb_build_object('activated_at',a.activated_at,'expires_at',a.expires_at,'subscription_id',a.subscription_id,'already_applied',true);
  end if;
  email_clean:=lower(trim(o.user_email)); pname:=coalesce(nullif(o.plan_name,''),o.plan_id);
  insert into public.subscriptions(user_email,user_name,phone,user_id,tenant_id,plan_id,status,gateway,starts_at,expires_at,notes,updated_at)
  values(email_clean,o.user_name,o.whatsapp,o.user_id,o.tenant_id,o.plan_id,'ativo','mercadopago',n,n+make_interval(days=>o.period_days),
    concat('Pago via Mercado Pago · Pedido ',o.id,' · Pagamento ',p_mp_payment_id),n)
  on conflict (lower(user_email)) where user_email is not null do update set
    user_name=excluded.user_name,phone=excluded.phone,user_id=coalesce(excluded.user_id,public.subscriptions.user_id),
    tenant_id=coalesce(excluded.tenant_id,public.subscriptions.tenant_id),plan_id=excluded.plan_id,status='ativo',
    gateway='mercadopago',starts_at=n,
    expires_at=greatest(coalesce(public.subscriptions.expires_at,n),n)+make_interval(days=>o.period_days),
    notes=concat_ws(' · ',nullif(public.subscriptions.notes,''),concat('Pedido ',o.id),concat('Pagamento ',p_mp_payment_id)),updated_at=n
  returning id,starts_at,expires_at into sid,started,expiry;
  insert into public.mp_order_activations(order_id,mp_payment_id,user_email,activated_at,expires_at,subscription_id)
    values(p_order_id,p_mp_payment_id,email_clean,started,expiry,sid);
  select coalesce(app_plans_config,'{}'::jsonb) into plans from public.app_settings
    where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid for update;
  if not found then raise exception 'master_app_settings_not_found' using errcode='P0002'; end if;
  reg:=case when jsonb_typeof(plans->'users_registry')='array' then plans->'users_registry' else '[]'::jsonb end;
  select exists(select 1 from jsonb_array_elements(reg) e where lower(coalesce(e->>'email',''))=email_clean
    or (o.tenant_id is not null and e->>'tenantId'=o.tenant_id::text)) into found_user;
  select jsonb_build_object(
    'id',coalesce(e->>'id',coalesce(o.user_id::text,concat('mp_',o.id::text))),
    'tenantId',coalesce(e->'tenantId',to_jsonb(o.tenant_id)),'name',o.user_name,'email',email_clean,
    'phone',coalesce(to_jsonb(o.whatsapp),e->'phone'),'createdAt',coalesce(e->'createdAt',to_jsonb(started)),
    'status','ativo','planId',o.plan_id,'planName',pname,'daysRemaining',o.period_days,'expiresAt',expiry,
    'requestedPlanId',null,'requestedAt',null,'requestedGateway','mercadopago','receiptSent',true,
    'notes',concat('Pago via Mercado Pago · Pedido ',o.id,' · Pagamento ',p_mp_payment_id))
  into rec from jsonb_array_elements(reg) e where lower(coalesce(e->>'email',''))=email_clean
    or (o.tenant_id is not null and e->>'tenantId'=o.tenant_id::text) limit 1;
  if rec is null then rec:=jsonb_build_object('id',coalesce(o.user_id::text,concat('mp_',o.id::text)),
    'tenantId',o.tenant_id,'name',o.user_name,'email',email_clean,'phone',o.whatsapp,'createdAt',started,
    'status','ativo','planId',o.plan_id,'planName',pname,'daysRemaining',o.period_days,'expiresAt',expiry,
    'requestedPlanId',null,'requestedAt',null,'requestedGateway','mercadopago','receiptSent',true,
    'notes',concat('Pago via Mercado Pago · Pedido ',o.id,' · Pagamento ',p_mp_payment_id)); end if;
  select coalesce(jsonb_agg(case when lower(coalesce(e->>'email',''))=email_clean
    or (o.tenant_id is not null and e->>'tenantId'=o.tenant_id::text) then rec else e end order by ord),'[]'::jsonb)
    into reg from jsonb_array_elements(reg) with ordinality t(e,ord);
  if not found_user then reg:=jsonb_build_array(rec)||reg; end if;
  update public.app_settings set app_plans_config=jsonb_set(jsonb_set(plans,'{users_registry}',reg,true),
    '{users_registry_updated_at}',to_jsonb(n),true),updated_at=n
    where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid;
  update public.mp_orders set status='approved',mp_payment_id=p_mp_payment_id,mp_status='approved',
    mp_status_detail=p_mp_status_detail,payment_method=p_payment_method,activated_at=started,expires_at=expiry,updated_at=n
    where id=p_order_id;
  return jsonb_build_object('activated_at',started,'expires_at',expiry,'subscription_id',sid,'already_applied',false);
end; $$;
revoke all on function public.mp_activate_order_atomic(uuid,text,numeric,text,text,text,text) from public,anon,authenticated;
grant execute on function public.mp_activate_order_atomic(uuid,text,numeric,text,text,text,text) to service_role;

create or replace function public.mp_revoke_order_atomic(
  p_order_id uuid,p_mp_payment_id text,p_mp_status text,p_mp_status_detail text
) returns jsonb language plpgsql security definer
set search_path = pg_catalog, public as $$
declare
  o public.mp_orders%rowtype; a public.mp_order_activations%rowtype;
  n timestamptz:=clock_timestamp(); sub_notes text; plans jsonb; reg jsonb; revoked boolean:=false;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'forbidden' using errcode='42501'; end if;
  if p_order_id is null or coalesce(trim(p_mp_payment_id),'')='' or lower(coalesce(p_mp_status,'')) not in ('refunded','charged_back') then
    raise exception 'invalid_refund_confirmation' using errcode='22023';
  end if;
  select * into o from public.mp_orders where id=p_order_id for update;
  if not found then raise exception 'order_not_found' using errcode='P0002'; end if;
  select * into a from public.mp_order_activations where order_id=p_order_id for update;
  if not found or a.mp_payment_id<>p_mp_payment_id then raise exception 'refund_payment_does_not_match_activation' using errcode='22023'; end if;
  select notes into sub_notes from public.subscriptions where id=a.subscription_id for update;
  if found and sub_notes like '%'||'Pedido '||p_order_id::text||' · Pagamento '||p_mp_payment_id then
    update public.subscriptions set status='cancelado',expires_at=n,updated_at=n,
      notes=concat(coalesce(notes,''),' · Estorno/chargeback ',p_order_id::text) where id=a.subscription_id;
    revoked:=true;
  end if;
  select app_plans_config into plans from public.app_settings
    where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid for update;
  if not found then raise exception 'master_app_settings_not_found' using errcode='P0002'; end if;
  reg:=case when jsonb_typeof(plans->'users_registry')='array' then plans->'users_registry' else '[]'::jsonb end;
  select coalesce(jsonb_agg(case when lower(coalesce(e->>'email',''))=lower(o.user_email)
    and coalesce(e->>'notes','') like '%'||'Pedido '||p_order_id::text||' · Pagamento '||p_mp_payment_id
    then e||jsonb_build_object('status','cancelado','daysRemaining',0,'expiresAt',n,
      'notes',concat(coalesce(e->>'notes',''),' · Estorno/chargeback ',p_order_id::text)) else e end order by ord),'[]'::jsonb)
    into reg from jsonb_array_elements(reg) with ordinality t(e,ord);
  update public.app_settings set app_plans_config=jsonb_set(plans,'{users_registry}',reg,true),updated_at=n
    where id='dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid;
  update public.mp_orders set status='refunded',mp_status=lower(p_mp_status),mp_status_detail=p_mp_status_detail,updated_at=n
    where id=p_order_id;
  return jsonb_build_object('revoked',revoked,'order_id',p_order_id,'updated_at',n);
end; $$;
revoke all on function public.mp_revoke_order_atomic(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.mp_revoke_order_atomic(uuid,text,text,text) to service_role;
