-- Two reminders of one task can resolve to the same instant, for example an
-- automatic reminder at the due time and a relative reminder of 0 minutes.
-- Keep one reminder for each instant, so a device gets one push: a planned
-- schedule first, because its push can already be out, then an absolute
-- reminder, because a send spends it.
CREATE OR REPLACE FUNCTION public.notesapp_compute_task_schedule(space uuid, task_key uuid, keep_planned boolean)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT public.notesapp_compute_task_schedule(space,task_key,keep_planned,now());
$function$;
CREATE OR REPLACE FUNCTION public.notesapp_compute_task_schedule(space uuid, task_key uuid, keep_planned boolean, requested_at timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE item public.tasks%ROWTYPE; pref public.account_preferences%ROWTYPE;
BEGIN
  SELECT * INTO item FROM public.tasks WHERE workspace_id=space AND id=task_key FOR SHARE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO pref FROM public.account_preferences WHERE account_id=item.assignee_id;
  WITH candidates AS MATERIALIZED (
    SELECT r.id, r.kind, coalesce(previous.state='planned',false) AS planned,
      CASE WHEN previous.state IN ('planned','stale') AND previous.recipient_id=item.assignee_id AND (keep_planned OR r.kind='absolute') THEN previous.instant
      WHEN r.kind='absolute' THEN public.notesapp_reminder_instant(r.local_date,r.local_time,pref.time_zone)
      ELSE public.notesapp_reminder_instant(item.due_date,item.due_time,pref.time_zone) -
        make_interval(mins => CASE WHEN r.kind='automatic' THEN pref.automatic_reminder_minutes ELSE r.minutes END) END AS instant
    FROM public.task_reminders r
    LEFT JOIN public.reminder_schedule previous ON (previous.workspace_id,previous.task_id,previous.reminder_id,previous.occurrence_id)=(space,task_key,r.id,item.occurrence_id)
    WHERE r.workspace_id=space AND r.task_id=task_key AND pref.time_zone IS NOT NULL
      AND item.state='open' AND item.trashed_at IS NULL
      AND (NOT r.spent OR (previous.state='planned' AND previous.recipient_id=item.assignee_id))
      AND (r.kind <> 'absolute' OR r.occurrence_id=item.occurrence_id)
      AND EXISTS (SELECT FROM public.memberships m WHERE m.workspace_id=space AND m.account_id=item.assignee_id)
  ), desired AS MATERIALIZED (
    SELECT DISTINCT ON (c.instant) c.id, c.instant FROM candidates c WHERE c.instant IS NOT NULL
    ORDER BY c.instant, c.planned DESC, c.kind='absolute' DESC, c.id
  ), cancel_schedule AS (
    UPDATE public.reminder_schedule s SET state='cancelled', outcome_reason='occurrence_changed', finished_at=now()
    WHERE s.workspace_id=space AND s.task_id=task_key AND s.state IN ('pending','planned')
      AND (s.occurrence_id <> item.occurrence_id OR NOT EXISTS (SELECT FROM desired d WHERE d.id=s.reminder_id))
  )
  INSERT INTO public.reminder_schedule AS s (workspace_id,id,task_id,reminder_id,occurrence_id,recipient_id,instant,generation,preference_version,state,outcome_reason,finished_at)
    SELECT space,gen_random_uuid(),task_key,d.id,item.occurrence_id,item.assignee_id,d.instant,1,pref.task_preference_version,
      CASE WHEN d.instant < requested_at-interval '5 minutes' THEN 'stale' ELSE 'pending' END,
      CASE WHEN d.instant < requested_at-interval '5 minutes' THEN 'past_at_schedule' END,
      CASE WHEN d.instant < requested_at-interval '5 minutes' THEN now() END
    FROM desired d
  ON CONFLICT (workspace_id,task_id,reminder_id,occurrence_id) DO UPDATE SET
    preference_version=excluded.preference_version, recipient_id=excluded.recipient_id,
    instant=excluded.instant,
    generation=s.generation + CASE WHEN s.recipient_id <> excluded.recipient_id OR
      s.instant <> excluded.instant THEN 1 ELSE 0 END,
    outcome_reason=CASE WHEN s.recipient_id <> excluded.recipient_id OR s.instant <> excluded.instant
      OR (s.state='cancelled' AND (excluded.state='stale' OR excluded.instant>now())) THEN excluded.outcome_reason
      ELSE s.outcome_reason END,
    finished_at=CASE WHEN s.recipient_id <> excluded.recipient_id OR s.instant <> excluded.instant
      OR (s.state='cancelled' AND (excluded.state='stale' OR excluded.instant>now())) THEN excluded.finished_at
      ELSE s.finished_at END,
    state=CASE WHEN s.recipient_id <> excluded.recipient_id OR s.instant <> excluded.instant THEN excluded.state
      WHEN s.state='cancelled' AND excluded.state='stale' THEN 'stale'
      WHEN s.state='cancelled' AND excluded.instant <= now() THEN 'cancelled'
      WHEN s.state='cancelled' THEN 'pending' ELSE s.state END;
  UPDATE public.notification_deliveries d
    SET state=CASE WHEN d.provider_accepted_at IS NULL THEN 'cancelled' ELSE 'accepted' END,
      outcome_reason='occurrence_changed',finished_at=coalesce(d.finished_at,now()),
      claim_expiry=NULL,claim_token=NULL,receipt_retry_at=NULL
    FROM public.reminder_schedule s WHERE s.workspace_id=space AND s.task_id=task_key AND
      d.workspace_id=space AND d.schedule_id=s.id AND (s.state='cancelled' OR d.generation<>s.generation)
      AND (d.state IN ('pending','claimed','retry') OR (d.state='accepted' AND d.receipt_retry_at IS NOT NULL));
END $function$;
