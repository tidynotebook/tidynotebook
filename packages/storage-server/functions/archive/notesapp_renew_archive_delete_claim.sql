CREATE OR REPLACE FUNCTION public.notesapp_renew_archive_delete_claim(p_key text, p_owner uuid, p_ttl integer)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH claimed AS (
    UPDATE public.archive_delete_claims SET expires_at = clock_timestamp() + p_ttl * interval '1 millisecond'
    WHERE object_key = p_key AND owner = p_owner AND expires_at > clock_timestamp()
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM claimed)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_renew_archive_delete_claim(text, uuid, integer) TO notesapp_app;
