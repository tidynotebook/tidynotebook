-- Makes a workspace again with the identifier that it had, for a device of its
-- owner that still holds it after the database came back from a backup.
--
-- The answer is `made`, `yours` when the caller already owns the workspace,
-- `deleted` when the caller deleted it, or `taken`. An identifier with any
-- trace of another workspace is taken: a removal that still runs, or stored
-- objects that wait for one, would remove the content of the new workspace. An
-- identifier that the server reserves is taken too.
-- The limits of a new workspace apply.
CREATE OR REPLACE FUNCTION public.notesapp_remake_workspace(p_workspace_id uuid, p_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'notesapp: the transaction has no account identity'
      USING ERRCODE = '42501';
  END IF;
  IF public.notesapp_reserved_workspace_id(p_workspace_id) THEN RETURN 'taken'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::text)::bigint);
  IF public.notesapp_member_role(p_workspace_id) = 'owner' THEN
    RETURN 'yours';
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_audit_events a
      WHERE a.target_id = p_workspace_id AND a.action = 'workspace.delete'
        AND a.account_id = caller) THEN
    RETURN 'deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.account_audit_events a
      WHERE a.target_id = p_workspace_id AND a.action = 'workspace.delete')
    OR EXISTS (SELECT 1 FROM public.account_events e WHERE e.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.workspace_erasures e WHERE e.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.attachment_reclaim_queue q WHERE q.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.archive_import_deletes d WHERE d.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.archive_multipart_scans s WHERE s.scope = p_workspace_id::text)
    OR EXISTS (SELECT 1 FROM public.archive_multipart_retries r WHERE r.workspace_id = p_workspace_id) THEN
    RETURN 'taken';
  END IF;
  PERFORM public.notesapp_create_workspace(p_workspace_id, p_name);
  RETURN 'made';
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_remake_workspace(uuid, text) TO notesapp_app;
