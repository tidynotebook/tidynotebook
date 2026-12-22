-- Changes the byte limit of one account, for an administrator. The limit is
-- a control, so its revision rises.
CREATE OR REPLACE FUNCTION public.notesapp_set_account_limit(p_account_id uuid, p_limit_bytes bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		PERFORM public.notesapp_lock_installation();
		PERFORM public.notesapp_require_administrator();
		PERFORM public.notesapp_lock_account(p_account_id);
		UPDATE public.accounts SET limit_bytes = p_limit_bytes,
			controls_revision = controls_revision + 1
		WHERE id = p_account_id AND removed_at IS NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'notesapp: no such account' USING ERRCODE = 'P0002';
		END IF;
		PERFORM public.notesapp_audit_administration(p_account_id,
			'installation.limit');
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_account_limit(uuid, bigint) TO notesapp_app;
