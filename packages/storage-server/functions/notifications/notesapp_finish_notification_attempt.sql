CREATE OR REPLACE FUNCTION public.notesapp_finish_notification_attempt(delivery public.notification_deliveries, result text, http_status integer, failure text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  UPDATE public.notification_attempts a
  SET finished_at=clock_timestamp(),status_code=http_status,outcome=result,failure_kind=failure
  WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
    (delivery.workspace_id,delivery.schedule_id,delivery.generation,delivery.channel_id,delivery.attempt)
    AND a.finished_at IS NULL;
EXCEPTION WHEN query_canceled OR OTHERS THEN
  PERFORM public.notesapp_count_notification_diagnostics_failure();
END;
$function$;
