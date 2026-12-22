CREATE OR REPLACE FUNCTION public.notesapp_retry_archive_import_delete(p_key text, p_action text, p_now timestamp with time zone)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  UPDATE public.archive_import_deletes SET due_at = p_now + interval '1 hour'
    WHERE object_key = p_key AND action = p_action
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_retry_archive_import_delete(text, text, timestamp with time zone) TO notesapp_app;
