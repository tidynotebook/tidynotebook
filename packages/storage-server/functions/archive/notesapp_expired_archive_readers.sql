CREATE OR REPLACE FUNCTION public.notesapp_expired_archive_readers()
 RETURNS TABLE(id uuid, pid integer)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT j.id, l.pid FROM public.archive_jobs j
  JOIN pg_locks l ON l.locktype = 'advisory' AND l.mode = 'ShareLock' AND l.granted
    AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
    AND l.objsubid = 1
    AND (l.classid::bigint << 32 | l.objid::bigint) = hashtextextended('notesapp:task-archive:' || j.id::text, 0)
  WHERE j.expires_at <= clock_timestamp()
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_expired_archive_readers() TO notesapp_app;
