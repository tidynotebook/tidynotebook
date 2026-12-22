-- Every session of the account of the transaction that has not expired.
CREATE OR REPLACE FUNCTION public.notesapp_account_sessions()
 RETURNS TABLE(session_id text, user_agent text, created_at timestamp with time zone, last_active_at timestamp with time zone, expires_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT s.id, s.user_agent, s.created_at, s.updated_at, s.expires_at
		FROM public.auth_session s
		JOIN public.account_identities ai ON ai.auth_user_id = s.user_id
		WHERE ai.account_id = public.notesapp_current_account()
			AND s.expires_at > now()
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_sessions() TO notesapp_app;
