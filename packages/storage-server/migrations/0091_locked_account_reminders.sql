-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_begin_dispatch(token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
    WHERE d.claim_token=token AND d.state='claimed' AND d.claim_expiry>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO schedule FROM public.reminder_schedule s WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id;
  SELECT * INTO pref FROM public.account_preferences p WHERE p.account_id=delivery.recipient_id FOR SHARE SKIP LOCKED;
  IF delivery.provider_accepted_at IS NOT NULL AND delivery.received_at IS NOT NULL THEN
    UPDATE public.notification_deliveries SET state='accepted',claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF item.state <> 'open' OR item.trashed_at IS NOT NULL OR item.assignee_id IS DISTINCT FROM delivery.recipient_id
    OR item.occurrence_id IS DISTINCT FROM schedule.occurrence_id OR schedule.generation <> delivery.generation
    OR schedule.state <> 'planned' OR schedule.recipient_id <> delivery.recipient_id
    OR channel.enabled IS DISTINCT FROM true
    OR channel.revision IS DISTINCT FROM delivery.channel_revision
    OR (channel.kind <> 'webpush' AND
      (SELECT (a.plan_limits ->> 'externalReminders')::boolean FROM public.accounts a
        WHERE a.id = delivery.recipient_id) IS FALSE)
    OR NOT EXISTS (SELECT FROM public.memberships m JOIN public.accounts a ON a.id=m.account_id
      WHERE m.workspace_id=item.workspace_id AND m.account_id=delivery.recipient_id
        AND (m.role='owner' OR public.notesapp_effective_standing(a) <> 'locked'))
    OR EXISTS (SELECT FROM public.workspaces w WHERE w.id=item.workspace_id AND w.deleting_at IS NOT NULL)
  THEN
    UPDATE public.notification_deliveries
    SET state=CASE WHEN provider_accepted_at IS NULL THEN 'cancelled' ELSE 'accepted' END,
      outcome_reason='invalidated',finished_at=coalesce(finished_at,clock_timestamp()),
      claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.instant < clock_timestamp()-interval '12 hours' THEN
    UPDATE public.notification_deliveries
      SET state=CASE WHEN provider_accepted_at IS NULL THEN 'dead_letter' ELSE 'accepted' END,
        outcome_reason='missed_window',finished_at=coalesce(finished_at,clock_timestamp()),
        claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
      WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.preference_version IS DISTINCT FROM pref.task_preference_version THEN
    UPDATE public.notification_deliveries
    SET state=CASE WHEN provider_accepted_at IS NULL THEN 'retry' ELSE 'accepted' END,
      outcome_reason='preferences_pending',next_attempt=now()+interval '30 seconds',
      receipt_retry_at=CASE WHEN provider_accepted_at IS NOT NULL THEN now()+interval '30 seconds' END,
      claim_token=NULL,claim_expiry=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  local_today := (now() AT TIME ZONE pref.time_zone)::date;
  SELECT count(*) INTO badge FROM public.tasks t
    JOIN public.memberships m ON (m.workspace_id,m.account_id)=(t.workspace_id,t.assignee_id)
    JOIN public.accounts a ON a.id=m.account_id
      AND (m.role='owner' OR public.notesapp_effective_standing(a) <> 'locked')
    JOIN public.workspaces w ON w.id=t.workspace_id AND w.deleting_at IS NULL
    WHERE t.assignee_id=delivery.recipient_id AND t.state='open' AND t.trashed_at IS NULL AND t.due_date<=local_today;
  IF delivery.provider_accepted_at IS NULL THEN
    UPDATE public.notification_deliveries SET state='dispatching',attempt=attempt+1,
      claim_expiry=clock_timestamp()+interval '60 seconds',outcome_reason=NULL,
      receipt_id=CASE WHEN channel.kind='webpush' THEN coalesce(receipt_id,gen_random_uuid()) END
    WHERE claim_token=token;
  END IF;
  RETURN jsonb_build_object('kind',channel.kind,'publicConfig',channel.public_config,'sealedConfig',channel.sealed_config,
    'message',jsonb_build_object('title',CASE WHEN channel.show_task_name THEN item.title ELSE 'Reminder' END,
      'body',public.notesapp_deadline_label(item.due_date,item.due_time,pref.time_zone,schedule.instant),
      'url','/w/' || item.workspace_id || '/tasks/' ||
        CASE WHEN item.due_date IS NULL THEN 'inbox' WHEN item.due_date<=local_today THEN 'today' ELSE 'upcoming' END || '/' || item.id,
      'timestamp',floor(extract(epoch from schedule.instant)*1000)::bigint,'tag',
      CASE WHEN channel.kind='webpush' AND NOT delivery.legacy_web_push_tag THEN
        left(translate(encode(sha256(convert_to(delivery.schedule_id::text || '_' ||
          delivery.generation::text || '_' || delivery.channel_id::text,'UTF8')),'base64'),'+/','-_'),32)
      ELSE item.id::text || ':' || item.occurrence_id::text END,
      'priority',item.priority,'badge',badge));
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_begin_dispatch(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 92; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
