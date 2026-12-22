CREATE OR REPLACE FUNCTION public.notesapp_oauth_identity_deleting()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  PERFORM public.notesapp_oauth_revoke_user(OLD.id);
  RETURN OLD;
END $function$;
