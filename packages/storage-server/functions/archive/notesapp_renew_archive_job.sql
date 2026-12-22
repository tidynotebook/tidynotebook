CREATE OR REPLACE FUNCTION public.notesapp_renew_archive_job(p_id uuid, p_ttl_ms integer)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH renewed AS (
    UPDATE public.archive_jobs SET expires_at = clock_timestamp() + p_ttl_ms * interval '1 millisecond'
      WHERE id = p_id RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM renewed)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_renew_archive_job(uuid, integer) TO notesapp_app;
