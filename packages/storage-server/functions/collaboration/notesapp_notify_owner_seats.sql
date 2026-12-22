CREATE OR REPLACE FUNCTION public.notesapp_notify_owner_seats(p_owner uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  recipient uuid;
BEGIN
  IF (SELECT member_limit FROM public.accounts WHERE id = p_owner) IS NULL THEN RETURN; END IF;
  FOR recipient IN
    SELECT p_owner UNION
    SELECT m.account_id FROM public.memberships m JOIN public.memberships owned USING (workspace_id)
      JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
    WHERE owned.account_id = p_owner AND owned.role = 'owner' AND m.role = 'admin'
  LOOP
    PERFORM pg_notify('notesapp_sync', 'a:' || recipient::text);
  END LOOP;
END $function$;
