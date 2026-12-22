CREATE OR REPLACE FUNCTION public.notesapp_unlock_task_archive_job(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT pg_advisory_unlock_shared(hashtextextended('notesapp:task-archive:' || p_id::text, 0))
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_unlock_task_archive_job(uuid) TO notesapp_app;
