-- How the access of the calling account to one workspace stands: `member`,
-- `deleted`, `removed`, or `unknown`.
--
-- A device clears its copy of a workspace only after `deleted` or `removed`.
-- The answer is `unknown` when no record of this account names the workspace,
-- also when the workspace exists, so it tells no account that an identifier is
-- in use.
CREATE OR REPLACE FUNCTION public.notesapp_workspace_access(p_workspace_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
  last_event public.account_event_kind;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'notesapp: the transaction has no account identity'
      USING ERRCODE = '42501';
  END IF;
  IF public.notesapp_is_member(p_workspace_id) THEN RETURN 'member'; END IF;
  -- The membership rows stay until the removal of the workspace ends.
  IF EXISTS (SELECT 1 FROM public.memberships m
      WHERE m.workspace_id = p_workspace_id AND m.account_id = caller)
    OR EXISTS (SELECT 1 FROM public.account_audit_events a
      WHERE a.target_id = p_workspace_id AND a.action = 'workspace.delete'
        AND a.account_id = caller) THEN
    RETURN 'deleted';
  END IF;
  SELECT e.kind INTO last_event FROM public.account_events e
    WHERE e.workspace_id = p_workspace_id AND e.member_account_id = caller
    ORDER BY e.cursor DESC LIMIT 1;
  RETURN CASE WHEN last_event = 'workspace_member_removed' THEN 'removed' ELSE 'unknown' END;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_access(uuid) TO notesapp_app;
