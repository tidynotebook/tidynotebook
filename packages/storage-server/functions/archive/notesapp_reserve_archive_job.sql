CREATE OR REPLACE FUNCTION public.notesapp_reserve_archive_job(p_id uuid, p_account_id uuid, p_ttl_ms integer, p_account_limit integer, p_installation_limit integer, p_disk_bytes bigint)
 RETURNS TABLE(state text, other_disk_bytes bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  PERFORM public.notesapp_prune_archive_jobs();
  IF (SELECT count(*) FROM public.archive_jobs
      WHERE account_id = p_account_id) >= p_account_limit THEN
    RETURN QUERY SELECT 'account'::text, 0::bigint;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.archive_jobs) >= p_installation_limit THEN
    RETURN QUERY SELECT 'installation'::text, 0::bigint;
    RETURN;
  END IF;
  RETURN QUERY SELECT 'reserved'::text, coalesce(sum(jobs.disk_bytes), 0)::bigint
    FROM public.archive_jobs AS jobs;
  INSERT INTO public.archive_jobs (id, account_id, expires_at, disk_bytes)
    VALUES (p_id, p_account_id, clock_timestamp() + p_ttl_ms * interval '1 millisecond', p_disk_bytes);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_reserve_archive_job(uuid, uuid, integer, integer, integer, bigint) TO notesapp_app;
