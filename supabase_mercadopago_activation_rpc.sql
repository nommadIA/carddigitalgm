-- ============================================================================
-- CARDDIGITAL GM · ATIVAÇÃO TRANSACIONAL E IDEMPOTENTE DO MERCADO PAGO
-- Execute no Supabase SQL Editor ANTES de publicar o deploy corrigido.
-- A função usa a service_role exclusivamente no servidor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mp_processed_payments (
  payment_id text PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.mp_orders(id) ON DELETE CASCADE,
  processed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mp_processed_payments_order_idx
  ON public.mp_processed_payments(order_id);

-- A RPC usa ON CONFLICT por e-mail; este índice parcial precisa existir.
-- Se já houver e-mails duplicados, o índice falhará e será necessário saneá-los antes.
DO $
BEGIN
  IF EXISTS (
    SELECT lower(user_email)
    FROM public.subscriptions
    WHERE user_email IS NOT NULL
    GROUP BY lower(user_email)
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Existem e-mails duplicados em public.subscriptions. Corrija os duplicados antes de instalar a RPC do Mercado Pago.';
  END IF;
END;
$;

CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_user_email_lower_idx
  ON public.subscriptions (lower(user_email))
  WHERE user_email IS NOT NULL;

ALTER TABLE public.mp_processed_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mp_processed_payments FROM anon, authenticated;
GRANT ALL ON TABLE public.mp_processed_payments TO service_role;

CREATE OR REPLACE FUNCTION public.mp_activate_paid_order(
  p_order_id uuid,
  p_payment_id text,
  p_preapproval_id text DEFAULT NULL,
  p_payment_method text DEFAULT 'Mercado Pago'
)
RETURNS TABLE (
  activated_at timestamptz,
  expires_at timestamptz,
  processed_new_payment boolean,
  first_activation boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.mp_orders%ROWTYPE;
  v_now timestamptz := now();
  v_activated timestamptz;
  v_expires timestamptz;
  v_first boolean;
  v_inserted integer;
  v_payment_id text := btrim(coalesce(p_payment_id, ''));
  v_payment_info text;
  v_existing_order_id uuid;
  v_app_config jsonb;
  v_registry jsonb;
  v_idx integer;
  v_user jsonb;
BEGIN
  IF v_payment_id = '' OR v_payment_id !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Identificador de pagamento Mercado Pago inválido.';
  END IF;

  SELECT * INTO v_order
  FROM public.mp_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pedido Mercado Pago não encontrado.';
  END IF;

  IF v_order.status = 'refunded' OR v_order.status = 'cancelled' THEN
    RAISE EXCEPTION 'Pedido cancelado ou reembolsado não pode ser ativado.';
  END IF;

  INSERT INTO public.mp_processed_payments(payment_id, order_id)
  VALUES (v_payment_id, p_order_id)
  ON CONFLICT (payment_id) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  -- Um payment_id não pode ser reutilizado em outro pedido.
  IF v_inserted = 0 THEN
    SELECT order_id INTO v_existing_order_id
    FROM public.mp_processed_payments
    WHERE payment_id = v_payment_id;

    IF v_existing_order_id IS DISTINCT FROM p_order_id THEN
      RAISE EXCEPTION 'Pagamento já vinculado a outro pedido.';
    END IF;

    -- Webhook repetido para o mesmo pedido: não renova novamente.
    RETURN QUERY
    SELECT coalesce(v_order.activated_at, v_now),
           coalesce(v_order.expires_at, v_now),
           false,
           false;
    RETURN;
  END IF;

  v_first := v_order.activated_at IS NULL;

  IF v_first THEN
    v_activated := v_now;
    v_expires := v_now + make_interval(days => v_order.period_days);
  ELSE
    v_activated := v_order.activated_at;
    -- Uma nova cobrança recorrente estende o prazo a partir do maior entre
    -- o vencimento atual e agora; não reduz período já pago.
    IF v_order.billing_type = 'recurring' THEN
      v_expires := greatest(coalesce(v_order.expires_at, v_now), v_now)
                   + make_interval(days => v_order.period_days);
    ELSE
      v_expires := v_order.expires_at;
    END IF;
  END IF;

  v_payment_info := concat_ws(
    ' · ',
    'Pago via Mercado Pago',
    CASE WHEN v_order.billing_type = 'recurring'
      THEN 'Assinatura automática' ELSE 'Compra avulsa' END,
    v_order.period_days::text || ' dias',
    'R$ ' || replace(to_char(v_order.amount, 'FM999999990.00'), '.', ','),
    nullif(p_payment_method, ''),
    '#' || v_payment_id
  );

  INSERT INTO public.subscriptions (
    tenant_id, user_id, user_email, user_name, phone, plan_id, status,
    gateway, starts_at, expires_at, requested_plan_id, requested_at,
    notes, updated_at
  )
  VALUES (
    v_order.tenant_id, v_order.user_id, lower(v_order.user_email),
    v_order.user_name, v_order.whatsapp, v_order.plan_id, 'ativo',
    'mercadopago', v_activated, v_expires, NULL, NULL,
    v_payment_info, v_now
  )
  ON CONFLICT ((lower(user_email))) WHERE user_email IS NOT NULL
  DO UPDATE SET
    tenant_id = coalesce(EXCLUDED.tenant_id, subscriptions.tenant_id),
    user_id = coalesce(EXCLUDED.user_id, subscriptions.user_id),
    user_name = coalesce(nullif(EXCLUDED.user_name, ''), subscriptions.user_name),
    phone = coalesce(EXCLUDED.phone, subscriptions.phone),
    plan_id = EXCLUDED.plan_id,
    status = 'ativo',
    gateway = 'mercadopago',
    starts_at = CASE WHEN subscriptions.starts_at IS NULL
      THEN EXCLUDED.starts_at ELSE subscriptions.starts_at END,
    expires_at = CASE
      WHEN v_first THEN EXCLUDED.expires_at
      WHEN v_order.billing_type = 'recurring'
        THEN greatest(coalesce(subscriptions.expires_at, v_now), v_now)
             + make_interval(days => v_order.period_days)
      ELSE coalesce(subscriptions.expires_at, EXCLUDED.expires_at)
    END,
    requested_plan_id = NULL,
    requested_at = NULL,
    notes = EXCLUDED.notes,
    updated_at = v_now;

  UPDATE public.mp_orders
  SET status = 'approved',
      mp_payment_id = v_payment_id,
      mp_preapproval_id = coalesce(p_preapproval_id, mp_preapproval_id),
      mp_status = 'approved',
      payment_method = coalesce(nullif(p_payment_method, ''), payment_method),
      activated_at = coalesce(activated_at, v_activated),
      expires_at = v_expires,
      updated_at = v_now
  WHERE id = p_order_id;

  -- Atualiza o registro administrativo legado na mesma transação.
  SELECT app_plans_config INTO v_app_config
  FROM public.app_settings
  WHERE tenant_id = '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Registro master de app_settings não encontrado para o tenant configurado. A ativação foi cancelada.';
  END IF;

  v_app_config := coalesce(v_app_config, '{}'::jsonb);
    v_registry := CASE
      WHEN jsonb_typeof(v_app_config->'users_registry') = 'array'
        THEN v_app_config->'users_registry'
      ELSE '[]'::jsonb
    END;

    SELECT ordinality::integer INTO v_idx
    FROM jsonb_array_elements(v_registry) WITH ORDINALITY AS x(value, ordinality)
    WHERE lower(coalesce(value->>'email', '')) = lower(v_order.user_email)
       OR (v_order.tenant_id IS NOT NULL AND value->>'tenantId' = v_order.tenant_id::text)
    LIMIT 1;

    v_user := jsonb_build_object(
      'id', coalesce(
        (CASE WHEN v_idx IS NOT NULL THEN v_registry->(v_idx - 1)->>'id' END),
        v_order.user_id::text,
        'mp_' || v_order.id::text
      ),
      'tenantId', v_order.tenant_id,
      'name', coalesce(nullif(v_order.user_name, ''), split_part(v_order.user_email, '@', 1)),
      'email', lower(v_order.user_email),
      'phone', v_order.whatsapp,
      'createdAt', coalesce(
        (CASE WHEN v_idx IS NOT NULL THEN v_registry->(v_idx - 1)->>'createdAt' END),
        v_activated::text
      ),
      'status', 'ativo',
      'planId', v_order.plan_id,
      'planName', v_order.plan_name,
      'daysRemaining', v_order.period_days,
      'expiresAt', v_expires,
      'requestedPlanId', NULL,
      'requestedAt', NULL,
      'requestedGateway', 'mercadopago',
      'receiptSent', true,
      'notes', v_payment_info
    );

    IF v_idx IS NULL THEN
      v_registry := jsonb_build_array(v_user) || v_registry;
    ELSE
      v_registry := jsonb_set(v_registry, ARRAY[(v_idx - 1)::text], v_user, true);
    END IF;

  UPDATE public.app_settings
  SET app_plans_config = jsonb_set(v_app_config, '{users_registry}', v_registry, true),
      updated_at = v_now
  WHERE tenant_id = '6f4ee596-eb5e-415f-9189-d571ad85ed95'::uuid;

  RETURN QUERY SELECT v_activated, v_expires, true, v_first;
END;
$$;

REVOKE ALL ON FUNCTION public.mp_activate_paid_order(uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mp_activate_paid_order(uuid, text, text, text)
  TO service_role;
