CREATE OR REPLACE FUNCTION public.notesapp_plan_due_schedules()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE scheduled public.reminder_schedule%ROWTYPE; processed integer := 0; planned boolean;
BEGIN
  FOR scheduled IN SELECT s.* FROM public.reminder_schedule s JOIN public.account_preferences p
    ON p.account_id=s.recipient_id AND p.task_preference_version=s.preference_version
    WHERE s.state='pending' AND s.instant<=now() ORDER BY s.instant,s.id LIMIT 64 FOR UPDATE OF s SKIP LOCKED FOR SHARE OF p SKIP LOCKED
  LOOP
    IF scheduled.instant < now()-interval '12 hours' THEN
      UPDATE public.reminder_schedule SET state='stale',outcome_reason='missed_window',finished_at=now() WHERE workspace_id=scheduled.workspace_id AND id=scheduled.id;
    ELSE
      INSERT INTO public.notification_deliveries AS delivery
        (workspace_id,schedule_id,generation,channel_id,recipient_id,channel_revision,state,next_attempt)
      SELECT scheduled.workspace_id,scheduled.id,scheduled.generation,c.id,c.account_id,c.revision,'pending',scheduled.instant
        FROM public.notification_channels c JOIN public.accounts a ON a.id=c.account_id
        WHERE c.account_id=scheduled.recipient_id AND c.enabled
          AND (c.kind='webpush' OR (a.plan_limits->>'externalReminders')::boolean IS DISTINCT FROM false)
      ON CONFLICT (workspace_id,schedule_id,generation,channel_id) DO UPDATE SET
        state='pending', next_attempt=excluded.next_attempt, channel_revision=excluded.channel_revision,
        outcome_reason=NULL,finished_at=NULL
        WHERE delivery.state='cancelled' AND delivery.attempt=0;
      SELECT EXISTS(SELECT FROM public.notification_deliveries d
        WHERE (d.workspace_id,d.schedule_id,d.generation)=(scheduled.workspace_id,scheduled.id,scheduled.generation))
        INTO planned;
      UPDATE public.reminder_schedule SET state=CASE WHEN planned THEN 'planned' ELSE 'stale' END,
        outcome_reason=CASE WHEN NOT planned THEN 'no_eligible_channels' END,
        finished_at=CASE WHEN NOT planned THEN now() END
      WHERE workspace_id=scheduled.workspace_id AND id=scheduled.id;
    END IF;
    processed := processed+1;
  END LOOP;
  RETURN processed;
END $function$;
