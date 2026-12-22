CREATE OR REPLACE FUNCTION public.notesapp_count_notification_diagnostics_failure()
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  PERFORM nextval('public.notification_diagnostics_failures');
EXCEPTION WHEN query_canceled OR OTHERS THEN
  NULL;
END;
$function$;
