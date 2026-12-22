CREATE OR REPLACE FUNCTION public.notesapp_queue_orphaned_archive_intake(p_account uuid, p_workspace uuid, p_import uuid, p_generation uuid, p_session text, p_write_roles text[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.notesapp_hold_archive_job(p_generation, p_account) THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  IF EXISTS (SELECT 1 FROM public.workspaces WHERE id = p_workspace) THEN
    IF EXISTS (SELECT 1 FROM public.memberships m WHERE m.workspace_id = p_workspace AND m.account_id = p_account
               AND m.role::text = ANY (p_write_roles)) THEN
      RETURN false;
    END IF;
    INSERT INTO public.archive_import_uploads (workspace_id, account_id, import_id, closed)
      VALUES (p_workspace, p_account, p_import, true)
      ON CONFLICT (workspace_id, account_id, import_id) DO UPDATE
        SET closed = true, parts = NULL, previous_parts = '[]', generation = NULL;
  END IF;
  PERFORM public.notesapp_queue_archive_intake_removal(
    p_workspace, p_account, 'staging/imports/' || p_account || '/' || p_workspace || '/' || p_import || '.zip',
    p_session, NULL);
  RETURN true;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_queue_orphaned_archive_intake(uuid, uuid, uuid, uuid, text, text[]) TO notesapp_app;
