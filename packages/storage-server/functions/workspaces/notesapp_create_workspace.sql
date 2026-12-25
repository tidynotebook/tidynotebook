CREATE OR REPLACE FUNCTION public.notesapp_create_workspace(p_workspace_id uuid, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		creator uuid := public.notesapp_current_account();
		owned_limit integer;
	BEGIN
		IF creator IS NULL THEN
			RAISE EXCEPTION 'notesapp: the transaction has no account identity'
				USING ERRCODE = '42501';
		END IF;
		IF NOT public.notesapp_account_writable(creator) THEN
			RAISE EXCEPTION 'notesapp: the account is locked'
				USING ERRCODE = 'NA004';
		END IF;
		PERFORM public.notesapp_lock_account(creator);
		-- The removal of the account can end while this call waits for the lock.
		IF EXISTS (SELECT 1 FROM public.accounts WHERE id = creator AND removed_at IS NOT NULL) THEN
			RAISE EXCEPTION 'notesapp: the account is removed'
				USING ERRCODE = 'NA004';
		END IF;
		SELECT (plan_limits ->> 'ownedWorkspaces')::integer INTO owned_limit
			FROM public.accounts WHERE id = creator;
		IF owned_limit IS NOT NULL AND
			(SELECT count(*) FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
				WHERE m.account_id = creator AND m.role = 'owner' AND w.deleting_at IS NULL) >= owned_limit THEN
			RAISE EXCEPTION 'notesapp: workspace count limit' USING ERRCODE = 'NA007';
		END IF;
		INSERT INTO public.workspaces (id, name, personal)
			VALUES (p_workspace_id, p_name, false);
		INSERT INTO public.workspace_usage (workspace_id, bytes_used)
			VALUES (p_workspace_id, 0);
		INSERT INTO public.workspace_cursors (workspace_id, last_cursor)
			VALUES (p_workspace_id, 0);
		INSERT INTO public.memberships (workspace_id, account_id, role)
			VALUES (p_workspace_id, creator, 'owner');
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_create_workspace(uuid, text) TO notesapp_app;
