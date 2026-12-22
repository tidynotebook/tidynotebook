CREATE OR REPLACE FUNCTION public.notesapp_schedule_task_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.notesapp_compute_task_schedule(NEW.workspace_id,NEW.task_id,NOT (NEW.changed_fields ? 'due'));
  RETURN NULL;
END $function$;
