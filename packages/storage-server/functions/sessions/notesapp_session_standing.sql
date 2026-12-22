CREATE OR REPLACE FUNCTION public.notesapp_session_standing(p_auth_user_id text)
 RETURNS TABLE(account_id uuid, standing text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT a.id, public.notesapp_effective_standing(a)::text FROM public.account_identities ai
		JOIN public.accounts a ON a.id = ai.account_id
		WHERE ai.auth_user_id = p_auth_user_id
			AND a.state = 'enabled'
			AND a.removed_at IS NULL
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_session_standing(text) TO notesapp_app;
