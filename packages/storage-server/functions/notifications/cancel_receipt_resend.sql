CREATE OR REPLACE FUNCTION public.cancel_receipt_resend(token uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  WITH cancelled AS (
    UPDATE public.notification_deliveries
    SET state='accepted',attempt=attempt-1,
      outcome_reason=CASE WHEN received_at IS NULL THEN 'receipt_resend_not_sent' ELSE 'receipt_confirmed' END,
      receipt_retry_at=CASE WHEN received_at IS NULL THEN clock_timestamp()+interval '30 seconds' END,
      receipt_retried_at=NULL,claim_token=NULL,claim_expiry=NULL
    WHERE claim_token=token AND state='dispatching' AND receipt_retried_at IS NOT NULL
    RETURNING workspace_id,schedule_id,generation,channel_id,attempt+1 AS cancelled_attempt
  )
  DELETE FROM public.notification_attempts a USING cancelled d
    WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
      (d.workspace_id,d.schedule_id,d.generation,d.channel_id,d.cancelled_attempt)
      AND a.receipt_retry AND a.finished_at IS NULL;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.cancel_receipt_resend(uuid) TO notesapp_worker;
