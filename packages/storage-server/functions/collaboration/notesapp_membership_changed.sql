CREATE OR REPLACE FUNCTION public.notesapp_membership_changed(p_workspace uuid, p_account uuid, p_removed boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
  next_cursor bigint;
  changed_task public.tasks;
BEGIN
  UPDATE public.workspace_cursors SET last_cursor = last_cursor + 1
    WHERE workspace_id = p_workspace RETURNING last_cursor INTO STRICT next_cursor;
  INSERT INTO public.sync_changes (workspace_id, cursor, entity_kind, entity_id, deleted)
    VALUES (p_workspace, next_cursor, 'membership', p_account, p_removed);
  IF p_removed THEN
    FOR changed_task IN
      UPDATE public.tasks SET assignee_id=NULL, revision=revision+1,
        field_revisions=field_revisions || jsonb_build_object('assigneeId',revision+1)
      WHERE workspace_id=p_workspace AND assignee_id=p_account RETURNING *
    LOOP
      INSERT INTO public.task_events (workspace_id,task_id,revision,account_id,command,changed_fields)
        VALUES (p_workspace,changed_task.id,changed_task.revision,
          coalesce(public.notesapp_current_account(),p_account),'unassign','["assigneeId"]');
      INSERT INTO public.sync_changes
        (workspace_id,cursor,entity_kind,entity_id,visible_to_version_one,payload)
        VALUES (p_workspace,next_cursor,'task',changed_task.id,false,
          jsonb_build_object('kind','task','task',public.notesapp_task_value(changed_task)));
    END LOOP;
    UPDATE public.reminder_schedule SET state='cancelled' WHERE workspace_id=p_workspace
      AND recipient_id=p_account AND state IN ('pending','planned');
    UPDATE public.notification_deliveries SET state='cancelled',claim_token=NULL,claim_expiry=NULL
      WHERE workspace_id=p_workspace AND recipient_id=p_account
      AND state IN ('pending','claimed','retry');
  END IF;
  PERFORM pg_notify('notesapp_sync','a:' || p_account::text);
END $function$;
