CREATE OR REPLACE FUNCTION public.start_receipt_resend(token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE delivery public.notification_deliveries%ROWTYPE;
BEGIN
  UPDATE public.notification_deliveries d
  SET state='dispatching',attempt=attempt+1,claim_expiry=clock_timestamp()+interval '60 seconds',
    outcome_reason=NULL,receipt_retry_at=NULL,receipt_retried_at=clock_timestamp()
  FROM public.reminder_schedule s, public.notification_channels c
  WHERE d.claim_token=token AND d.state='claimed' AND d.claim_expiry>clock_timestamp()
    AND d.receipt_retry_at IS NOT NULL AND d.receipt_retried_at IS NULL AND d.received_at IS NULL
    AND (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
    AND s.state='planned' AND s.instant>clock_timestamp()-interval '12 hours'
    AND (c.account_id,c.id,c.revision)=(d.recipient_id,d.channel_id,d.channel_revision)
    AND c.enabled AND c.kind='webpush'
  RETURNING d.* INTO delivery;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.notesapp_start_notification_attempt(delivery);
  RETURN true;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.start_receipt_resend(uuid) TO notesapp_worker;
