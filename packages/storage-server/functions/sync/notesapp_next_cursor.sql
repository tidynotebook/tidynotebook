CREATE OR REPLACE FUNCTION public.notesapp_next_cursor(p_workspace_id uuid)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		allocated bigint;
	BEGIN
		IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
			RAISE EXCEPTION 'notesapp: the account is not a member of this workspace'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_require_writable(p_workspace_id);
		UPDATE public.workspace_cursors
		SET last_cursor = last_cursor + 1
		WHERE workspace_id = p_workspace_id
		RETURNING last_cursor INTO allocated;
		IF allocated IS NULL THEN
			RAISE EXCEPTION 'notesapp: the workspace has no cursor record'
				USING ERRCODE = '23503';
		END IF;
		RETURN allocated;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_next_cursor(uuid) TO notesapp_app;
