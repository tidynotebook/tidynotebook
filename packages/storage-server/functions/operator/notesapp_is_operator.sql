-- Whether the transaction runs for an operator command. The command sets the
-- setting and no account identity. This is a guard against a mistake of the
-- application, not against a holder of the runtime credential: an operator
-- command holds the same credential as the server.
CREATE OR REPLACE FUNCTION public.notesapp_is_operator()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT current_setting('notesapp.operator', true) = 'on'
			AND public.notesapp_current_account() IS NULL
	$function$;
