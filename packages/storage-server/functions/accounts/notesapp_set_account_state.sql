-- Changes the state of one account, for an administrator. Disabling it ends
-- every session of it in the same transaction, and the session create hook
-- refuses the next one.
CREATE OR REPLACE FUNCTION public.notesapp_set_account_state(p_account_id uuid, p_state public.account_state)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_role public.installation_role;
	BEGIN
		PERFORM public.notesapp_lock_installation();
		PERFORM public.notesapp_require_administrator();
		SELECT a.installation_role INTO v_role FROM public.accounts a
		WHERE a.id = p_account_id AND a.removed_at IS NULL;
		IF v_role IS NULL THEN
			RAISE EXCEPTION 'notesapp: no such account' USING ERRCODE = 'P0002';
		END IF;
		PERFORM public.notesapp_keep_administrator(p_account_id, v_role,
			p_state, false);
		UPDATE public.accounts SET state = p_state WHERE id = p_account_id;
		IF p_state = 'disabled' THEN
			DELETE FROM public.auth_session s
			USING public.account_identities ai
			WHERE ai.account_id = p_account_id AND s.user_id = ai.auth_user_id;
		END IF;
		PERFORM public.notesapp_audit_administration(p_account_id,
			'installation.state');
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_account_state(uuid, public.account_state) TO notesapp_app;
