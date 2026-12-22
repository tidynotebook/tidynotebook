CREATE OR REPLACE FUNCTION public.notesapp_removal_candidates(p_horizon timestamp with time zone)
 RETURNS TABLE(account_id uuid, email text, removal_at timestamp with time zone, removal_notices integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator reads the removals'
				USING ERRCODE = '42501';
		END IF;
		RETURN QUERY
		SELECT a.id, u.email, a.removal_at, a.removal_notices
		FROM public.accounts a
		LEFT JOIN public.account_identities ai ON ai.account_id = a.id
		LEFT JOIN public.auth_user u ON u.id = ai.auth_user_id
		WHERE (SELECT scheduled_account_removal FROM public.installation_settings)
			AND a.standing = 'locked'
			AND a.removal_at IS NOT NULL
			AND a.removal_at <= p_horizon
			AND a.removed_at IS NULL
		ORDER BY a.removal_at, a.id;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_removal_candidates(timestamp with time zone) TO notesapp_app;
