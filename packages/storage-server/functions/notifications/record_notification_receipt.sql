CREATE OR REPLACE FUNCTION public.record_notification_receipt(receipt uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE delivery public.notification_deliveries%ROWTYPE; absolute_reminder public.task_reminders%ROWTYPE;
BEGIN
  -- Keep the sender's lock order: absolute reminder task, channel, then delivery.
  SELECT r.* INTO absolute_reminder FROM public.notification_deliveries d
  JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
  JOIN public.task_reminders r ON (r.workspace_id,r.task_id,r.id)=(s.workspace_id,s.task_id,s.reminder_id)
  WHERE d.receipt_id=receipt AND d.received_at IS NULL AND s.state='planned'
    AND s.instant>now()-interval '24 hours' AND r.kind='absolute' AND NOT r.spent;
  IF FOUND THEN
    PERFORM pg_advisory_xact_lock(hashtext(absolute_reminder.workspace_id::text)::bigint);
    PERFORM 1 FROM public.tasks t WHERE (t.workspace_id,t.id)=(absolute_reminder.workspace_id,absolute_reminder.task_id) FOR UPDATE;
  END IF;

  PERFORM 1 FROM public.notification_channels c
  JOIN public.notification_deliveries d ON (d.recipient_id,d.channel_id)=(c.account_id,c.id)
  WHERE d.receipt_id=receipt AND d.received_at IS NULL FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE public.notification_deliveries d SET received_at=clock_timestamp(),receipt_retry_at=NULL,
    state=CASE WHEN d.state IN ('dead_letter','retry','claimed') THEN 'accepted' ELSE d.state END,
    outcome_reason=CASE WHEN d.state IN ('dead_letter','retry','claimed') THEN 'receipt_confirmed' ELSE d.outcome_reason END,
    finished_at=CASE WHEN d.state IN ('dead_letter','retry','claimed') THEN clock_timestamp() ELSE d.finished_at END,
    claim_token=CASE WHEN d.state='claimed' THEN NULL ELSE d.claim_token END,
    claim_expiry=CASE WHEN d.state='claimed' THEN NULL ELSE d.claim_expiry END
  FROM public.reminder_schedule s
  WHERE (d.workspace_id,d.schedule_id,d.generation)=(s.workspace_id,s.id,s.generation)
    AND d.receipt_id=receipt AND d.received_at IS NULL AND s.instant>now()-interval '24 hours'
  RETURNING d.* INTO delivery;
  IF NOT FOUND THEN RETURN; END IF;
  UPDATE public.notification_channels c SET receipt_revision=delivery.channel_revision
  WHERE (c.account_id,c.id,c.revision)=(delivery.recipient_id,delivery.channel_id,delivery.channel_revision) AND c.enabled
    AND c.receipt_revision IS DISTINCT FROM delivery.channel_revision;
  IF absolute_reminder.id IS NOT NULL THEN
    PERFORM public.notesapp_spend_reminder(absolute_reminder,delivery);
  END IF;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.record_notification_receipt(uuid) TO notesapp_worker;
