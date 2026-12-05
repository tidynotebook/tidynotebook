CREATE OR REPLACE FUNCTION public.notesapp_set_hosted_plan(
  p_account uuid, p_revision bigint, p_standing public.account_standing,
  p_removal_at timestamptz, p_limit bigint, p_text bigint, p_transfer bigint,
  p_download bigint, p_teams boolean, p_collaboration boolean,
  p_member_limit integer, p_plan_limits jsonb, p_source bigint, p_plan jsonb
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  stored_revision bigint;
  stored_source bigint;
  stored_display jsonb;
  controls_source bigint;
  outcome text;
BEGIN
  IF NOT public.notesapp_is_operator() THEN
    RAISE EXCEPTION 'notesapp: only the operator can set the hosted plan' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_lock_installation();
  PERFORM public.notesapp_lock_account(p_account);
  SELECT a.controls_revision, (a.hosted_plan->>'sourceRevision')::bigint, a.hosted_plan
    INTO stored_revision, stored_source, stored_display
    FROM public.accounts a WHERE a.id = p_account AND a.removed_at IS NULL
      AND a.state = 'enabled' AND a.installation_role = 'member';
  IF NOT FOUND THEN RETURN 'missing'; END IF;
  IF stored_revision <> p_revision THEN RETURN 'changed'; END IF;
  IF p_source = stored_source AND p_standing IS NULL
      AND stored_display->>'controlsRevision' = stored_revision::text
      AND stored_display->'plan' = p_plan THEN
    RETURN 'written';
  END IF;
  IF p_source <= stored_source THEN RETURN 'changed'; END IF;
  IF p_standing IS NOT NULL THEN
    outcome := public.notesapp_set_account_controls(
      p_account, p_revision, p_standing, p_removal_at, p_limit, p_text,
      p_transfer, p_download, p_teams, p_collaboration, p_member_limit, p_plan_limits);
    IF outcome <> 'written' THEN RETURN outcome; END IF;
    controls_source := p_source;
  ELSIF stored_display->>'controlsRevision' = stored_revision::text THEN
    controls_source := (stored_display->>'controlsSourceRevision')::bigint;
  END IF;
  UPDATE public.accounts SET hosted_plan = jsonb_build_object(
      'sourceRevision', p_source, 'controlsRevision', controls_revision,
      'controlsSourceRevision', controls_source, 'plan', p_plan)
    WHERE id = p_account;
  RETURN 'written';
END $$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_operator_hosted_plan_controls_source_revision(p_account uuid)
RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT (a.hosted_plan->>'controlsSourceRevision')::bigint
    FROM public.accounts a
    WHERE a.id = p_account AND a.removed_at IS NULL
      AND a.hosted_plan->>'controlsRevision' = a.controls_revision::text
      AND public.notesapp_is_operator()
$$;
REVOKE ALL ON FUNCTION public.notesapp_operator_hosted_plan_controls_source_revision(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_operator_hosted_plan_controls_source_revision(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 66; $$;
