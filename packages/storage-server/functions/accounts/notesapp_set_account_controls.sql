CREATE OR REPLACE FUNCTION public.notesapp_set_account_controls(p_account_id uuid, p_revision bigint, p_standing public.account_standing, p_removal_at timestamp with time zone, p_limit_bytes bigint, p_text_limit_bytes bigint, p_published_transfer_limit_bytes bigint, p_download_limit_bytes bigint, p_teams boolean, p_collaboration boolean)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_account_controls(uuid, bigint, public.account_standing, timestamp with time zone, bigint, bigint, bigint, bigint, boolean, boolean) TO notesapp_app;
CREATE OR REPLACE FUNCTION public.notesapp_set_account_controls(p_account uuid, p_revision bigint, p_standing public.account_standing, p_removal_at timestamp with time zone, p_limit bigint, p_text bigint, p_transfer bigint, p_download bigint, p_teams boolean, p_collaboration boolean, p_member_limit integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  outcome text;
BEGIN
  outcome := public.notesapp_set_account_controls(p_account, p_revision, p_standing,
    p_removal_at, p_limit, p_text, p_transfer, p_download, p_teams, p_collaboration);
  IF outcome = 'written' THEN
    UPDATE public.accounts SET member_limit = p_member_limit
      WHERE id = p_account AND member_limit IS DISTINCT FROM p_member_limit;
  END IF;
  RETURN outcome;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_account_controls(uuid, bigint, public.account_standing, timestamp with time zone, bigint, bigint, bigint, bigint, boolean, boolean, integer) TO notesapp_app;
CREATE OR REPLACE FUNCTION public.notesapp_set_account_controls(p_account uuid, p_revision bigint, p_standing public.account_standing, p_removal_at timestamp with time zone, p_limit bigint, p_text bigint, p_transfer bigint, p_download bigint, p_teams boolean, p_collaboration boolean, p_member_limit integer, p_plan_limits jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE outcome text;
BEGIN
  outcome := public.notesapp_set_account_controls(p_account, p_revision, p_standing,
    p_removal_at, p_limit, p_text, p_transfer, p_download, p_teams, p_collaboration, p_member_limit);
  IF outcome = 'written' THEN
    UPDATE public.accounts SET plan_limits = p_plan_limits
      WHERE id = p_account AND plan_limits IS DISTINCT FROM p_plan_limits;
  END IF;
  RETURN outcome;
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_account_controls(uuid, bigint, public.account_standing, timestamp with time zone, bigint, bigint, bigint, bigint, boolean, boolean, integer, jsonb) TO notesapp_app;
