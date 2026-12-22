CREATE OR REPLACE FUNCTION public.notesapp_start_notification_attempt(delivery public.notification_deliveries)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  INSERT INTO public.notification_attempts
    (workspace_id,schedule_id,generation,channel_id,attempt,scheduled_at,started_at,receipt_retry)
  SELECT delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id,delivery.attempt,
    s.instant,clock_timestamp(),delivery.receipt_retried_at IS NOT NULL
    FROM public.reminder_schedule s WHERE (s.workspace_id,s.id,s.generation)=(delivery.workspace_id,delivery.schedule_id,delivery.generation);
EXCEPTION WHEN query_canceled OR OTHERS THEN
  PERFORM public.notesapp_count_notification_diagnostics_failure();
END;
$function$;
