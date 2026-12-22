CREATE OR REPLACE FUNCTION public.notesapp_workspace_writable(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT coalesce((
			SELECT public.notesapp_effective_standing(a) = 'active' FROM public.accounts a
			WHERE a.id = public.notesapp_workspace_owner(p_workspace_id)
		), true)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_writable(uuid) TO notesapp_app;
