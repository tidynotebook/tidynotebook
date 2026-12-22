CREATE OR REPLACE FUNCTION public.notesapp_transfer_stranded_members(p_workspace uuid, p_owner uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  member_id uuid;
BEGIN
  -- The queue tells each member that its access ended, and the erase removes
  -- the tasks and memberships later.
  FOR member_id IN SELECT account_id FROM public.memberships
    WHERE workspace_id = p_workspace AND account_id <> p_owner LOOP
    IF NOT EXISTS (SELECT 1 FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
        WHERE m.account_id = member_id AND m.workspace_id <> p_workspace AND w.deleting_at IS NULL) THEN
      PERFORM public.notesapp_new_personal_workspace(member_id, gen_random_uuid(), 'Personal');
    END IF;
  END LOOP;
  PERFORM pg_notify('notesapp_sync', 'a:' || p_owner::text);
END $function$;
