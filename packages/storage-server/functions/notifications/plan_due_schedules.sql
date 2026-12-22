CREATE OR REPLACE FUNCTION public.plan_due_schedules()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  BEGIN
    WITH expired AS (
      SELECT a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt
      FROM public.notification_attempts a
      WHERE a.started_at<now()-interval '168 hours'
      ORDER BY a.started_at LIMIT 256 FOR UPDATE SKIP LOCKED
    )
    DELETE FROM public.notification_attempts a USING expired e
    WHERE (a.workspace_id,a.schedule_id,a.generation,a.channel_id,a.attempt)=
      (e.workspace_id,e.schedule_id,e.generation,e.channel_id,e.attempt);
  EXCEPTION WHEN query_canceled OR OTHERS THEN
    PERFORM public.notesapp_count_notification_diagnostics_failure();
  END;
  PERFORM public.notesapp_close_notification_deliveries();
  RETURN public.notesapp_plan_due_schedules();
END;
$function$;
GRANT EXECUTE ON FUNCTION public.plan_due_schedules() TO notesapp_worker;
