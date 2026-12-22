-- Redeems one portal handoff for the operator API: the account
-- and its address, or no row for a used, an expired and an unknown token
-- alike. The update marks it used in the same statement, so two redeems of
-- one token give one answer.
CREATE OR REPLACE FUNCTION public.notesapp_redeem_handoff(p_token_digest text)
 RETURNS TABLE(account_id uuid, email text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator can redeem a handoff'
				USING ERRCODE = '42501';
		END IF;
		RETURN QUERY
		WITH redeemed AS (
			UPDATE public.account_handoffs h SET used_at = now()
			WHERE h.token_digest = p_token_digest
				AND h.used_at IS NULL
				AND h.expires_at > now()
			RETURNING h.account_id
		)
		SELECT a.id, u.email FROM redeemed r
		JOIN public.accounts a ON a.id = r.account_id AND a.removed_at IS NULL
		LEFT JOIN public.account_identities ai ON ai.account_id = a.id
		LEFT JOIN public.auth_user u ON u.id = ai.auth_user_id;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_redeem_handoff(text) TO notesapp_app;
