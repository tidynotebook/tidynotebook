-- Stores the digest of one portal handoff of the account of the transaction
-- and answers when it expires. It lives 60 seconds and works
-- once. Each call removes every handoff that expired, through the expiry
-- index, so the table holds only the handoffs of the last minute. A locked
-- account opens a handoff too, because the portal is the way to unlock it.
CREATE OR REPLACE FUNCTION public.notesapp_open_handoff(p_token_digest text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		caller uuid := public.notesapp_current_account();
		expiry timestamptz := now() + interval '60 seconds';
	BEGIN
		IF caller IS NULL OR NOT EXISTS (
			SELECT 1 FROM public.accounts a
			WHERE a.id = caller AND a.state = 'enabled' AND a.removed_at IS NULL
		) THEN
			RAISE EXCEPTION 'notesapp: only an enabled account opens the portal'
				USING ERRCODE = '42501';
		END IF;
		DELETE FROM public.account_handoffs WHERE expires_at <= now();
		INSERT INTO public.account_handoffs (token_digest, account_id, expires_at)
			VALUES (p_token_digest, caller, expiry);
		RETURN expiry;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_open_handoff(text) TO notesapp_app;
