-- The account of one address, for the operator API, or null.
CREATE OR REPLACE FUNCTION public.notesapp_operator_find_account(p_email text)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		found_id uuid;
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator can find an account'
				USING ERRCODE = '42501';
		END IF;
		SELECT a.id INTO found_id FROM public.auth_user u
		JOIN public.account_identities ai ON ai.auth_user_id = u.id
		JOIN public.accounts a ON a.id = ai.account_id
		WHERE lower(u.email) = lower(p_email) AND a.removed_at IS NULL;
		RETURN found_id;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_find_account(text) TO notesapp_app;
