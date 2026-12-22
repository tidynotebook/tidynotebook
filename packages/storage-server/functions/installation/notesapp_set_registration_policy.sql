-- Changes the registration policy, for an administrator. The use case checks
-- the preconditions of open registration first.
CREATE OR REPLACE FUNCTION public.notesapp_set_registration_policy(p_policy public.registration_policy)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_lock_installation();
		PERFORM public.notesapp_require_administrator();
		UPDATE public.installation_settings
		SET registration_policy = p_policy, updated_at = now();
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_registration_policy(public.registration_policy) TO notesapp_app;
