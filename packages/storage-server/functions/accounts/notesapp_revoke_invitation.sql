-- Revokes one waiting invitation, for an administrator.
CREATE OR REPLACE FUNCTION public.notesapp_revoke_invitation(p_invitation_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_require_administrator();
		UPDATE public.invitations SET revoked_at = now()
		WHERE id = p_invitation_id AND used_at IS NULL AND revoked_at IS NULL;
		RETURN FOUND;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_revoke_invitation(uuid) TO notesapp_app;
