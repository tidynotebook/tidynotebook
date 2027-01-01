CREATE OR REPLACE FUNCTION public.notesapp_publication_by_token(p_token_digest text)
 RETURNS TABLE(publication_id uuid, workspace_id uuid, owner_account_id uuid, scope_kind text, scope_file_id uuid, scope_path text, password_protected boolean, created_at timestamp with time zone, expires_at timestamp with time zone, revoked_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		RETURN QUERY
		SELECT pub.id, pub.workspace_id, pub.owner_account_id,
			pub.scope_kind::text, pub.scope_file_id, pub.scope_path,
			pub.password_digest IS NOT NULL,
			pub.created_at, pub.expires_at, pub.revoked_at
		FROM public.publications pub
		JOIN public.accounts a
			ON a.id = public.notesapp_workspace_owner(pub.workspace_id)
		WHERE pub.token_digest = p_token_digest
			AND pub.folder_left_at IS NULL
			AND public.notesapp_effective_standing(a) = 'active'
			AND (a.plan_limits ->> 'publishing')::boolean IS DISTINCT FROM false;
	END;
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_publication_by_token(text) TO notesapp_app;
