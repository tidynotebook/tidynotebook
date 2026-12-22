CREATE OR REPLACE FUNCTION public.record_delivery_result(token uuid, result text, after_seconds integer, reason text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT public.record_delivery_result(token,result,after_seconds,reason,NULL);
$function$;
GRANT EXECUTE ON FUNCTION public.record_delivery_result(uuid, text, integer, text) TO notesapp_worker;
CREATE OR REPLACE FUNCTION public.record_delivery_result(token uuid, result text, after_seconds integer, reason text, http_status integer)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT public.record_delivery_result(token,result,after_seconds,reason,http_status,NULL,false);
$function$;
GRANT EXECUTE ON FUNCTION public.record_delivery_result(uuid, text, integer, text, integer) TO notesapp_worker;
CREATE OR REPLACE FUNCTION public.record_delivery_result(token uuid, result text, after_seconds integer, reason text, http_status integer, failure text, receipt_expected boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE channel public.notification_channels%ROWTYPE; delivery public.notification_deliveries%ROWTYPE;
  expires timestamptz; retry_at timestamptz; resend_at timestamptz; next_state text; disposition text; retry_ceiling integer;
  monitor_receipt boolean := false;
  absolute_reminder public.task_reminders%ROWTYPE;
BEGIN
  IF result NOT IN ('accepted','retry','gone','refused') OR result IS NULL THEN
    RAISE EXCEPTION 'Unknown notification result';
  END IF;
  IF failure IS NOT NULL AND failure NOT IN ('timeout','network') THEN
    RAISE EXCEPTION 'Unknown notification failure';
  END IF;

  IF result='accepted' THEN
    SELECT r.* INTO absolute_reminder FROM public.notification_deliveries d
      JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
      JOIN public.task_reminders r ON (r.workspace_id,r.task_id,r.id)=(s.workspace_id,s.task_id,s.reminder_id)
      WHERE d.claim_token=token AND r.kind='absolute' AND NOT r.spent;
    IF FOUND THEN
      PERFORM pg_advisory_xact_lock(hashtext(absolute_reminder.workspace_id::text)::bigint);
      PERFORM 1 FROM public.tasks t WHERE (t.workspace_id,t.id)=(absolute_reminder.workspace_id,absolute_reminder.task_id) FOR UPDATE;
    END IF;
  END IF;
  SELECT c.* INTO channel FROM public.notification_deliveries d
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE d.claim_token=token FOR UPDATE OF c;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT d.* INTO delivery FROM public.notification_deliveries d
    WHERE d.claim_token=token AND d.claim_expiry>clock_timestamp() AND (d.state='dispatching'
      OR (d.state='claimed' AND d.provider_accepted_at IS NOT NULL)) FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF delivery.state='claimed' THEN
    UPDATE public.notification_deliveries SET state='accepted',
      outcome_reason=CASE WHEN received_at IS NULL THEN 'receipt_resend_not_sent' ELSE 'receipt_confirmed' END,
      receipt_retry_at=CASE WHEN result='retry' AND received_at IS NULL THEN clock_timestamp()+interval '30 seconds' END,
      claim_token=NULL,claim_expiry=NULL WHERE claim_token=token;
    RETURN;
  END IF;

  next_state := result;
  disposition := failure;
  IF delivery.provider_accepted_at IS NOT NULL THEN
    -- A resend cannot undo the first provider acceptance or schedule another resend.
    next_state := 'accepted';
    disposition := CASE WHEN result='accepted' THEN 'receipt_resend_completed' ELSE 'receipt_resend_failed' END;
  ELSIF delivery.received_at IS NOT NULL AND result<>'accepted' THEN
    next_state := 'accepted'; disposition := 'receipt_confirmed';
  ELSIF channel.revision<>delivery.channel_revision AND result<>'accepted' THEN
    next_state := 'cancelled'; disposition := 'channel_changed';
  ELSIF result='retry' THEN
    SELECT s.instant+interval '12 hours' INTO expires FROM public.reminder_schedule s
      WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id AND s.generation=delivery.generation AND s.state='planned';
    retry_ceiling := least(1800,30*(1 << least(6,greatest(0,delivery.attempt-1))));
    retry_at := clock_timestamp()+make_interval(secs =>
      greatest(coalesce(after_seconds,0),retry_ceiling*(0.5+random()*0.5)));
    IF expires IS NULL THEN
      next_state := 'cancelled'; disposition := 'occurrence_changed';
    ELSIF delivery.attempt>=12 THEN
      next_state := 'dead_letter'; disposition := 'attempt_limit';
    ELSIF retry_at>=expires THEN
      next_state := 'dead_letter'; disposition := 'retry_window_expired';
    END IF;
  ELSIF result='refused' THEN
    next_state := 'dead_letter'; disposition := 'provider_refused';
  ELSIF result='gone' THEN
    next_state := 'dead_letter'; disposition := 'channel_gone';
  ELSIF receipt_expected AND delivery.receipt_id IS NOT NULL AND channel.enabled
    AND channel.revision=delivery.channel_revision AND channel.receipt_revision=channel.revision
  THEN
    monitor_receipt := true;
    IF delivery.received_at IS NULL THEN
      SELECT clock_timestamp()+interval '2 minutes' INTO resend_at FROM public.reminder_schedule s
        WHERE (s.workspace_id,s.id,s.generation)=(delivery.workspace_id,delivery.schedule_id,delivery.generation)
          AND s.state='planned' AND s.instant+interval '12 hours'>clock_timestamp()+interval '2 minutes';
    END IF;
  END IF;

  UPDATE public.notification_deliveries d
  SET state=next_state,next_attempt=coalesce(retry_at,next_attempt),
    outcome_reason=disposition,
    finished_at=CASE WHEN next_state<>'retry' THEN coalesce(finished_at,clock_timestamp()) END,
    provider_accepted_at=CASE WHEN result='accepted' AND (http_status IS NOT NULL OR d.received_at IS NULL)
      THEN coalesce(provider_accepted_at,clock_timestamp()) ELSE provider_accepted_at END,
    receipt_monitored=d.receipt_monitored OR monitor_receipt,
    receipt_retry_at=resend_at,claim_token=NULL,claim_expiry=NULL
  WHERE d.claim_token=token;
  PERFORM public.notesapp_finish_notification_attempt(delivery,
    CASE WHEN result='accepted' AND http_status IS NULL AND delivery.received_at IS NOT NULL THEN 'receipt_confirmed' ELSE result END,
    http_status,failure);

  UPDATE public.notification_channels SET last_success=CASE WHEN result='accepted' THEN clock_timestamp() ELSE last_success END,
    failure_count=CASE WHEN result='accepted' THEN 0 ELSE failure_count+1 END,
    enabled=CASE WHEN result='gone' THEN false ELSE enabled END,
    revision=CASE WHEN result='gone' THEN revision+1 ELSE revision END,
    disabled_reason=CASE WHEN result='gone' THEN coalesce(nullif(left(reason,250),''),'This channel is unavailable.') ELSE disabled_reason END
    WHERE account_id=channel.account_id AND id=channel.id AND revision=delivery.channel_revision;

  IF absolute_reminder.id IS NOT NULL THEN
    PERFORM public.notesapp_spend_reminder(absolute_reminder,delivery);
  END IF;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.record_delivery_result(uuid, text, integer, text, integer, text, boolean) TO notesapp_worker;
