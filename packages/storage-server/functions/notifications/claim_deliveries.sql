CREATE OR REPLACE FUNCTION public.claim_deliveries()
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT public.claim_deliveries(ARRAY['ntfy','webpush']);
$function$;
GRANT EXECUTE ON FUNCTION public.claim_deliveries() TO notesapp_worker;
CREATE OR REPLACE FUNCTION public.claim_deliveries(kinds text[])
 RETURNS uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT public.claim_deliveries(kinds,false);
$function$;
GRANT EXECUTE ON FUNCTION public.claim_deliveries(text[]) TO notesapp_worker;
CREATE OR REPLACE FUNCTION public.claim_deliveries(kinds text[], allow_receipt_resends boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE delivery public.notification_deliveries%ROWTYPE; token uuid := gen_random_uuid();
BEGIN
  SELECT d.* INTO delivery
  FROM public.notification_deliveries d
  JOIN public.reminder_schedule s ON (s.workspace_id,s.id,s.generation)=(d.workspace_id,d.schedule_id,d.generation)
  JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
  WHERE c.kind=ANY(kinds) AND s.state='planned' AND s.instant>now()-interval '12 hours'
    AND ((d.provider_accepted_at IS NULL AND (d.attempt<12 OR d.received_at IS NOT NULL) AND (
      (d.state IN ('pending','retry') AND d.next_attempt<=now()) OR
      (d.state IN ('claimed','dispatching') AND d.claim_expiry<=now()))) OR
      (allow_receipt_resends AND d.receipt_retry_at<=now() AND d.received_at IS NULL AND d.receipt_retried_at IS NULL AND
        (d.state='accepted' OR (d.state='claimed' AND d.claim_expiry<=now()))))
  ORDER BY coalesce(d.receipt_retry_at,d.next_attempt),d.workspace_id,d.schedule_id,d.generation,d.channel_id
  LIMIT 1 FOR UPDATE OF d SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF delivery.state='dispatching' THEN
    PERFORM public.notesapp_finish_notification_attempt(delivery,'uncertain',NULL,'lease_expired');
  END IF;
  UPDATE public.notification_deliveries d
  SET state='claimed',claim_token=token,claim_expiry=clock_timestamp()+interval '60 seconds'
  WHERE (d.workspace_id,d.schedule_id,d.generation,d.channel_id)=
    (delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id);
  RETURN token;
END;
$function$;
GRANT EXECUTE ON FUNCTION public.claim_deliveries(text[], boolean) TO notesapp_worker;
