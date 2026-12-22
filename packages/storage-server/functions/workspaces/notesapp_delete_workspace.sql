CREATE OR REPLACE FUNCTION public.notesapp_delete_workspace(p_workspace_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
  member_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::text)::bigint);
  IF public.notesapp_member_role(p_workspace_id) IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Only the owner can delete a workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  FOR member_id IN SELECT account_id FROM public.memberships
    WHERE workspace_id = p_workspace_id ORDER BY account_id LOOP
    PERFORM public.notesapp_lock_account(member_id);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
      WHERE m.account_id = caller AND m.workspace_id <> p_workspace_id AND w.deleting_at IS NULL) THEN
    RAISE EXCEPTION 'An account keeps its last workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_transfer_stranded_members(p_workspace_id, caller);
  PERFORM public.notesapp_queue_workspace_erasure(p_workspace_id);
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_delete_workspace(uuid) TO notesapp_app;
