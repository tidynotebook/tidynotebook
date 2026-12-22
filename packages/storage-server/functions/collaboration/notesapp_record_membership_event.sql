CREATE OR REPLACE FUNCTION public.notesapp_record_membership_event(p_owner uuid, p_member uuid, p_workspace uuid, p_added boolean)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  event_kind public.account_event_kind;
  memberships_left integer;
BEGIN
  IF p_owner IS NULL OR p_owner = p_member THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:account-events')::bigint);
  event_kind := CASE WHEN p_added THEN 'workspace_member_added' ELSE 'workspace_member_removed' END;
  memberships_left := public.notesapp_owner_workspace_memberships(p_owner, p_member);
  INSERT INTO public.account_events
    (cursor, account_id, kind, owner_account_id, member_account_id, workspace_id, owner_workspace_memberships)
  SELECT coalesce(max(e.cursor), 0) + 1, p_member, event_kind, p_owner, p_member, p_workspace, memberships_left
  FROM public.account_events e;
  PERFORM public.notesapp_notify_owner_seats(p_owner);
END $function$;
