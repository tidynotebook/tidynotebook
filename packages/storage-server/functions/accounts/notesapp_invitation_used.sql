-- Whether an account that still exists came from this invitation. Only a
-- holder of the token knows the digest to ask with.
CREATE OR REPLACE FUNCTION public.notesapp_invitation_used(p_token_digest text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT EXISTS (
			SELECT 1 FROM public.invitations i
			JOIN public.accounts a ON a.id = i.used_by
			WHERE i.token_digest = p_token_digest AND a.removed_at IS NULL
		) OR EXISTS (
			SELECT 1 FROM public.workspace_invitations i
			JOIN public.accounts a ON a.id = i.accepting_account_id
			WHERE i.token_digest = p_token_digest
				AND i.status = 'accepted' AND a.removed_at IS NULL
		)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_invitation_used(text) TO notesapp_app;
