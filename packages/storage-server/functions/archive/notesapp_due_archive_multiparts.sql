CREATE OR REPLACE FUNCTION public.notesapp_due_archive_multiparts(p_workspace uuid)
 RETURNS TABLE(object_key text, session_id text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.object_key, r.session_id
  FROM public.archive_multipart_retries r
  WHERE r.not_before <= clock_timestamp()
    AND (p_workspace IS NULL OR r.workspace_id = p_workspace)
  ORDER BY r.last_attempt_at NULLS FIRST, r.not_before, r.object_key, r.session_id LIMIT 32
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_due_archive_multiparts(uuid) TO notesapp_app;
