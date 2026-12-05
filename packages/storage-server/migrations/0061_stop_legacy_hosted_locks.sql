CREATE FUNCTION public.notesapp_scheduled_access_enabled()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT scheduled_account_removal FROM public.installation_settings
$$;
REVOKE ALL ON FUNCTION public.notesapp_scheduled_access_enabled() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_scheduled_access_enabled() TO notesapp_app, notesapp_auth;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_effective_standing(a public.accounts)
RETURNS public.account_standing LANGUAGE sql STABLE
SET search_path = pg_catalog, public AS $$
 SELECT CASE WHEN a.installation_role <> 'administrator'
   AND a.trial_ends_at IS NOT NULL AND a.trial_ended_at IS NULL
   AND public.notesapp_scheduled_access_enabled()
   AND a.trial_ends_at <= statement_timestamp()
 THEN 'locked'::public.account_standing ELSE a.standing END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_expire_account_trials() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE candidate uuid; total integer := 0;
BEGIN
 IF NOT public.notesapp_is_operator() THEN
   RAISE EXCEPTION 'notesapp: only the operator can expire trials' USING ERRCODE = '42501';
 END IF;
 PERFORM public.notesapp_lock_installation();
 IF NOT public.notesapp_scheduled_access_enabled() THEN RETURN 0; END IF;
 FOR candidate IN SELECT a.id FROM public.accounts a
   WHERE a.trial_ends_at <= statement_timestamp() AND a.trial_ended_at IS NULL
     AND a.standing = 'active' AND a.installation_role = 'member'
     AND a.removed_at IS NULL ORDER BY a.id
 LOOP
   PERFORM public.notesapp_lock_account(candidate);
   UPDATE public.accounts SET standing = 'locked', removal_at = trial_removal_at,
     controls_revision = controls_revision + 1
   WHERE id = candidate AND trial_ends_at <= statement_timestamp() AND trial_ended_at IS NULL
     AND standing = 'active' AND installation_role = 'member' AND removed_at IS NULL;
   IF FOUND THEN total := total + 1; END IF;
 END LOOP;
 RETURN total;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_set_account_controls(
		p_account_id uuid,
		p_revision bigint,
		p_standing public.account_standing,
		p_removal_at timestamptz,
		p_limit_bytes bigint,
		p_text_limit_bytes bigint,
		p_published_transfer_limit_bytes bigint,
		p_download_limit_bytes bigint,
		p_teams boolean,
		p_collaboration boolean)
	RETURNS text
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	DECLARE
		stored bigint;
	BEGIN
		PERFORM public.notesapp_lock_installation();
		IF NOT public.notesapp_is_administrator()
			AND NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only an administrator or the operator can change the controls'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_lock_account(p_account_id);
		SELECT a.controls_revision INTO stored FROM public.accounts a
		WHERE a.id = p_account_id AND a.removed_at IS NULL;
		IF stored IS NULL THEN
			RETURN 'missing';
		END IF;
		IF stored <> p_revision THEN
			RETURN 'changed';
		END IF;
		IF p_standing = 'locked' AND p_removal_at IS NOT NULL
			AND public.notesapp_is_operator() AND NOT public.notesapp_scheduled_access_enabled() THEN
			RETURN 'scheduled_removal_disabled';
		END IF;
		UPDATE public.accounts SET
			standing = p_standing,
      trial_ended_at = CASE WHEN trial_ends_at IS NOT NULL THEN coalesce(trial_ended_at, clock_timestamp()) END,
			removal_notices = CASE WHEN removal_at IS DISTINCT FROM
					date_trunc('milliseconds', p_removal_at)
				THEN 0 ELSE removal_notices END,
			removal_at = date_trunc('milliseconds', p_removal_at),
			limit_bytes = p_limit_bytes,
			text_limit_bytes = p_text_limit_bytes,
			published_transfer_limit_bytes = p_published_transfer_limit_bytes,
			download_limit_bytes = p_download_limit_bytes,
			teams = p_teams,
			collaboration = p_collaboration,
			controls_revision = controls_revision + 1
		WHERE id = p_account_id;
		IF public.notesapp_is_administrator() THEN
			PERFORM public.notesapp_audit_administration(p_account_id,
				'installation.controls');
		ELSE
			INSERT INTO public.account_audit_events
				(id, account_id, action, target_kind, target_id)
			VALUES (gen_random_uuid(), p_account_id, 'installation.controls',
				'operator', NULL);
		END IF;
		RETURN 'written';
	END
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 62; $$;
