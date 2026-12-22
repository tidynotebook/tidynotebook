CREATE OR REPLACE FUNCTION public.notesapp_attempt_archive_multipart(p_key text, p_session text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  UPDATE public.archive_multipart_retries SET last_attempt_at = clock_timestamp()
    WHERE object_key = p_key AND session_id = p_session
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_attempt_archive_multipart(text, text) TO notesapp_app;
