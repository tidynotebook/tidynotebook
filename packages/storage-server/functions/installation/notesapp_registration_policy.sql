-- The registration policy of the installation.
CREATE OR REPLACE FUNCTION public.notesapp_registration_policy()
 RETURNS public.registration_policy
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT s.registration_policy FROM public.installation_settings s
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_registration_policy() TO notesapp_app;
