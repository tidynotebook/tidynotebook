CREATE OR REPLACE FUNCTION public.notesapp_finish_archive_import_delete(p_key text, p_action text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  DELETE FROM public.archive_import_deletes WHERE object_key = p_key AND action = p_action
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_finish_archive_import_delete(text, text) TO notesapp_app;
