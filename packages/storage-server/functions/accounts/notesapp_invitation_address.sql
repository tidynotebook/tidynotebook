-- The address of a valid invitation, or null. Anybody may ask, because only a
-- holder of the token knows the digest to ask with.
CREATE OR REPLACE FUNCTION public.notesapp_invitation_address(p_token_digest text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT i.email FROM public.invitations i
		WHERE i.token_digest = p_token_digest
			AND i.used_at IS NULL
			AND i.revoked_at IS NULL
			AND i.expires_at > now()
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_invitation_address(text) TO notesapp_app;
