CREATE OR REPLACE FUNCTION public.notesapp_workspace_invite_list(p_workspace uuid, p_after uuid)
 RETURNS SETOF public.notesapp_pending_workspace_invites
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF p_workspace IS NULL THEN
    RETURN QUERY SELECT * FROM public.notesapp_pending_workspace_invites i
      WHERE i.email = public.notesapp_verified_workspace_email(public.notesapp_current_account())
        AND (p_after IS NULL OR i.id > p_after)
      ORDER BY i.id LIMIT 101;
  ELSE
    IF coalesce(public.notesapp_member_role(p_workspace), '') NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Member management is required' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY SELECT * FROM public.notesapp_pending_workspace_invites i
      WHERE i.workspace_id = p_workspace ORDER BY i.expires_at, i.id;
  END IF;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_invite_list(uuid, uuid) TO notesapp_app;
