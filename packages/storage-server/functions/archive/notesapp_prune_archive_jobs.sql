CREATE OR REPLACE FUNCTION public.notesapp_prune_archive_jobs()
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  DELETE FROM public.archive_jobs AS jobs USING (
    SELECT id FROM public.archive_jobs
      WHERE expires_at <= clock_timestamp() FOR UPDATE SKIP LOCKED
  ) AS expired
  WHERE jobs.id = expired.id
    AND pg_try_advisory_xact_lock(hashtextextended('notesapp:task-archive:' || expired.id::text, 0))
$function$;
