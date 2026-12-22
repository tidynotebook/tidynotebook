CREATE OR REPLACE FUNCTION public.notesapp_account_usage(p_workspace_id uuid)
 RETURNS TABLE(used_bytes bigint, limit_bytes bigint, text_bytes bigint, text_limit_bytes bigint, standing text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		owner_id uuid;
	BEGIN
		IF NOT public.notesapp_is_member(p_workspace_id) THEN
			RAISE EXCEPTION 'notesapp: the account is not a member of this workspace'
				USING ERRCODE = '42501';
		END IF;
		owner_id := public.notesapp_workspace_owner(p_workspace_id);
		IF owner_id IS NULL THEN
			RAISE EXCEPTION 'notesapp: the workspace has no owner'
				USING ERRCODE = '23503';
		END IF;
		PERFORM public.notesapp_lock_account(owner_id);
		RETURN QUERY
		SELECT coalesce((SELECT sum(w.bytes_used) FROM public.workspace_usage w
				JOIN public.memberships m ON m.workspace_id = w.workspace_id
				JOIN public.workspaces live ON live.id = w.workspace_id AND live.deleting_at IS NULL
				WHERE m.account_id = owner_id AND m.role = 'owner'), 0)::bigint,
			a.limit_bytes,
			coalesce((SELECT sum(w.text_bytes) FROM public.workspace_usage w
				JOIN public.memberships m ON m.workspace_id = w.workspace_id
				JOIN public.workspaces live ON live.id = w.workspace_id AND live.deleting_at IS NULL
				WHERE m.account_id = owner_id AND m.role = 'owner'), 0)::bigint,
			a.text_limit_bytes,
			public.notesapp_effective_standing(a)::text
		FROM public.accounts a WHERE a.id = owner_id;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_usage(uuid) TO notesapp_app;
