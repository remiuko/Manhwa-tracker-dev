-- Disposable-only probe function. Its trigger is installed separately so
-- Supabase CLI db query receives exactly one statement per invocation.
CREATE OR REPLACE FUNCTION public.manhwa_shelf_schema_capture_probe()
RETURNS trigger
LANGUAGE plpgsql
AS $probe$
BEGIN
  RETURN NEW;
END;
$probe$;
