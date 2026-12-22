CREATE OR REPLACE FUNCTION public.begin_dispatch(token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE dispatch jsonb; delivery public.notification_deliveries%ROWTYPE;
BEGIN
  dispatch := public.notesapp_begin_dispatch(token);
  IF dispatch IS NULL THEN RETURN NULL; END IF;
  SELECT d.* INTO STRICT delivery FROM public.notification_deliveries d WHERE d.claim_token=token;
  IF delivery.state='dispatching' THEN
    PERFORM public.notesapp_start_notification_attempt(delivery);
  END IF;
  RETURN dispatch || jsonb_build_object('deliveryId',
    delivery.schedule_id::text || '_' || delivery.generation::text || '_' || delivery.channel_id::text,
    'receiptId',delivery.receipt_id,'received',delivery.received_at IS NOT NULL,
    'receiptResend',delivery.provider_accepted_at IS NOT NULL);
END;
$function$;
GRANT EXECUTE ON FUNCTION public.begin_dispatch(uuid) TO notesapp_worker;
