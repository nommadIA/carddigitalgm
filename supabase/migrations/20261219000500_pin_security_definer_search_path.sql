-- CardDigital GM: pin the search_path of remaining public SECURITY DEFINER functions.
-- This is intentionally additive and does not alter function bodies or grants.
DO $$
DECLARE
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.proconfig IS NULL
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = pg_catalog, public', f.signature);
  END LOOP;
END
$$;
