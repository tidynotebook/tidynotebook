CREATE OR REPLACE FUNCTION public.notesapp_queue_removed_member_archive_deletes()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  intake record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id AND deleting_at IS NULL) THEN
    RETURN OLD;
  END IF;
  FOR intake IN
    SELECT DISTINCT ON (candidates.import_id) candidates.import_id, candidates.session_id FROM (
      SELECT substring(d.object_key FROM
        '^staging/imports/[^/]+/[^/]+/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[.]zip$')::uuid AS import_id,
        d.session_id, 1 AS priority
        FROM public.archive_import_deletes d
        WHERE d.workspace_id = OLD.workspace_id AND d.account_id = OLD.account_id AND d.action = 'session'
      UNION ALL
      SELECT u.import_id, u.session_id, 0 FROM public.archive_import_uploads u
        WHERE u.workspace_id = OLD.workspace_id AND u.account_id = OLD.account_id AND NOT u.closed
    ) AS candidates WHERE candidates.import_id IS NOT NULL
    ORDER BY candidates.import_id, candidates.session_id IS NULL, candidates.priority
  LOOP
    INSERT INTO public.archive_import_uploads (workspace_id, account_id, import_id, closed)
      VALUES (OLD.workspace_id, OLD.account_id, intake.import_id, true)
      ON CONFLICT (workspace_id, account_id, import_id) DO UPDATE
        SET closed = true, parts = NULL, previous_parts = '[]', generation = NULL;
    PERFORM public.notesapp_queue_archive_intake_removal(
      OLD.workspace_id, OLD.account_id,
      'staging/imports/' || OLD.account_id || '/' || OLD.workspace_id || '/' || intake.import_id || '.zip',
      intake.session_id, NULL);
  END LOOP;
  RETURN OLD;
END
$function$;
