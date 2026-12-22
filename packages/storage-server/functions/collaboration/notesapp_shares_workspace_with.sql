CREATE OR REPLACE FUNCTION public.notesapp_shares_workspace_with(p_account_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT p_account_id = public.notesapp_current_account()
			OR EXISTS (
				SELECT 1
				FROM public.memberships mine
				JOIN public.memberships theirs
					ON theirs.workspace_id = mine.workspace_id
				JOIN public.workspaces w ON w.id = mine.workspace_id AND w.deleting_at IS NULL
				WHERE mine.account_id = public.notesapp_current_account()
					AND theirs.account_id = p_account_id
			)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_shares_workspace_with(uuid) TO notesapp_app;
