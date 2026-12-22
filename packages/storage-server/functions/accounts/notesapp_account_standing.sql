-- The installation role and the state of one account, for the account itself
-- and for an administrator. A removed account answers no row, and so does an
-- account that the caller may not read.
CREATE OR REPLACE FUNCTION public.notesapp_account_standing(p_account_id uuid)
 RETURNS TABLE(installation_role text, state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT a.installation_role::text, a.state::text
		FROM public.accounts a
		WHERE a.id = p_account_id
			AND a.removed_at IS NULL
			AND (a.id = public.notesapp_current_account()
				OR public.notesapp_is_administrator())
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_account_standing(uuid) TO notesapp_app;
