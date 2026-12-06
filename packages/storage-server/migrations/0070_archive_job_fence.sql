CREATE FUNCTION public.notesapp_hold_archive_job(p_id uuid, p_account_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  expiry timestamptz;
BEGIN
  -- A renewal changes only the expiry. It can proceed while this transaction
  -- holds the key, but a new reservation must wait to delete this generation.
  SELECT expires_at INTO expiry FROM public.archive_jobs
    WHERE id = p_id AND account_id = p_account_id FOR KEY SHARE;
  RETURN FOUND AND expiry > clock_timestamp();
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_hold_archive_job(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_hold_archive_job(uuid, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 71; $$;
