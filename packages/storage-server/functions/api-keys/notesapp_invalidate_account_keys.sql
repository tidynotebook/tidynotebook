CREATE OR REPLACE FUNCTION public.notesapp_invalidate_account_keys()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NEW.state = 'disabled' OR NEW.removed_at IS NOT NULL THEN
    DELETE FROM public.api_keys WHERE account_id = NEW.id;
  END IF;
  RETURN NEW;
END $function$;
