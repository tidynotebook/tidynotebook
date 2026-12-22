CREATE OR REPLACE FUNCTION public.notesapp_claim_archive_retirement_delete(p_key text, p_observed_at timestamp with time zone, p_now timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  -- A claimed retirement cannot be reopened, even if the process loses the delete result.
  WITH claimed AS (
    UPDATE public.archive_import_deletes d
      SET retirement_delete_started = true, due_at = greatest(p_now, clock_timestamp()) + interval '1 hour'
      WHERE d.object_key = p_key AND d.action = 'session' AND d.retirement_observed_at = p_observed_at
        AND d.due_at <= p_now
      RETURNING d.object_key
  ), sealed AS (
    UPDATE public.archive_import_deletes d SET retirement_delete_started = true
      FROM claimed c WHERE d.object_key = c.object_key AND d.action <> 'session'
        AND d.retirement_observed_at = p_observed_at
  )
  SELECT EXISTS (SELECT 1 FROM claimed)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_claim_archive_retirement_delete(text, timestamp with time zone, timestamp with time zone) TO notesapp_app;
