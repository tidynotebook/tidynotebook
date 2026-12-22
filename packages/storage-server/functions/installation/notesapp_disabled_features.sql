-- The switches of an operator that turn a feature off while the server runs.
-- Each key of the column is a feature that is off, with the reason and the
-- time. The database cannot turn a feature on that the environment does not
-- permit, because no key means that the environment decides.
CREATE OR REPLACE FUNCTION public.notesapp_disabled_features()
 RETURNS TABLE(feature text, reason text, disabled_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT entry.key, entry.value->>'reason', (entry.value->>'at')::timestamptz
    FROM public.installation_settings s, jsonb_each(s.disabled_features) entry
    WHERE s.id ORDER BY entry.key
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_disabled_features() TO notesapp_app;
