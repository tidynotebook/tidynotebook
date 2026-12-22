CREATE OR REPLACE FUNCTION public.notesapp_archive_delete_session(p_key text)
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT session_id FROM public.archive_import_deletes WHERE object_key = p_key AND action = 'session'
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_archive_delete_session(text) TO notesapp_app;
