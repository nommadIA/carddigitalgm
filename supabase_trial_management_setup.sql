-- ============================================================================
-- CARD DIGITAL GM — GERENCIAMENTO ADMINISTRATIVO DE PERÍODO DE TESTE + AUDITORIA
-- Execute este script no SQL Editor do seu Supabase (Database -> SQL Editor).
-- Reutiliza integralmente public.subscriptions (starts_at, expires_at, status)
-- sem criar campos duplicados nem alterar pagamentos/Mercado Pago.
-- Script 100% idempotente.
-- ============================================================================

begin;

-- 1. Função auxiliar de autorização de Administrador Master (verificada no servidor)
create or replace function public.is_carddigital_master_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select
    coalesce(auth.role(), '') = 'service_role'
    or lower(coalesce(auth.jwt() ->> 'email', '')) in (
      'gmedificacao@gmail.com',
      'carddigitalgm@gmail.com',
      'gmcomunicacao@gmail.com'
    );
$$;

revoke all on function public.is_carddigital_master_admin() from public;
grant execute on function public.is_carddigital_master_admin() to authenticated, service_role;

-- 2. Tabela imutável de histórico de auditoria do período de teste
create table if not exists public.trial_audit_logs (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid,
  target_tenant_id uuid,
  target_email text not null,
  target_name text,
  action text not null check (action in ('increase', 'decrease', 'set_days', 'zero')),
  delta_days integer not null default 0,
  previous_days integer not null default 0,
  new_days integer not null default 0,
  previous_status text,
  new_status text not null,
  previous_starts_at timestamptz,
  new_starts_at timestamptz,
  previous_expires_at timestamptz,
  new_expires_at timestamptz,
  reason text not null,
  admin_user_id uuid,
  admin_email text not null,
  server_time timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp()
);

create index if not exists trial_audit_logs_target_email_idx
  on public.trial_audit_logs (lower(target_email), created_at desc);

create index if not exists trial_audit_logs_created_at_idx
  on public.trial_audit_logs (created_at desc);

alter table public.trial_audit_logs enable row level security;
revoke all on public.trial_audit_logs from public, anon, authenticated;
grant select on public.trial_audit_logs to authenticated;
grant select, insert on public.trial_audit_logs to service_role;

drop policy if exists trial_audit_logs_admin_read on public.trial_audit_logs;
create policy trial_audit_logs_admin_read
  on public.trial_audit_logs
  for select
  to authenticated
  using (public.is_carddigital_master_admin());

-- 3. RPC: Consultar status confiável (horário do servidor) do período de teste de um usuário
create or replace function public.admin_get_user_trial_status(
  p_target_email text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_email text := lower(trim(coalesce(p_target_email, '')));
  v_sub public.subscriptions%rowtype;
  v_has_sub boolean := false;
  v_has_active_mp boolean := false;
  v_is_paid_active boolean := false;
  v_is_master boolean := false;
  v_days_remaining integer := 0;
  v_effective_status text := 'teste';
  v_logs jsonb := '[]'::jsonb;
begin
  if not public.is_carddigital_master_admin() then
    raise exception 'admin_authorization_required' using errcode = '42501';
  end if;

  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'invalid_target_email' using errcode = '22023';
  end if;

  v_is_master := v_email in ('gmedificacao@gmail.com', 'carddigitalgm@gmail.com', 'gmcomunicacao@gmail.com');

  select *
    into v_sub
    from public.subscriptions
   where lower(coalesce(user_email, '')) = v_email
   order by updated_at desc nulls last, created_at desc nulls last
   limit 1;
  v_has_sub := found;

  if to_regclass('public.mp_order_activations') is not null and to_regclass('public.mp_orders') is not null then
    execute $q$
      select exists(
        select 1
          from public.mp_order_activations a
          join public.mp_orders o on o.id = a.order_id
         where lower(coalesce(a.user_email, '')) = $1
           and a.expires_at > $2
           and coalesce(o.status, '') not in ('refunded', 'cancelled', 'rejected')
           and coalesce(o.mp_status, '') not in ('refunded', 'charged_back', 'cancelled')
      )
    $q$
      into v_has_active_mp
      using v_email, v_now;
  end if;

  if v_has_sub then
    if lower(coalesce(v_sub.status, '')) = 'adm' or lower(coalesce(v_sub.plan_id, '')) = 'adm' then
      v_is_master := true;
    end if;

    v_effective_status := lower(coalesce(v_sub.status, 'teste'));

    if v_effective_status = 'ativo' and (v_sub.expires_at is null or v_sub.expires_at > v_now) then
      v_is_paid_active := true;
    end if;

    if v_is_master then
      v_days_remaining := 0;
    elsif v_effective_status = 'expirado' then
      v_days_remaining := 0;
    elsif v_sub.expires_at is not null then
      if v_sub.expires_at <= v_now then
        v_days_remaining := 0;
        if v_effective_status <> 'solicitou_liberacao' then
          v_effective_status := 'expirado';
        end if;
      else
        v_days_remaining := greatest(0, ceil(extract(epoch from (v_sub.expires_at - v_now)) / 86400.0)::integer);
      end if;
    end if;
  end if;

  if v_has_active_mp then
    v_is_paid_active := true;
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_logs
    from (
      select
        id, target_user_id, target_tenant_id, target_email, target_name,
        action, delta_days, previous_days, new_days,
        previous_status, new_status,
        previous_starts_at, new_starts_at,
        previous_expires_at, new_expires_at,
        reason, admin_user_id, admin_email, server_time, created_at
      from public.trial_audit_logs
      where lower(target_email) = v_email
      order by created_at desc
      limit 30
    ) t;

  return jsonb_build_object(
    'ok', true,
    'server_time', v_now,
    'target_email', v_email,
    'found', v_has_sub,
    'is_master', v_is_master,
    'has_active_paid_subscription', v_is_paid_active,
    'subscription_id', case when v_has_sub then v_sub.id else null end,
    'user_id', case when v_has_sub then v_sub.user_id else null end,
    'tenant_id', case when v_has_sub then v_sub.tenant_id else null end,
    'user_name', case when v_has_sub then v_sub.user_name else null end,
    'plan_id', case when v_has_sub then v_sub.plan_id else 'intermediario' end,
    'status', v_effective_status,
    'starts_at', case when v_has_sub then coalesce(v_sub.starts_at, v_sub.created_at) else null end,
    'expires_at', case when v_has_sub then v_sub.expires_at else null end,
    'days_remaining', v_days_remaining,
    'audit_logs', v_logs
  );
end;
$$;

revoke all on function public.admin_get_user_trial_status(text) from public, anon;
grant execute on function public.admin_get_user_trial_status(text) to authenticated, service_role;

-- 4. RPC: Listar histórico de auditoria de período de teste (global ou por usuário)
create or replace function public.admin_get_trial_audit_logs(
  p_target_email text default null,
  p_limit integer default 50
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_email text := lower(trim(coalesce(p_target_email, '')));
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_logs jsonb := '[]'::jsonb;
begin
  if not public.is_carddigital_master_admin() then
    raise exception 'admin_authorization_required' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]'::jsonb)
    into v_logs
    from (
      select
        id, target_user_id, target_tenant_id, target_email, target_name,
        action, delta_days, previous_days, new_days,
        previous_status, new_status,
        previous_starts_at, new_starts_at,
        previous_expires_at, new_expires_at,
        reason, admin_user_id, admin_email, server_time, created_at
      from public.trial_audit_logs
      where v_email = '' or lower(target_email) = v_email
      order by created_at desc
      limit v_limit
    ) t;

  return jsonb_build_object(
    'ok', true,
    'server_time', v_now,
    'logs', v_logs
  );
end;
$$;

revoke all on function public.admin_get_trial_audit_logs(text, integer) from public, anon;
grant execute on function public.admin_get_trial_audit_logs(text, integer) to authenticated, service_role;

-- 5. RPC PRINCIPAL ATÔMICA: GERENCIAMENTO DE PERÍODO DE TESTE
create or replace function public.admin_manage_user_trial(
  p_target_email text,
  p_action text,
  p_days integer default null,
  p_reason text default null,
  p_target_name text default null,
  p_target_user_id uuid default null,
  p_target_tenant_id uuid default null,
  p_admin_email text default null,
  p_admin_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_email text := lower(trim(coalesce(p_target_email, '')));
  v_action text := lower(trim(coalesce(p_action, '')));
  v_reason text := trim(coalesce(p_reason, ''));
  v_admin_email text;
  v_admin_uid uuid;
  v_sub public.subscriptions%rowtype;
  v_has_sub boolean := false;
  v_has_active_mp boolean := false;
  v_prev_days integer := 0;
  v_new_days integer := 0;
  v_delta_days integer := 0;
  v_prev_status text := 'teste';
  v_new_status text := 'teste';
  v_prev_starts_at timestamptz := null;
  v_new_starts_at timestamptz := null;
  v_prev_expires_at timestamptz := null;
  v_new_expires_at timestamptz := null;
  v_plan_id text := 'intermediario';
  v_plan_base_name text := 'Criador';
  v_plan_display_name text := 'Criador (Teste)';
  v_effective_name text;
  v_effective_uid uuid;
  v_effective_tid uuid;
  v_sub_id uuid;
  v_audit_row public.trial_audit_logs%rowtype;
  v_plans jsonb;
  v_reg jsonb;
  v_found_in_reg boolean := false;
  v_reg_record jsonb;
  v_base_time timestamptz;
begin
  -- Autorização obrigatória no servidor
  if not public.is_carddigital_master_admin() then
    raise exception 'admin_authorization_required' using errcode = '42501';
  end if;

  -- Resolve identidade confiável do administrador
  if coalesce(auth.role(), '') = 'service_role' then
    v_admin_email := lower(trim(coalesce(p_admin_email, '')));
    v_admin_uid := p_admin_user_id;
  else
    v_admin_email := lower(trim(coalesce(auth.jwt() ->> 'email', '')));
    v_admin_uid := auth.uid();
  end if;

  if v_admin_email = '' then
    raise exception 'admin_identity_required' using errcode = '42501';
  end if;

  -- Validação de entradas
  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'invalid_target_email' using errcode = '22023';
  end if;

  if v_email in ('gmedificacao@gmail.com', 'carddigitalgm@gmail.com', 'gmcomunicacao@gmail.com') then
    raise exception 'master_account_protected' using errcode = '42501';
  end if;

  if v_action not in ('increase', 'decrease', 'set_days', 'zero') then
    raise exception 'invalid_trial_action' using errcode = '22023';
  end if;

  if v_action in ('increase', 'decrease') then
    if p_days is null or p_days < 1 or p_days > 3650 then
      raise exception 'invalid_days_value' using errcode = '22023';
    end if;
  elsif v_action = 'set_days' then
    if p_days is null or p_days < 0 or p_days > 3650 then
      raise exception 'invalid_days_value' using errcode = '22023';
    end if;
  end if;

  if length(v_reason) < 3 or length(v_reason) > 400 then
    raise exception 'reason_required_min_3_chars' using errcode = '22023';
  end if;

  -- Bloqueia linha de assinatura do usuário alvo para atualização atômica
  select *
    into v_sub
    from public.subscriptions
   where lower(coalesce(user_email, '')) = v_email
   order by updated_at desc nulls last, created_at desc nulls last
   limit 1
   for update;
  v_has_sub := found;

  -- Proteção absoluta contra alteração de conta Master
  if v_has_sub and (lower(coalesce(v_sub.status, '')) = 'adm' or lower(coalesce(v_sub.plan_id, '')) = 'adm') then
    raise exception 'master_account_protected' using errcode = '42501';
  end if;

  -- Proteção absoluta: NUNCA alterar/bloquear assinatura paga e ativa
  if v_has_sub and lower(coalesce(v_sub.status, '')) = 'ativo' and (v_sub.expires_at is null or v_sub.expires_at > v_now) then
    raise exception 'paid_subscription_protected' using errcode = 'P0001';
  end if;

  if to_regclass('public.mp_order_activations') is not null and to_regclass('public.mp_orders') is not null then
    execute $q$
      select exists(
        select 1
          from public.mp_order_activations a
          join public.mp_orders o on o.id = a.order_id
         where lower(coalesce(a.user_email, '')) = $1
           and a.expires_at > $2
           and coalesce(o.status, '') not in ('refunded', 'cancelled', 'rejected')
           and coalesce(o.mp_status, '') not in ('refunded', 'charged_back', 'cancelled')
      )
    $q$
      into v_has_active_mp
      using v_email, v_now;

    if v_has_active_mp then
      raise exception 'paid_subscription_protected' using errcode = 'P0001';
    end if;
  end if;

  -- Snapshot anterior baseado no horário confiável do servidor
  if v_has_sub then
    v_prev_status := lower(coalesce(v_sub.status, 'teste'));
    v_prev_starts_at := coalesce(v_sub.starts_at, v_sub.created_at, v_now);
    v_prev_expires_at := v_sub.expires_at;
    v_plan_id := coalesce(nullif(lower(trim(v_sub.plan_id)), ''), 'intermediario');
    if v_plan_id not in ('basico', 'intermediario', 'avancado') then
      v_plan_id := 'intermediario';
    end if;

    if v_prev_status = 'expirado' or v_prev_expires_at is null or v_prev_expires_at <= v_now then
      v_prev_days := 0;
    else
      v_prev_days := greatest(0, ceil(extract(epoch from (v_prev_expires_at - v_now)) / 86400.0)::integer);
    end if;
  else
    v_prev_status := 'teste';
    v_prev_starts_at := v_now;
    v_prev_expires_at := null;
    v_prev_days := 0;
    v_plan_id := 'intermediario';
  end if;

  -- Cálculo do novo período de teste com horário confiável do servidor
  v_new_starts_at := coalesce(v_prev_starts_at, v_now);

  if v_action = 'increase' then
    v_base_time := case
      when v_prev_expires_at is not null and v_prev_expires_at > v_now then v_prev_expires_at
      else v_now
    end;
    if v_prev_expires_at is null or v_prev_expires_at <= v_now then
      v_new_starts_at := coalesce(v_prev_starts_at, v_now);
    end if;
    v_new_expires_at := v_base_time + make_interval(days => p_days);
    v_new_days := greatest(1, ceil(extract(epoch from (v_new_expires_at - v_now)) / 86400.0)::integer);
    v_new_status := 'teste';
    v_delta_days := p_days;

  elsif v_action = 'decrease' then
    if v_prev_expires_at is null or v_prev_expires_at <= v_now then
      v_new_expires_at := v_now;
      v_new_days := 0;
      v_new_status := 'expirado';
    else
      v_new_expires_at := v_prev_expires_at - make_interval(days => p_days);
      if v_new_expires_at <= v_now then
        v_new_expires_at := v_now;
        v_new_days := 0;
        v_new_status := 'expirado';
      else
        v_new_days := greatest(0, ceil(extract(epoch from (v_new_expires_at - v_now)) / 86400.0)::integer);
        v_new_status := case when v_new_days > 0 then 'teste' else 'expirado' end;
      end if;
    end if;
    v_delta_days := v_new_days - v_prev_days;

  elsif v_action = 'set_days' then
    if p_days = 0 then
      v_new_expires_at := v_now;
      v_new_days := 0;
      v_new_status := 'expirado';
    else
      v_new_expires_at := v_now + make_interval(days => p_days);
      v_new_days := p_days;
      v_new_status := 'teste';
    end if;
    v_delta_days := v_new_days - v_prev_days;

  elsif v_action = 'zero' then
    v_new_expires_at := v_now;
    v_new_days := 0;
    v_new_status := 'expirado';
    v_delta_days := 0 - v_prev_days;
  end if;

  v_effective_name := coalesce(
    nullif(trim(coalesce(v_sub.user_name, '')), ''),
    nullif(trim(coalesce(p_target_name, '')), ''),
    split_part(v_email, '@', 1)
  );
  v_effective_uid := coalesce(v_sub.user_id, p_target_user_id);
  v_effective_tid := coalesce(v_sub.tenant_id, p_target_tenant_id);

  v_plan_base_name := case
    when v_plan_id = 'basico' then 'Essencial'
    when v_plan_id = 'avancado' then 'Profissional'
    else 'Criador'
  end;

  v_plan_display_name := case
    when v_new_status = 'expirado' then v_plan_base_name || ' (Expirado)'
    else v_plan_base_name || ' (Teste ' || v_new_days::text || 'd)'
  end;

  -- Persiste somente no usuário selecionado sem alterar gateway ou dados de pagamento
  if v_has_sub then
    update public.subscriptions
       set status = v_new_status,
           starts_at = v_new_starts_at,
           expires_at = v_new_expires_at,
           user_name = coalesce(nullif(trim(user_name), ''), v_effective_name),
           user_id = coalesce(user_id, v_effective_uid),
           tenant_id = coalesce(tenant_id, v_effective_tid),
           notes = left(concat('[Teste ADM ', to_char(v_now at time zone 'UTC', 'DD/MM/YYYY HH24:MI'), ' UTC] ', v_reason), 480),
           updated_at = v_now
     where id = v_sub.id
    returning id into v_sub_id;
  else
    insert into public.subscriptions (
      tenant_id, user_id, user_email, user_name,
      plan_id, status, gateway, starts_at, expires_at, notes, updated_at
    ) values (
      v_effective_tid, v_effective_uid, v_email, v_effective_name,
      v_plan_id, v_new_status, 'pix', v_new_starts_at, v_new_expires_at,
      left(concat('[Teste ADM ', to_char(v_now at time zone 'UTC', 'DD/MM/YYYY HH24:MI'), ' UTC] ', v_reason), 480),
      v_now
    )
    returning id into v_sub_id;
  end if;

  -- Registra auditoria imutável
  insert into public.trial_audit_logs (
    target_user_id, target_tenant_id, target_email, target_name,
    action, delta_days, previous_days, new_days,
    previous_status, new_status,
    previous_starts_at, new_starts_at,
    previous_expires_at, new_expires_at,
    reason, admin_user_id, admin_email, server_time
  ) values (
    v_effective_uid, v_effective_tid, v_email, v_effective_name,
    v_action, v_delta_days, v_prev_days, v_new_days,
    v_prev_status, v_new_status,
    v_prev_starts_at, v_new_starts_at,
    v_prev_expires_at, v_new_expires_at,
    v_reason, v_admin_uid, v_admin_email, v_now
  )
  returning * into v_audit_row;

  -- Sincroniza espelho administrativo em app_settings.app_plans_config.users_registry (somente o usuário alvo)
  select coalesce(app_plans_config, '{}'::jsonb)
    into v_plans
    from public.app_settings
   where id = 'dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid
   for update;

  if found then
    v_reg := case
      when jsonb_typeof(v_plans -> 'users_registry') = 'array' then v_plans -> 'users_registry'
      else '[]'::jsonb
    end;

    select exists(
      select 1
        from jsonb_array_elements(v_reg) e
       where lower(coalesce(e ->> 'email', '')) = v_email
    ) into v_found_in_reg;

    if v_found_in_reg then
      select coalesce(
        jsonb_agg(
          case
            when lower(coalesce(e ->> 'email', '')) = v_email then
              e || jsonb_build_object(
                'status', v_new_status,
                'planId', v_plan_id,
                'planName', v_plan_display_name,
                'daysRemaining', v_new_days,
                'trialStartsAt', v_new_starts_at,
                'expiresAt', v_new_expires_at,
                'notes', left(concat('[Teste ADM] ', v_reason), 300)
              )
            else e
          end
          order by ord
        ),
        '[]'::jsonb
      )
      into v_reg
      from jsonb_array_elements(v_reg) with ordinality t(e, ord);
    else
      v_reg_record := jsonb_build_object(
        'id', coalesce(v_effective_uid::text, v_sub_id::text),
        'tenantId', v_effective_tid,
        'name', v_effective_name,
        'email', v_email,
        'createdAt', v_new_starts_at,
        'trialStartsAt', v_new_starts_at,
        'status', v_new_status,
        'planId', v_plan_id,
        'planName', v_plan_display_name,
        'daysRemaining', v_new_days,
        'expiresAt', v_new_expires_at,
        'notes', left(concat('[Teste ADM] ', v_reason), 300)
      );
      v_reg := jsonb_build_array(v_reg_record) || v_reg;
    end if;

    update public.app_settings
       set app_plans_config = jsonb_set(
             jsonb_set(v_plans, '{users_registry}', v_reg, true),
             '{users_registry_updated_at}', to_jsonb(v_now), true
           ),
           updated_at = v_now
     where id = 'dd5ab0ff-3e7c-4031-9b14-c6a6eb66922f'::uuid;
  end if;

  return jsonb_build_object(
    'ok', true,
    'server_time', v_now,
    'subscription_id', v_sub_id,
    'target_email', v_email,
    'target_name', v_effective_name,
    'plan_id', v_plan_id,
    'plan_name', v_plan_display_name,
    'previous_status', v_prev_status,
    'status', v_new_status,
    'previous_days', v_prev_days,
    'days_remaining', v_new_days,
    'starts_at', v_new_starts_at,
    'expires_at', v_new_expires_at,
    'audit_log', to_jsonb(v_audit_row)
  );
end;
$$;

revoke all on function public.admin_manage_user_trial(text, text, integer, text, text, uuid, uuid, text, uuid) from public, anon;
grant execute on function public.admin_manage_user_trial(text, text, integer, text, text, uuid, uuid, text, uuid) to authenticated, service_role;

commit;
