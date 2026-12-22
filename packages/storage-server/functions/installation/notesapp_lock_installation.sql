-- The one lock order: the installation lock, then the
-- workspace locks in the order of the workspace identifier, then the account
-- locks in the order of the account identifier. A path takes only the locks
-- it needs. The workspace lock is the one that `transaction.ts` takes, keyed
-- by the workspace identifier. The other two keys carry a prefix, so no key of
-- one kind can meet a key of another.
CREATE OR REPLACE FUNCTION public.notesapp_lock_installation()
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT pg_advisory_xact_lock(hashtext('notesapp:installation')::bigint)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_lock_installation() TO notesapp_app;
