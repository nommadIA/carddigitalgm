-- CardDigital GM: close legacy wallet RPC and harden admin checks.
BEGIN;

-- Legacy overload accepts an arbitrary user_id and has no safe caller binding.
-- The current Market page uses the tenant-scoped overload without p_user_id.
REVOKE ALL ON FUNCTION public.market_wallet_spend(uuid, uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.market_wallet_spend(uuid, uuid, numeric, text) TO service_role;

-- Legacy admin helper referenced a table absent from this project.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  SELECT public.is_master_admin();
$function$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated, service_role;

-- Restrict public-budget toggling to a tenant member who owns the budget,
-- or a tenant administrator. A null user_id no longer bypasses authorization.
CREATE OR REPLACE FUNCTION public.set_budget_public(
  p_budget_id uuid,
  p_enabled boolean,
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_tenant_id uuid;
  v_user_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT b.tenant_id, b.user_id
    INTO v_tenant_id, v_user_id
  FROM public.budgets b
  WHERE b.id = p_budget_id
  FOR UPDATE;

  IF v_tenant_id IS NULL OR NOT public.is_tenant_member(v_tenant_id) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;

  IF (v_user_id IS NOT NULL AND v_user_id <> auth.uid()
      AND NOT public.is_tenant_admin(v_tenant_id))
     OR (v_user_id IS NULL AND NOT public.is_tenant_admin(v_tenant_id)) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'FORBIDDEN');
  END IF;

  UPDATE public.budgets
     SET public_enabled = p_enabled,
         public_expires_at = p_expires_at,
         public_token = COALESCE(public_token, gen_random_uuid())
   WHERE id = p_budget_id
     AND tenant_id = v_tenant_id;

  RETURN jsonb_build_object(
    'ok', true,
    'public_token', (SELECT public_token FROM public.budgets WHERE id = p_budget_id),
    'public_enabled', (SELECT public_enabled FROM public.budgets WHERE id = p_budget_id),
    'public_expires_at', (SELECT public_expires_at FROM public.budgets WHERE id = p_budget_id)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.set_budget_public(uuid, boolean, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_budget_public(uuid, boolean, timestamptz) TO authenticated, service_role;

COMMIT;