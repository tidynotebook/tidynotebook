CREATE OR REPLACE FUNCTION public.notesapp_answer_workspace_invite(p_id uuid, p_accept boolean)
 RETURNS TABLE(workspace_id uuid, name text, personal boolean, role text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
  selected public.workspace_invitations%ROWTYPE;
BEGIN
  IF NOT public.notesapp_account_writable(caller) THEN RETURN; END IF;
  SELECT i.workspace_id INTO selected.workspace_id FROM public.workspace_invitations i WHERE i.id = p_id;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext(selected.workspace_id::text)::bigint);
  PERFORM public.notesapp_lock_account(caller);
  SELECT i.* INTO selected FROM public.workspace_invitations i WHERE i.id = p_id FOR UPDATE;
  IF NOT FOUND OR selected.email IS DISTINCT FROM public.notesapp_verified_workspace_email(caller) THEN RETURN; END IF;
  IF selected.status = 'pending' AND selected.expires_at > now() THEN
    IF p_accept THEN
      INSERT INTO public.memberships (workspace_id, account_id, role)
        VALUES (selected.workspace_id, caller, selected.role)
        ON CONFLICT ON CONSTRAINT memberships_workspace_id_account_id_pk DO NOTHING;
      IF FOUND THEN PERFORM public.notesapp_membership_changed(selected.workspace_id, caller, false); END IF;
      UPDATE public.workspace_invitations SET status = 'accepted', sealed_token = NULL, accepting_account_id = caller WHERE id = p_id;
    ELSE
      UPDATE public.workspace_invitations SET status = 'declined', sealed_token = NULL WHERE id = p_id;
      RETURN QUERY SELECT w.id, w.name, w.personal, selected.role::text
        FROM public.workspaces w WHERE w.id = selected.workspace_id;
      RETURN;
    END IF;
  ELSIF NOT p_accept OR selected.status <> 'accepted' OR selected.accepting_account_id IS DISTINCT FROM caller THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT w.id, w.name, w.personal, m.role::text FROM public.workspaces w
    JOIN public.memberships m ON m.workspace_id = w.id AND m.account_id = caller
    WHERE w.id = selected.workspace_id;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_answer_workspace_invite(uuid, boolean) TO notesapp_app;
