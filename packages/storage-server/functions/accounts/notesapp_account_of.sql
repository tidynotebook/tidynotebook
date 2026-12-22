-- The account of one Better Auth user, or null.
--
-- The application role holds no right on the identity tables, so this is the
-- only way it can learn that a verified user already has an account. The
-- function returns one identifier and nothing else.
CREATE OR REPLACE FUNCTION public.notesapp_account_of(p_auth_user_id text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT ai.account_id FROM public.account_identities ai
		WHERE ai.auth_user_id = p_auth_user_id
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_of(text) TO notesapp_app;
