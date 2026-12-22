CREATE OR REPLACE FUNCTION public.notesapp_release_archive_delete_claim(p_key text, p_owner uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  DELETE FROM public.archive_delete_claims WHERE object_key = p_key AND owner = p_owner
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_release_archive_delete_claim(text, uuid) TO notesapp_app;
