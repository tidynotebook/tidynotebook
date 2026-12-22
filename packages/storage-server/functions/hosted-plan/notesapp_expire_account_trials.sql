CREATE OR REPLACE FUNCTION public.notesapp_expire_account_trials()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT cardinality(public.notesapp_expire_account_trials_listed());
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_expire_account_trials() TO notesapp_app;
