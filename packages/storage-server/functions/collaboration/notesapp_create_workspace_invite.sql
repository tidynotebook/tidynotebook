CREATE OR REPLACE FUNCTION public.notesapp_create_workspace_invite(p_workspace uuid, p_id uuid, p_email text, p_role text, p_digest text, p_seal text)
 RETURNS TABLE(outcome text, invitation_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  pending_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  IF coalesce(public.notesapp_member_role(p_workspace), '') NOT IN ('owner', 'admin')
    OR p_role NOT IN ('admin', 'editor', 'viewer') THEN
    RAISE EXCEPTION 'Member management is required' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_require_workspace_collaboration(p_workspace);
  PERFORM public.notesapp_require_writable(p_workspace);
  UPDATE public.workspace_invitations SET status = 'expired', sealed_token = NULL
    WHERE workspace_id = p_workspace AND status = 'pending' AND expires_at <= now();
  IF EXISTS (SELECT 1 FROM public.memberships m
    JOIN public.account_identities ai ON ai.account_id = m.account_id
    JOIN public.auth_user u ON u.id = ai.auth_user_id
    WHERE m.workspace_id = p_workspace AND lower(btrim(u.email)) = p_email) THEN
    RETURN QUERY SELECT 'already_member'::text, NULL::uuid;
    RETURN;
  END IF;
  SELECT id INTO pending_id FROM public.workspace_invitations
    WHERE workspace_id = p_workspace AND status = 'pending' AND email = p_email;
  IF pending_id IS NOT NULL THEN
    RETURN QUERY SELECT 'pending_invite'::text, pending_id;
  ELSIF (SELECT count(*) FROM public.workspace_invitations WHERE workspace_id = p_workspace AND status = 'pending') >= 100 THEN
    RETURN QUERY SELECT 'pending_limit'::text, NULL::uuid;
  ELSE
    INSERT INTO public.workspace_invitations (id, workspace_id, email, role, inviter_id, token_digest, sealed_token, expires_at)
      VALUES (p_id, p_workspace, p_email, p_role::public.membership_role, public.notesapp_current_account(), p_digest, p_seal, now() + interval '7 days');
    RETURN QUERY SELECT 'created'::text, p_id;
  END IF;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_create_workspace_invite(uuid, uuid, text, text, text, text) TO notesapp_app;
