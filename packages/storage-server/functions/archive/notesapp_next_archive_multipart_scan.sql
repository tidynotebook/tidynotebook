CREATE OR REPLACE FUNCTION public.notesapp_next_archive_multipart_scan(p_scope text)
 RETURNS TABLE(scope text, version bigint, key_marker text, upload_id_marker text, client_order boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT s.scope, s.version, s.key_marker, s.upload_id_marker, s.client_order
  FROM public.archive_multipart_scans s
  WHERE s.ready_at <= clock_timestamp() AND (p_scope IS NULL OR s.scope = p_scope)
  ORDER BY s.ready_at, s.scope LIMIT 1
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_next_archive_multipart_scan(text) TO notesapp_app;
