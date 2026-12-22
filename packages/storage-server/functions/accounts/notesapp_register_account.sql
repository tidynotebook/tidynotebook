CREATE OR REPLACE FUNCTION public.notesapp_register_account(p_auth_user_id text, p_ground text, p_token_digest text, p_account_id uuid, p_workspace_id uuid, p_workspace_name text, p_limit_bytes bigint, p_standing public.account_standing, p_remove_after_seconds bigint, p_trial_seconds bigint, p_text_limit_bytes bigint, p_published_transfer_limit_bytes bigint, p_download_limit_bytes bigint, p_teams boolean, p_collaboration boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		linked uuid;
		address text;
		invitation record;
    workspace_invitation public.workspace_invitations%ROWTYPE;
		v_role public.installation_role;
		v_proof public.address_proof;
	BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('notesapp:registration:' || p_auth_user_id)::bigint);
		SELECT ai.account_id INTO linked FROM public.account_identities ai
		WHERE ai.auth_user_id = p_auth_user_id;
		IF linked IS NOT NULL THEN
			RETURN linked;
		END IF;
		SELECT lower(u.email) INTO address FROM public.auth_user u
		WHERE u.id = p_auth_user_id;
		IF address IS NULL THEN
			RETURN NULL;
		END IF;
		IF p_remove_after_seconds IS NOT NULL AND ((p_standing IS DISTINCT FROM 'locked' AND p_trial_seconds IS NULL)
				OR p_remove_after_seconds <= 0) THEN
			RAISE EXCEPTION 'notesapp: only a locked account has a removal time'
				USING ERRCODE = '22023';
		END IF;
    IF p_trial_seconds IS NOT NULL AND (p_trial_seconds <= 0 OR p_trial_seconds > 315360000
      OR p_standing IS DISTINCT FROM 'active'
      OR (p_remove_after_seconds IS NOT NULL AND p_remove_after_seconds <= p_trial_seconds)) THEN
      RAISE EXCEPTION 'notesapp: invalid trial settings' USING ERRCODE = '22023';
    END IF;
		IF p_ground = 'first-run' THEN
			PERFORM public.notesapp_lock_installation();
			IF EXISTS (SELECT 1 FROM public.accounts) THEN
				RETURN NULL;
			END IF;
			v_role := 'administrator';
			v_proof := 'setup';
		ELSIF p_ground = 'invitation' THEN
			SELECT i.id, i.email, i.mailed INTO invitation
			FROM public.invitations i
			WHERE i.token_digest = p_token_digest
				AND i.used_at IS NULL
				AND i.revoked_at IS NULL
				AND i.expires_at > now()
			FOR UPDATE;
			IF FOUND THEN
        IF invitation.email <> address THEN RETURN NULL; END IF;
        v_proof := CASE WHEN invitation.mailed THEN 'mail' ELSE 'administrator' END;
      ELSE
        SELECT * INTO workspace_invitation FROM public.workspace_invitations i
          WHERE i.token_digest = p_token_digest;
        IF NOT FOUND THEN RETURN NULL; END IF;
        PERFORM pg_advisory_xact_lock(hashtext(workspace_invitation.workspace_id::text)::bigint);
        SELECT * INTO workspace_invitation FROM public.workspace_invitations i
          WHERE i.token_digest = p_token_digest AND i.status = 'pending' AND i.expires_at > now()
          FOR UPDATE;
        IF NOT FOUND OR workspace_invitation.email <> address THEN RETURN NULL; END IF;
        v_proof := 'mail';
      END IF;
      v_role := 'member';
      ELSIF p_ground = 'open' THEN
			IF public.notesapp_registration_policy() IS DISTINCT FROM 'open' THEN
				RETURN NULL;
			END IF;
			v_role := 'member';
			v_proof := 'mail';
		ELSE
			RETURN NULL;
		END IF;
		-- The first account administers the installation, so it is always
		-- active: a locked first account could not unlock anything.
		INSERT INTO public.accounts
			(id, installation_role, state, limit_bytes, address_proof, standing,
				removal_at, created_at, trial_ends_at, trial_removal_at,
        text_limit_bytes, published_transfer_limit_bytes, download_limit_bytes, teams, collaboration)
			VALUES (p_account_id, v_role, 'enabled', p_limit_bytes, v_proof,
				CASE WHEN p_ground = 'first-run' THEN 'active' ELSE p_standing END,
				-- A time is kept to the millisecond, which a reader in the
				-- application holds, so a time that it gives back is equal.
				CASE WHEN p_ground = 'first-run' OR p_remove_after_seconds IS NULL OR p_trial_seconds IS NOT NULL
					THEN NULL
					ELSE date_trunc('milliseconds',
						now() + make_interval(secs => p_remove_after_seconds)) END,
        date_trunc('milliseconds', now()),
        CASE WHEN p_ground <> 'first-run' AND p_trial_seconds IS NOT NULL
          THEN date_trunc('milliseconds', now()) + make_interval(secs => p_trial_seconds) END,
        CASE WHEN p_ground <> 'first-run' AND p_trial_seconds IS NOT NULL AND p_remove_after_seconds IS NOT NULL
          THEN date_trunc('milliseconds', now()) + make_interval(secs => p_remove_after_seconds) END,
        CASE WHEN p_ground <> 'first-run' THEN p_text_limit_bytes END,
        CASE WHEN p_ground <> 'first-run' THEN p_published_transfer_limit_bytes END,
        CASE WHEN p_ground <> 'first-run' THEN p_download_limit_bytes END,
        CASE WHEN p_ground = 'first-run' THEN true ELSE coalesce(p_teams, true) END,
        CASE WHEN p_ground = 'first-run' THEN true ELSE coalesce(p_collaboration, true) END);
		INSERT INTO public.account_identities (auth_user_id, account_id)
			VALUES (p_auth_user_id, p_account_id);
		INSERT INTO public.account_preferences (account_id) VALUES (p_account_id);
		PERFORM public.notesapp_new_personal_workspace(p_account_id, p_workspace_id, p_workspace_name);
    IF workspace_invitation.id IS NOT NULL THEN
      INSERT INTO public.memberships (workspace_id, account_id, role)
        VALUES (workspace_invitation.workspace_id, p_account_id, workspace_invitation.role);
      UPDATE public.workspace_invitations SET status = 'accepted', sealed_token = NULL, accepting_account_id = p_account_id
        WHERE id = workspace_invitation.id;
      PERFORM public.notesapp_membership_changed(workspace_invitation.workspace_id, p_account_id, false);
    ELSIF p_ground = 'invitation' THEN
      UPDATE public.invitations SET used_at = now(), used_by = p_account_id WHERE id = invitation.id;
    END IF;
    PERFORM public.notesapp_record_account_event(p_account_id, 'made');
		-- An administrator who invites with no mail vouches for the address,
		-- and no message proved it, so that account has no verified event.
		IF v_proof IS DISTINCT FROM 'administrator' THEN
			PERFORM public.notesapp_record_account_event(p_account_id, 'verified');
		END IF;
		RETURN p_account_id;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_register_account(text, text, text, uuid, uuid, text, bigint, public.account_standing, bigint, bigint, bigint, bigint, bigint, boolean, boolean) TO notesapp_app;
CREATE OR REPLACE FUNCTION public.notesapp_register_account(p_auth_user_id text, p_ground text, p_token_digest text, p_account uuid, p_workspace uuid, p_workspace_name text, p_limit bigint, p_standing public.account_standing, p_remove_after bigint, p_trial bigint, p_text bigint, p_transfer bigint, p_download bigint, p_teams boolean, p_collaboration boolean, p_plan_limits jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE registered uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:registration:' || p_auth_user_id)::bigint);
  SELECT account_id INTO registered FROM public.account_identities WHERE auth_user_id = p_auth_user_id;
  IF registered IS NOT NULL THEN RETURN registered; END IF;
  registered := public.notesapp_register_account(p_auth_user_id, p_ground, p_token_digest,
    p_account, p_workspace, p_workspace_name, p_limit, p_standing, p_remove_after, p_trial,
    p_text, p_transfer, p_download, p_teams, p_collaboration);
  IF registered IS NOT NULL AND p_plan_limits IS NOT NULL THEN
    UPDATE public.accounts SET plan_limits = p_plan_limits
      WHERE id = registered AND installation_role = 'member';
  END IF;
  RETURN registered;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_register_account(text, text, text, uuid, uuid, text, bigint, public.account_standing, bigint, bigint, bigint, bigint, bigint, boolean, boolean, jsonb) TO notesapp_app;
