CREATE OR REPLACE FUNCTION public.notesapp_spend_reminder(reminder public.task_reminders, delivery public.notification_deliveries)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE item public.tasks%ROWTYPE; next_cursor bigint;
BEGIN
  UPDATE public.task_reminders r SET spent=true
  WHERE (r.workspace_id,r.task_id,r.id)=(reminder.workspace_id,reminder.task_id,reminder.id)
    AND NOT r.spent AND EXISTS (SELECT FROM public.reminder_schedule s
      WHERE (s.workspace_id,s.id,s.generation)=(delivery.workspace_id,delivery.schedule_id,delivery.generation)
        AND s.reminder_id=r.id AND s.state='planned');
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE public.tasks SET revision=revision+1 WHERE (workspace_id,id)=(reminder.workspace_id,reminder.task_id)
    RETURNING * INTO STRICT item;
  INSERT INTO public.task_events (workspace_id,task_id,revision,account_id,command,changed_fields)
    VALUES(item.workspace_id,item.id,item.revision,delivery.recipient_id,'spendReminder','["reminders"]');
  UPDATE public.workspace_cursors SET last_cursor=last_cursor+1 WHERE workspace_id=item.workspace_id
    RETURNING last_cursor INTO STRICT next_cursor;
  INSERT INTO public.sync_changes(workspace_id,cursor,entity_kind,entity_id,visible_to_version_one,payload)
    VALUES(item.workspace_id,next_cursor,'task',item.id,false,jsonb_build_object('kind','task','task',public.notesapp_task_value(item)));
END;
$function$;
