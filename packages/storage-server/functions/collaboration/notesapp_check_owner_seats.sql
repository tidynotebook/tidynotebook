CREATE OR REPLACE FUNCTION public.notesapp_check_owner_seats(p_workspace uuid, p_emails text[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  owner_id uuid := public.notesapp_workspace_owner(p_workspace);
  seat_limit integer;
  counted record;
BEGIN
  SELECT a.member_limit INTO seat_limit FROM public.accounts a WHERE a.id = owner_id;
  IF seat_limit IS NULL THEN RETURN; END IF;
  SELECT * INTO counted FROM public.notesapp_owner_seat_counts(owner_id, p_emails);
  IF counted.members_used + counted.pending_invites + counted.additional_places > seat_limit THEN
    RAISE EXCEPTION 'The workspace member limit would be exceeded' USING ERRCODE = 'NA006',
      DETAIL = greatest(0, seat_limit - counted.members_used - counted.pending_invites)::text;
  END IF;
END $function$;
