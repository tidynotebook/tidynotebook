-- Removes each identity user that nobody verified before the cutoff and that
-- no account links, and answers how many it removed. Such a user is a pending
-- sign-up that expired, or an attempt that failed. Its sessions and its
-- credential go with it through their foreign keys. The hourly run calls it.
CREATE OR REPLACE FUNCTION public.notesapp_remove_pending_identities(p_cutoff timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_removed integer;
	BEGIN
		DELETE FROM public.auth_user u
		WHERE u.email_verified = false
			AND u.created_at < p_cutoff
			AND NOT EXISTS (SELECT 1 FROM public.account_identities ai
				WHERE ai.auth_user_id = u.id);
		GET DIAGNOSTICS v_removed = ROW_COUNT;
		RETURN v_removed;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_remove_pending_identities(timestamp with time zone) TO notesapp_app;
