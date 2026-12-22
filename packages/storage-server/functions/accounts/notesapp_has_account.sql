-- Whether this installation already has an account. The setup path refuses to
-- run a second time on the strength of this answer.
CREATE OR REPLACE FUNCTION public.notesapp_has_account()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT EXISTS (SELECT 1 FROM public.account_identities)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_has_account() TO notesapp_app;
