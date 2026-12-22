-- A workspace that waits for its erase does not count as another workspace
-- of a member that leaves or is removed.
CREATE OR REPLACE FUNCTION public.notesapp_change_workspace_member(p_workspace uuid, p_member uuid, p_role text, p_leave boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
  caller_role text;
  target_role text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  caller_role := public.notesapp_member_role(p_workspace);
  IF p_leave IS NULL OR caller_role IS NULL OR (p_leave AND (caller <> p_member OR p_role IS NOT NULL))
    OR (NOT p_leave AND (caller_role NOT IN ('owner', 'admin') OR (p_role IS NULL AND caller = p_member))) THEN
    RETURN 'forbidden';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace);
  PERFORM public.notesapp_lock_account(p_member);
  SELECT m.role::text INTO target_role FROM public.memberships m
    WHERE m.workspace_id = p_workspace AND m.account_id = p_member;
  IF target_role IS NULL THEN RETURN 'not_found'; END IF;
  IF target_role = 'owner' THEN RETURN 'forbidden'; END IF;
  IF p_role IS NOT NULL THEN
    IF NOT public.notesapp_workspace_live_collaboration(p_workspace) THEN RETURN 'forbidden'; END IF;
    IF p_role NOT IN ('admin', 'editor', 'viewer') THEN RETURN 'forbidden'; END IF;
    IF target_role <> p_role THEN
      UPDATE public.memberships SET role = p_role::public.membership_role
        WHERE workspace_id = p_workspace AND account_id = p_member;
      PERFORM public.notesapp_membership_changed(p_workspace, p_member, false);
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
      WHERE m.account_id = p_member AND m.workspace_id <> p_workspace AND w.deleting_at IS NULL) THEN
      IF p_leave THEN RETURN 'last_workspace'; END IF;
      PERFORM public.notesapp_new_personal_workspace(p_member, gen_random_uuid(), 'Personal');
    END IF;
    DELETE FROM public.memberships WHERE workspace_id = p_workspace AND account_id = p_member;
    PERFORM public.notesapp_membership_changed(p_workspace, p_member, true);
  END IF;
  RETURN 'ok';
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_change_workspace_member(uuid, uuid, text, boolean) TO notesapp_app;
