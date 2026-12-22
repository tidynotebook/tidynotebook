-- Every invitation that nobody used or revoked, newest first, for an
-- administrator. The answer holds no digest.
CREATE OR REPLACE FUNCTION public.notesapp_list_invitations()
 RETURNS TABLE(invitation_id uuid, email text, created_at timestamp with time zone, expires_at timestamp with time zone, mailed boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_require_administrator();
		RETURN QUERY
		SELECT i.id, i.email, i.created_at, i.expires_at, i.mailed
		FROM public.invitations i
		WHERE i.used_at IS NULL AND i.revoked_at IS NULL
		ORDER BY i.created_at DESC, i.id;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_list_invitations() TO notesapp_app;
