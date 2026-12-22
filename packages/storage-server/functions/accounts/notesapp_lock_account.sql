CREATE OR REPLACE FUNCTION public.notesapp_lock_account(p_account_id uuid)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT pg_advisory_xact_lock(
			hashtext('notesapp:account:' || p_account_id::text)::bigint)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_lock_account(uuid) TO notesapp_auth;
