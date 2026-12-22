CREATE OR REPLACE FUNCTION public.notesapp_release_archive_job(p_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  DELETE FROM public.archive_jobs WHERE id = p_id
    AND pg_try_advisory_xact_lock(hashtextextended('notesapp:task-archive:' || p_id::text, 0))
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_release_archive_job(uuid) TO notesapp_app;
