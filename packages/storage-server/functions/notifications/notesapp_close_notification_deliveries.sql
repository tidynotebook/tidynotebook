CREATE OR REPLACE FUNCTION public.notesapp_close_notification_deliveries()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE candidate record; delivery public.notification_deliveries%ROWTYPE; disposition text;
BEGIN
  FOR candidate IN
    SELECT d AS delivery, CASE WHEN d.received_at IS NOT NULL THEN 'receipt_confirmed'
      WHEN d.provider_accepted_at IS NOT NULL AND d.receipt_retried_at IS NOT NULL THEN 'receipt_resend_uncertain'
      WHEN s.generation<>d.generation OR s.state='cancelled' THEN 'occurrence_changed'
      WHEN s.instant <= now()-interval '12 hours' THEN 'missed_window' ELSE 'attempt_limit' END AS disposition
    FROM public.notification_deliveries d
    JOIN public.reminder_schedule s ON (s.workspace_id,s.id)=(d.workspace_id,d.schedule_id)
    WHERE (d.state IN ('pending','retry') OR (d.state='accepted' AND d.receipt_retry_at IS NOT NULL) OR
      (d.state IN ('claimed','dispatching') AND d.claim_expiry<=now()))
      AND (s.generation<>d.generation OR s.state='cancelled' OR
        s.instant<=now()-interval '12 hours' OR
        (d.provider_accepted_at IS NULL AND d.attempt>=12 AND d.received_at IS NULL) OR
        (d.provider_accepted_at IS NOT NULL AND d.receipt_retry_at IS NULL))
    ORDER BY d.next_attempt,d.workspace_id,d.schedule_id,d.generation,d.channel_id
    LIMIT 64 FOR UPDATE OF d SKIP LOCKED
  LOOP
    delivery := candidate.delivery;
    disposition := candidate.disposition;
    UPDATE public.notification_deliveries d
    SET state=CASE WHEN provider_accepted_at IS NOT NULL OR received_at IS NOT NULL THEN 'accepted'
      WHEN disposition='occurrence_changed' THEN 'cancelled' ELSE 'dead_letter' END,
      outcome_reason=disposition,finished_at=coalesce(finished_at,clock_timestamp()),
      claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE (d.workspace_id,d.schedule_id,d.generation,d.channel_id)=
      (delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id);
    IF delivery.state='dispatching' THEN
      PERFORM public.notesapp_finish_notification_attempt(delivery,'uncertain',NULL,'lease_expired');
    END IF;
  END LOOP;
END;
$function$;
