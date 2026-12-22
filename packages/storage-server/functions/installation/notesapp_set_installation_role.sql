-- Changes the installation role of one account. The role decides which
-- controls fit the account, so a change of it raises the revision of the
-- controls, and a write of them that read the old role changes nothing. The
-- table refuses a locked administrator.
CREATE OR REPLACE FUNCTION public.notesapp_set_installation_role(p_account_id uuid, p_role public.installation_role)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_state public.account_state;
	BEGIN
		PERFORM public.notesapp_lock_installation();
		PERFORM public.notesapp_require_administrator();
		SELECT a.state INTO v_state FROM public.accounts a
		WHERE a.id = p_account_id AND a.removed_at IS NULL;
		IF v_state IS NULL THEN
			RAISE EXCEPTION 'notesapp: no such account' USING ERRCODE = 'P0002';
		END IF;
		PERFORM public.notesapp_keep_administrator(p_account_id, p_role,
			v_state, false);
		UPDATE public.accounts SET installation_role = p_role,
			controls_revision = controls_revision + 1
		WHERE id = p_account_id;
		PERFORM public.notesapp_audit_administration(p_account_id,
			'installation.role');
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_installation_role(uuid, public.installation_role) TO notesapp_app;
