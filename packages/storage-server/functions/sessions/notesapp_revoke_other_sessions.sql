-- Ends every session of the account of the transaction but one, and answers
-- how many ended.
CREATE OR REPLACE FUNCTION public.notesapp_revoke_other_sessions(p_keep_session_id text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		ended integer;
	BEGIN
		DELETE FROM public.auth_session s
		USING public.account_identities ai
		WHERE s.id <> p_keep_session_id
			AND ai.auth_user_id = s.user_id
			AND ai.account_id = public.notesapp_current_account();
		GET DIAGNOSTICS ended = ROW_COUNT;
		RETURN ended;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_revoke_other_sessions(text) TO notesapp_app;
