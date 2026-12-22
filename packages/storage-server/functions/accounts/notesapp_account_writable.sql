CREATE OR REPLACE FUNCTION public.notesapp_account_writable(p_account_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT coalesce((
			SELECT public.notesapp_effective_standing(a) = 'active' FROM public.accounts a
			WHERE a.id = p_account_id
		), true)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_writable(uuid) TO notesapp_app;
