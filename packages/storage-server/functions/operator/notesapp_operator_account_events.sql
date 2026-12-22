CREATE OR REPLACE FUNCTION public.notesapp_operator_account_events(p_after bigint, p_limit integer)
 RETURNS TABLE(cursor bigint, account_id uuid, kind text, occurred_at timestamp with time zone, owner_account_id uuid, member_account_id uuid, workspace_id uuid, owner_workspace_memberships integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator can read the account events'
				USING ERRCODE = '42501';
		END IF;
		RETURN QUERY
		SELECT e.cursor, e.account_id, e.kind::text, e.occurred_at, e.owner_account_id, e.member_account_id,
      e.workspace_id, e.owner_workspace_memberships
		FROM public.account_events e
		WHERE e.cursor > p_after
		ORDER BY e.cursor
		LIMIT greatest(1, least(p_limit, 500));
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_account_events(bigint, integer) TO notesapp_app;
