CREATE OR REPLACE FUNCTION public.notesapp_record_delivery_result(token uuid, result text, after_seconds integer, reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE channel public.notification_channels%ROWTYPE; delivery public.notification_deliveries%ROWTYPE;
  expires timestamptz; retry_at timestamptz; next_state text;
  absolute_reminder public.task_reminders%ROWTYPE; item public.tasks%ROWTYPE; next_cursor bigint;
BEGIN
  IF result NOT IN ('accepted','retry','gone','refused') OR result IS NULL THEN RAISE EXCEPTION 'Unknown notification result'; END IF;
  IF result='accepted' THEN
    SELECT r.* INTO absolute_reminder FROM public.notification_deliveries d
      JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
      JOIN public.task_reminders r ON (r.workspace_id,r.task_id,r.id)=(s.workspace_id,s.task_id,s.reminder_id)
      WHERE d.claim_token=token AND r.kind='absolute' AND NOT r.spent;
    IF FOUND THEN
      PERFORM pg_advisory_xact_lock(hashtext(absolute_reminder.workspace_id::text)::bigint);
      SELECT * INTO item FROM public.tasks t WHERE (t.workspace_id,t.id)=(absolute_reminder.workspace_id,absolute_reminder.task_id) FOR UPDATE;
    END IF;
  END IF;
  SELECT c.* INTO channel FROM public.notification_deliveries d
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE d.claim_token=token FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT d.* INTO delivery FROM public.notification_deliveries d
    WHERE d.claim_token=token AND d.state='dispatching' AND d.channel_revision=channel.revision FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  next_state := result;
  IF result='retry' THEN
    SELECT s.instant+interval '12 hours' INTO expires FROM public.reminder_schedule s
      WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id AND s.generation=delivery.generation AND s.state='planned';
    retry_at := now()+make_interval(secs => greatest(1,coalesce(after_seconds,CASE delivery.attempt WHEN 1 THEN 30 WHEN 2 THEN 120 WHEN 3 THEN 600 ELSE 1800 END)));
    IF expires IS NULL OR retry_at>expires THEN next_state:='stale'; END IF;
  END IF;
  UPDATE public.notification_deliveries SET state=next_state,next_attempt=coalesce(retry_at,next_attempt),claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
  UPDATE public.notification_channels SET last_success=CASE WHEN result='accepted' THEN now() ELSE last_success END,
    failure_count=CASE WHEN result='accepted' THEN 0 ELSE failure_count+1 END,
    enabled=CASE WHEN result='gone' THEN false ELSE enabled END,
    revision=CASE WHEN result='gone' THEN revision+1 ELSE revision END,
    disabled_reason=CASE WHEN result='gone' THEN coalesce(nullif(left(reason,250),''),'This channel is unavailable.') ELSE disabled_reason END
    WHERE account_id=channel.account_id AND id=channel.id AND revision=delivery.channel_revision;
  IF item.id IS NOT NULL THEN
    UPDATE public.task_reminders r SET spent=true WHERE (r.workspace_id,r.task_id,r.id)=(item.workspace_id,item.id,absolute_reminder.id)
      AND NOT r.spent AND EXISTS (SELECT FROM public.reminder_schedule s WHERE s.workspace_id=item.workspace_id AND s.id=delivery.schedule_id AND s.generation=delivery.generation);
    IF FOUND THEN
      UPDATE public.tasks SET revision=revision+1 WHERE workspace_id=item.workspace_id AND id=item.id RETURNING * INTO item;
      INSERT INTO public.task_events (workspace_id,task_id,revision,account_id,command,changed_fields)
        VALUES(item.workspace_id,item.id,item.revision,delivery.recipient_id,'spendReminder','["reminders"]');
      UPDATE public.workspace_cursors SET last_cursor=last_cursor+1 WHERE workspace_id=item.workspace_id RETURNING last_cursor INTO STRICT next_cursor;
      INSERT INTO public.sync_changes(workspace_id,cursor,entity_kind,entity_id,visible_to_version_one,payload)
        VALUES(item.workspace_id,next_cursor,'task',item.id,false,jsonb_build_object('kind','task','task',public.notesapp_task_value(item)));
    END IF;
  END IF;
END $function$;
