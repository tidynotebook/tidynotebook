CREATE OR REPLACE FUNCTION public.notesapp_remove_due_account(p_account_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator removes an account that is due'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_lock_installation();
		IF (SELECT scheduled_account_removal FROM public.installation_settings) IS DISTINCT FROM true THEN
			RETURN false;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM public.accounts a
			WHERE a.id = p_account_id
				AND a.standing = 'locked'
				AND a.removal_at IS NOT NULL
				AND a.removal_at <= now()
				AND a.removed_at IS NULL
		) THEN
			RETURN false;
		END IF;
		PERFORM public.notesapp_remove_account(p_account_id);
		RETURN true;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_remove_due_account(uuid) TO notesapp_app;
