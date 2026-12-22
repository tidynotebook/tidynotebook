-- The owner account of one workspace.
CREATE OR REPLACE FUNCTION public.notesapp_workspace_owner(p_workspace_id uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT m.account_id FROM public.memberships m
		WHERE m.workspace_id = p_workspace_id AND m.role = 'owner'
		ORDER BY m.account_id
		LIMIT 1
	$function$;
