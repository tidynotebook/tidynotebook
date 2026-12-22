CREATE OR REPLACE FUNCTION public.notesapp_workspace_seat_preview(p_workspace uuid, p_emails text[], p_lock boolean)
 RETURNS TABLE(member_limit integer, members_used integer, pending_invites integer, additional_places integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  owner_id uuid;
  seat_limit integer;
BEGIN
  IF p_lock OR cardinality(p_emails) > 0 THEN
    IF coalesce(public.notesapp_member_role(p_workspace), '') NOT IN ('owner', 'admin') THEN
      RAISE EXCEPTION 'Member management is required' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT public.notesapp_is_member(p_workspace) THEN
    RAISE EXCEPTION 'Workspace access is required' USING ERRCODE = '42501';
  END IF;
  IF p_lock THEN
    PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
    PERFORM public.notesapp_require_workspace_collaboration(p_workspace);
  END IF;
  owner_id := public.notesapp_workspace_owner(p_workspace);
  SELECT a.member_limit INTO seat_limit FROM public.accounts a WHERE a.id = owner_id;
  IF seat_limit IS NULL THEN
    RETURN QUERY SELECT NULL::integer, 0, 0, 0;
  ELSE
    RETURN QUERY SELECT seat_limit, c.* FROM public.notesapp_owner_seat_counts(owner_id, p_emails) c;
  END IF;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_seat_preview(uuid, text[], boolean) TO notesapp_app;
