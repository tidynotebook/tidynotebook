-- The account of a session: an enabled account that is not removed, or null.
-- The actor resolver and the session create hook both ask it, so a disabled
-- account gets no actor and no new session.
CREATE OR REPLACE FUNCTION public.notesapp_session_account(p_auth_user_id text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT a.id FROM public.account_identities ai
		JOIN public.accounts a ON a.id = ai.account_id
		WHERE ai.auth_user_id = p_auth_user_id
			AND a.state = 'enabled'
			AND a.removed_at IS NULL
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_session_account(text) TO notesapp_app;
