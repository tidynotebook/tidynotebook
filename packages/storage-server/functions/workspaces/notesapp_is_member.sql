-- A workspace that waits for its erase keeps its membership rows until the
-- erase batches remove its tasks. Each function that reads a membership to
-- grant access, count seats or usage, or send a reminder treats such a
-- workspace as gone.
CREATE OR REPLACE FUNCTION public.notesapp_is_member(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT EXISTS (
			SELECT 1
			FROM public.memberships m
			JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
			WHERE m.workspace_id = p_workspace_id
				AND m.account_id = public.notesapp_current_account()
		)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_is_member(uuid) TO notesapp_app;
