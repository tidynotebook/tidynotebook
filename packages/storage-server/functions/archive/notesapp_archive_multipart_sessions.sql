CREATE OR REPLACE FUNCTION public.notesapp_archive_multipart_sessions(p_key text)
 RETURNS TABLE(object_key text, session_id text, ready boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.object_key, r.session_id, r.not_before <= clock_timestamp()
  FROM public.archive_multipart_retries r
  WHERE r.object_key = p_key
  ORDER BY r.not_before LIMIT 32
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_archive_multipart_sessions(text) TO notesapp_app;
