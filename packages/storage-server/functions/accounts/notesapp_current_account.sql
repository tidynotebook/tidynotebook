-- The identity of the current transaction. `set_config(..., true)` makes the
-- setting transaction local, so it disappears at commit or rollback and cannot
-- leak to the next user of a pooled connection. An unset value means anonymous.
CREATE OR REPLACE FUNCTION public.notesapp_current_account()
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT nullif(current_setting('notesapp.account_id', true), '')::uuid
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_current_account() TO notesapp_app;
