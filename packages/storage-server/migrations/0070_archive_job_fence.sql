CREATE FUNCTION public.notesapp_hold_archive_job(p_id uuid, p_account_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.archive_jobs
    WHERE id = p_id AND account_id = p_account_id FOR SHARE;
  RETURN FOUND;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_hold_archive_job(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_hold_archive_job(uuid, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_reserve_archive_job(
  p_id uuid,
  p_account_id uuid,
  p_ttl_ms integer,
  p_account_limit integer,
  p_installation_limit integer,
  p_disk_bytes bigint)
RETURNS TABLE (state text, other_disk_bytes bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  DELETE FROM public.archive_jobs AS jobs USING (
    SELECT id FROM public.archive_jobs
      WHERE expires_at <= clock_timestamp() FOR UPDATE SKIP LOCKED
  ) AS expired WHERE jobs.id = expired.id;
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_renew_archive_job(p_id uuid, p_ttl_ms integer)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH renewed AS (
    UPDATE public.archive_jobs SET expires_at = clock_timestamp() + p_ttl_ms * interval '1 millisecond'
      WHERE id = p_id RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM renewed)
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 71; $$;
