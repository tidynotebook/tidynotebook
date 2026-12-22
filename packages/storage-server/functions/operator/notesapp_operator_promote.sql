-- Makes one account an enabled administrator, for `pnpm account:promote`. An
-- administrator is always active, so a promotion of a locked account makes it
-- active and takes its removal time away: the command is the way back into an
-- installation, and it must work.
CREATE OR REPLACE FUNCTION public.notesapp_operator_promote(p_email text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		target uuid;
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator command can promote'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_lock_installation();
		SELECT ai.account_id INTO target FROM public.auth_user u
		JOIN public.account_identities ai ON ai.auth_user_id = u.id
		WHERE lower(u.email) = lower(p_email);
		IF target IS NULL THEN
			RETURN NULL;
		END IF;
		UPDATE public.accounts SET installation_role = 'administrator',
			state = 'enabled', standing = 'active', removal_at = NULL,
			removal_notices = 0, controls_revision = controls_revision + 1
		WHERE id = target AND removed_at IS NULL;
		INSERT INTO public.account_audit_events
			(id, account_id, action, target_kind, target_id)
		VALUES (gen_random_uuid(), target, 'installation.promote', 'operator', NULL);
		RETURN target;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_promote(text) TO notesapp_app;
