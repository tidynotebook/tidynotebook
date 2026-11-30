CREATE OR REPLACE FUNCTION public.begin_dispatch(token uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE item public.tasks%ROWTYPE; delivery public.notification_deliveries%ROWTYPE;
  schedule public.reminder_schedule%ROWTYPE; channel public.notification_channels%ROWTYPE;
  pref public.account_preferences%ROWTYPE; badge integer; local_today date;
BEGIN
  SELECT t.* INTO item FROM public.notification_deliveries d
    JOIN public.reminder_schedule s ON (s.workspace_id,s.id)=(d.workspace_id,d.schedule_id)
    JOIN public.tasks t ON (t.workspace_id,t.id)=(s.workspace_id,s.task_id)
    WHERE d.claim_token=token FOR SHARE OF t;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT c.* INTO channel FROM public.notification_deliveries d
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE d.claim_token=token FOR SHARE OF c;
  SELECT d.* INTO delivery FROM public.notification_deliveries d
    WHERE d.claim_token=token AND d.state='claimed' AND d.claim_expiry>now() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO schedule FROM public.reminder_schedule s WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id;
  SELECT * INTO pref FROM public.account_preferences p WHERE p.account_id=delivery.recipient_id FOR SHARE SKIP LOCKED;
  IF item.state <> 'open' OR item.trashed_at IS NOT NULL OR item.assignee_id IS DISTINCT FROM delivery.recipient_id
    OR item.occurrence_id IS DISTINCT FROM schedule.occurrence_id OR schedule.generation <> delivery.generation
    OR schedule.state <> 'planned' OR schedule.recipient_id <> delivery.recipient_id
    OR schedule.instant < now()-interval '12 hours' OR channel.enabled IS DISTINCT FROM true
    OR channel.revision IS DISTINCT FROM delivery.channel_revision
    OR NOT EXISTS (SELECT FROM public.memberships m WHERE m.workspace_id=item.workspace_id AND m.account_id=delivery.recipient_id)
  THEN
    UPDATE public.notification_deliveries SET state='cancelled',claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.preference_version IS DISTINCT FROM pref.task_preference_version THEN
    UPDATE public.notification_deliveries SET state='retry',next_attempt=now()+interval '30 seconds',claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
    RETURN NULL;
  END IF;
  local_today := (now() AT TIME ZONE pref.time_zone)::date;
  SELECT count(*) INTO badge FROM public.tasks t
    JOIN public.memberships m ON (m.workspace_id,m.account_id)=(t.workspace_id,t.assignee_id)
    WHERE t.assignee_id=delivery.recipient_id AND t.state='open' AND t.trashed_at IS NULL AND t.due_date<=local_today;
  UPDATE public.notification_deliveries SET state='dispatching',attempt=attempt+1 WHERE claim_token=token;
  RETURN jsonb_build_object('kind',channel.kind,'publicConfig',channel.public_config,'sealedConfig',channel.sealed_config,
    'message',jsonb_build_object('title',CASE WHEN channel.show_task_name THEN item.title ELSE 'Reminder' END,
      'body',public.notesapp_deadline_label(item.due_date,item.due_time,pref.time_zone,schedule.instant),
      'url','/w/' || item.workspace_id || '/tasks/' ||
        CASE WHEN item.due_date IS NULL THEN 'inbox' WHEN item.due_date<=local_today THEN 'today' ELSE 'upcoming' END || '/' || item.id,
      'timestamp',floor(extract(epoch from schedule.instant)*1000)::bigint,'tag',item.id::text || ':' || item.occurrence_id::text,'priority',item.priority,'badge',badge));
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 53; $$;
