CREATE OR REPLACE FUNCTION public.notesapp_acquire_archive_delete_claim(p_key text, p_owner uuid, p_ttl integer)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH claimed AS (
    INSERT INTO public.archive_delete_claims AS current_claim (object_key, owner, expires_at)
    VALUES (p_key, p_owner, clock_timestamp() + p_ttl * interval '1 millisecond')
    ON CONFLICT (object_key) DO UPDATE SET
      owner = excluded.owner, expires_at = clock_timestamp() + p_ttl * interval '1 millisecond'
    WHERE current_claim.expires_at <= clock_timestamp()
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM claimed)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_acquire_archive_delete_claim(text, uuid, integer) TO notesapp_app;
