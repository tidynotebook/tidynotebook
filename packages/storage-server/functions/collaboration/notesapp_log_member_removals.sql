CREATE OR REPLACE FUNCTION public.notesapp_log_member_removals()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  removed record;
BEGIN
  -- Erasing a workspace deletes its owner row in the same statement.
  FOR removed IN
    SELECT m.workspace_id, m.account_id,
      coalesce(o.account_id, public.notesapp_workspace_owner(m.workspace_id)) AS owner_id
    FROM old_memberships m
    LEFT JOIN old_memberships o ON o.workspace_id = m.workspace_id AND o.role = 'owner'
    WHERE m.role <> 'owner' ORDER BY m.workspace_id, m.account_id
  LOOP
    PERFORM public.notesapp_record_membership_event(
      removed.owner_id, removed.account_id, removed.workspace_id, false);
  END LOOP;
  RETURN NULL;
END $function$;
