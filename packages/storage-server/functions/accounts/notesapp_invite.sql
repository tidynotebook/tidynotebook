-- Stores one invitation, for an administrator or for the operator command. The answer is the time it was made, or null when an account
-- already signs in with the address, which is then left alone.
CREATE OR REPLACE FUNCTION public.notesapp_invite(p_invitation_id uuid, p_token_digest text, p_email text, p_expires_at timestamp with time zone, p_mailed boolean)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		made timestamptz;
	BEGIN
		IF NOT public.notesapp_is_administrator() AND NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only an administrator can invite'
				USING ERRCODE = '42501';
		END IF;
		-- An address signs in when an account links an identity user with it.
		-- An identity user with no account is a failed attempt, and it does not
		-- stop an invitation.
		IF EXISTS (
			SELECT 1 FROM public.auth_user u
			JOIN public.account_identities ai ON ai.auth_user_id = u.id
			WHERE lower(u.email) = p_email
		) THEN
			RETURN NULL;
		END IF;
		INSERT INTO public.invitations
			(id, token_digest, email, created_by, mailed, expires_at)
		VALUES (p_invitation_id, p_token_digest, p_email,
			public.notesapp_current_account(), p_mailed, p_expires_at)
		RETURNING created_at INTO made;
		RETURN made;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_invite(uuid, text, text, timestamp with time zone, boolean) TO notesapp_app;
