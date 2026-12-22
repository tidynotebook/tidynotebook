CREATE OR REPLACE FUNCTION public.notesapp_queue_removed_account_archive_deletes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  intake record;
BEGIN
  FOR intake IN
    SELECT d.workspace_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      JOIN public.workspaces w ON w.id = d.workspace_id AND w.deleting_at IS NULL
      WHERE d.account_id = NEW.id AND d.action = 'session'
    UNION ALL
    SELECT u.workspace_id, 'staging/imports/' || NEW.id || '/' || u.workspace_id || '/' || u.import_id || '.zip',
      u.session_id, u.generation
      FROM public.archive_import_uploads u
      JOIN public.workspaces w ON w.id = u.workspace_id AND w.deleting_at IS NULL
      WHERE u.account_id = NEW.id AND NOT u.closed
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(
      intake.workspace_id, NEW.id, intake.object_key, intake.session_id, intake.generation);
  END LOOP;
  RETURN NEW;
END
$function$;
