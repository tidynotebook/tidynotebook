-- Stops at most p_batch open imports of the workspace or, when none is open,
-- queues at most p_batch of its import sessions for removal. The delete request calls it
-- once so that its own cleanup can remove the uploads at once, and the
-- erase steps call it until no work is left.
CREATE OR REPLACE FUNCTION public.notesapp_stop_workspace_imports(p_workspace_id uuid, p_batch integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  removed integer := 0;
  intake record;
BEGIN
  -- Open imports stop, and their uploads and sessions are queued for removal,
  -- before the rows that name them go.
  FOR intake IN
    SELECT u.account_id, u.import_id, u.session_id, u.generation
      FROM public.archive_import_uploads u
      WHERE u.workspace_id = p_workspace_id AND NOT u.closed
      ORDER BY u.account_id, u.import_id LIMIT p_batch
  LOOP
    UPDATE public.archive_import_uploads SET closed = true, parts = NULL,
        previous_parts = '[]', generation = NULL
      WHERE workspace_id = p_workspace_id AND account_id = intake.account_id
        AND import_id = intake.import_id;
    PERFORM public.notesapp_queue_archive_intake_removal(p_workspace_id, intake.account_id,
      'staging/imports/' || intake.account_id || '/' || p_workspace_id || '/' || intake.import_id || '.zip',
      intake.session_id, intake.generation);
    removed := removed + 1;
  END LOOP;
  IF removed > 0 THEN RETURN removed; END IF;
  FOR intake IN
    SELECT d.account_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      WHERE d.workspace_id = p_workspace_id AND d.action = 'session'
        AND (d.due_at > clock_timestamp() OR NOT EXISTS (SELECT 1 FROM public.archive_import_deletes o
          WHERE o.object_key = d.object_key AND o.action = 'object'))
      ORDER BY d.object_key LIMIT p_batch
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(p_workspace_id, intake.account_id,
      intake.object_key, intake.session_id, intake.generation);
    removed := removed + 1;
  END LOOP;
  RETURN removed;
END $function$;
