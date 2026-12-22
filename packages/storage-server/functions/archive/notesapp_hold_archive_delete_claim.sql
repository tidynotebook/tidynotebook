CREATE OR REPLACE FUNCTION public.notesapp_hold_archive_delete_claim(p_key text, p_owner uuid)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.archive_delete_claims
    WHERE object_key = p_key AND owner = p_owner AND expires_at > clock_timestamp() FOR SHARE)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_hold_archive_delete_claim(text, uuid) TO notesapp_app;
