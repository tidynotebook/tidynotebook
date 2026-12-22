CREATE OR REPLACE FUNCTION public.notesapp_admin_workspace_invite(p_workspace uuid, p_id uuid, p_revoke boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  token text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  IF coalesce(public.notesapp_member_role(p_workspace), '') NOT IN ('owner', 'admin') THEN
    RAISE EXCEPTION 'Member management is required' USING ERRCODE = '42501';
  END IF;
  SELECT sealed_token INTO token FROM public.workspace_invitations
    WHERE id = p_id AND workspace_id = p_workspace AND status = 'pending' AND expires_at > now();
  IF p_revoke AND token IS NOT NULL THEN
    PERFORM public.notesapp_require_writable(p_workspace);
    UPDATE public.workspace_invitations SET status = 'revoked', sealed_token = NULL WHERE id = p_id;
    RETURN 'revoked';
  END IF;
  RETURN token;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_admin_workspace_invite(uuid, uuid, boolean) TO notesapp_app;
