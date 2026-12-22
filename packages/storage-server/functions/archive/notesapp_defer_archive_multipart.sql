CREATE OR REPLACE FUNCTION public.notesapp_defer_archive_multipart(p_key text, p_session text, p_workspace uuid, p_delay bigint)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  INSERT INTO public.archive_multipart_retries (object_key, session_id, workspace_id, not_before)
  VALUES (p_key, p_session, p_workspace, clock_timestamp() + p_delay * interval '1 millisecond')
  ON CONFLICT DO NOTHING
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_defer_archive_multipart(text, text, uuid, bigint) TO notesapp_app;
