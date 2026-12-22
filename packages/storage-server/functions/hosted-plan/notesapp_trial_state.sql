CREATE OR REPLACE FUNCTION public.notesapp_trial_state(a public.accounts)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT CASE WHEN a.trial_ends_at IS NULL THEN 'none'
 WHEN a.trial_ended_at IS NOT NULL THEN 'ended'
 WHEN a.trial_ends_at <= statement_timestamp() THEN 'expired' ELSE 'active' END;
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_trial_state(public.accounts) TO notesapp_app;
