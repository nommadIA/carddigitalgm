-- ============================================================================
-- CARDDIGITAL GM — TABELA OFICIAL DE PEDIDOS & PAGAMENTOS MERCADO PAGO
-- Script 100% idempotente: execute no SQL Editor do Supabase.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.mp_orders (
  id uuid PRIMARY KEY,
  user_id uuid NULL,
  tenant_id uuid NULL,
  user_email text NOT NULL,
  user_name text NOT NULL DEFAULT '',
  whatsapp text NULL,
  plan_id text NOT NULL CHECK (plan_id IN ('basico', 'intermediario', 'avancado')),
  plan_name text NOT NULL,
  period_days integer NOT NULL DEFAULT 30 CHECK (period_days IN (30, 365)),
  billing_type text NOT NULL DEFAULT 'one_time' CHECK (billing_type IN ('one_time', 'recurring')),
  amount numeric(10, 2) NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'refunded')),
  mp_preference_id text NULL,
  mp_preapproval_id text NULL,
  mp_payment_id text NULL,
  mp_status text NULL,
  mp_status_detail text NULL,
  payment_method text NULL,
  checkout_url text NULL,
  activated_at timestamptz NULL,
  expires_at timestamptz NULL,
  admin_notified_created boolean NOT NULL DEFAULT false,
  admin_notified_approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mp_orders_user_email ON public.mp_orders (lower(user_email));
CREATE INDEX IF NOT EXISTS idx_mp_orders_status ON public.mp_orders (status);
CREATE INDEX IF NOT EXISTS idx_mp_orders_created_at ON public.mp_orders (created_at DESC);

ALTER TABLE public.mp_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mp_orders FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mp_orders TO authenticated, service_role;


DROP POLICY IF EXISTS "Users can view own mp_orders" ON public.mp_orders;
CREATE POLICY "Users can view own mp_orders"
  ON public.mp_orders
  FOR SELECT
  TO authenticated
  USING (
    lower(user_email) = lower(auth.jwt() ->> 'email')
    OR lower(auth.jwt() ->> 'email') IN (
      'gmedificacao@gmail.com',
      'carddigitalgm@gmail.com',
      'gmcomunicacao@gmail.com',
      'admin@carddigital.com'
    )
  );

DROP POLICY IF EXISTS "Admin master can manage all mp_orders" ON public.mp_orders;
CREATE POLICY "Admin master can manage all mp_orders"
  ON public.mp_orders
  FOR ALL
  TO authenticated
  USING (
    lower(auth.jwt() ->> 'email') IN (
      'gmedificacao@gmail.com',
      'carddigitalgm@gmail.com',
      'gmcomunicacao@gmail.com',
      'admin@carddigital.com'
    )
  )
  WITH CHECK (
    lower(auth.jwt() ->> 'email') IN (
      'gmedificacao@gmail.com',
      'carddigitalgm@gmail.com',
      'gmcomunicacao@gmail.com',
      'admin@carddigital.com'
    )
  );
