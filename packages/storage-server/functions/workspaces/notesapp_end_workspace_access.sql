-- Tells each member that its access ended. The membership rows stay until
-- the erase batches have removed the tasks that name them, so the assignee
-- foreign key holds. The delete marker hides the workspace from every
-- membership check in the meantime.
CREATE OR REPLACE FUNCTION public.notesapp_end_workspace_access(p_workspace_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  member_id uuid;
  next_cursor bigint;
BEGIN
  FOR member_id IN SELECT account_id FROM public.memberships
    WHERE workspace_id = p_workspace_id ORDER BY account_id LOOP
    UPDATE public.workspace_cursors SET last_cursor = last_cursor + 1
      WHERE workspace_id = p_workspace_id RETURNING last_cursor INTO STRICT next_cursor;
    INSERT INTO public.sync_changes (workspace_id, cursor, entity_kind, entity_id, deleted)
      VALUES (p_workspace_id, next_cursor, 'membership', member_id, true);
    PERFORM pg_notify('notesapp_sync', 'a:' || member_id::text);
  END LOOP;
END $function$;
