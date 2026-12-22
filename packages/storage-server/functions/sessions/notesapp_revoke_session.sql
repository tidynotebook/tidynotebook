-- Ends one session of the account of the transaction. Answers false for a
-- session that is not one of them, which includes a session of another account.
CREATE OR REPLACE FUNCTION public.notesapp_revoke_session(p_session_id text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		DELETE FROM public.auth_session s
		USING public.account_identities ai
		WHERE s.id = p_session_id
			AND ai.auth_user_id = s.user_id
			AND ai.account_id = public.notesapp_current_account();
		RETURN FOUND;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_revoke_session(text) TO notesapp_app;
