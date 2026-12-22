-- Refuses a write of a function of the schema owner that a locked account
-- could reach, by the standing of the owner of the workspace.
CREATE OR REPLACE FUNCTION public.notesapp_require_writable(p_workspace_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_workspace_writable(p_workspace_id) THEN
			RAISE EXCEPTION 'notesapp: the owner account is locked'
				USING ERRCODE = 'NA004';
		END IF;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_require_writable(uuid) TO notesapp_app;
