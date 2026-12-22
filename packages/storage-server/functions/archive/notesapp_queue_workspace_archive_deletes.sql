-- Queues the import cleanup of a deleted workspace in one statement. For a
-- workspace that waits for its erase, the erase steps do that work in bounded
-- batches instead.
CREATE OR REPLACE FUNCTION public.notesapp_queue_workspace_archive_deletes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  intake record;
BEGIN
  IF OLD.deleting_at IS NOT NULL THEN RETURN OLD; END IF;
  -- The upload and its scheduled session cleanup can both name the intake.
  FOR intake IN
    SELECT d.account_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      WHERE d.workspace_id = OLD.id AND d.action = 'session'
    UNION ALL
    SELECT u.account_id, 'staging/imports/' || u.account_id || '/' || OLD.id || '/' || u.import_id || '.zip',
      u.session_id, u.generation
      FROM public.archive_import_uploads u WHERE u.workspace_id = OLD.id AND NOT u.closed
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(
      OLD.id, intake.account_id, intake.object_key, intake.session_id, intake.generation);
  END LOOP;
  RETURN OLD;
END
$function$;
