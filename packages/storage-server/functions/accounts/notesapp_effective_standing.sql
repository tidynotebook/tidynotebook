CREATE OR REPLACE FUNCTION public.notesapp_effective_standing(a public.accounts)
 RETURNS public.account_standing
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT CASE WHEN a.installation_role <> 'administrator'
   AND a.trial_ends_at IS NOT NULL AND a.trial_ended_at IS NULL
   AND public.notesapp_scheduled_access_enabled()
   AND a.trial_ends_at <= statement_timestamp()
 THEN 'locked'::public.account_standing ELSE a.standing END;
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_effective_standing(public.accounts) TO notesapp_app;
