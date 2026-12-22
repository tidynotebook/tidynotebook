-- The next workspace to erase, and the size and age of the queue, for the
-- erase job and its age signal. A workspace whose rows are gone stays in the
-- queue until its stored objects are deleted too.
CREATE OR REPLACE FUNCTION public.notesapp_workspace_erasure_queue()
 RETURNS TABLE(next_workspace_id uuid, queued integer, oldest_requested_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  DELETE FROM public.workspace_erasures e
    WHERE e.rows_erased_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.attachment_reclaim_queue q WHERE q.workspace_id = e.workspace_id)
      AND NOT EXISTS (SELECT 1 FROM public.archive_import_deletes d WHERE d.workspace_id = e.workspace_id)
      AND NOT EXISTS (SELECT 1 FROM public.archive_multipart_scans s WHERE s.scope = e.workspace_id::text)
      AND NOT EXISTS (SELECT 1 FROM public.archive_multipart_retries r WHERE r.workspace_id = e.workspace_id);
  RETURN QUERY
    SELECT (SELECT e.workspace_id FROM public.workspace_erasures e
              WHERE e.rows_erased_at IS NULL
              ORDER BY e.last_failed_at NULLS FIRST, e.requested_at LIMIT 1),
           (SELECT count(*)::integer FROM public.workspace_erasures),
           (SELECT min(e.requested_at) FROM public.workspace_erasures e);
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_erasure_queue() TO notesapp_app;
