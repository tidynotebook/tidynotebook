-- How many accounts are enabled administrators. The count reads no personal
-- fact, so every account may ask it.
CREATE OR REPLACE FUNCTION public.notesapp_enabled_administrators()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT count(*)::integer FROM public.accounts a
		WHERE a.installation_role = 'administrator'
			AND a.state = 'enabled'
			AND a.removed_at IS NULL
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_enabled_administrators() TO notesapp_app;
