CREATE OR REPLACE FUNCTION public.notesapp_clear_removed_hosted_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  NEW.hosted_plan := NULL;
  RETURN NEW;
END $function$;
