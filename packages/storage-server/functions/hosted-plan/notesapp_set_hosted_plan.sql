CREATE OR REPLACE FUNCTION public.notesapp_set_hosted_plan(p_account uuid, p_revision bigint, p_standing public.account_standing, p_removal_at timestamp with time zone, p_limit bigint, p_text bigint, p_transfer bigint, p_download bigint, p_teams boolean, p_collaboration boolean, p_member_limit integer, p_plan_limits jsonb, p_source bigint, p_plan jsonb)
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE outcome WHEN 'writer_fenced' THEN 'changed' ELSE outcome END
    FROM public.notesapp_set_hosted_plan(
      p_account, p_revision, p_standing, p_removal_at, p_limit, p_text, p_transfer,
      p_download, p_teams, p_collaboration, p_member_limit, p_plan_limits, p_source,
      p_plan, NULL::bigint
    ) AS write(outcome);
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_hosted_plan(uuid, bigint, public.account_standing, timestamp with time zone, bigint, bigint, bigint, bigint, boolean, boolean, integer, jsonb, bigint, jsonb) TO notesapp_app;
CREATE OR REPLACE FUNCTION public.notesapp_set_hosted_plan(p_account uuid, p_revision bigint, p_standing public.account_standing, p_removal_at timestamp with time zone, p_limit bigint, p_text bigint, p_transfer bigint, p_download bigint, p_teams boolean, p_collaboration boolean, p_member_limit integer, p_plan_limits jsonb, p_source bigint, p_plan jsonb, p_writer_epoch bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  stored_revision bigint;
  stored_source bigint;
  stored_display jsonb;
  controls_source bigint;
  outcome text;
BEGIN
  IF public.notesapp_is_operator() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can set the hosted plan' USING ERRCODE = '42501';
  END IF;
  IF NOT public.notesapp_accepts_hosted_plan_writer(p_writer_epoch) THEN
    RETURN 'writer_fenced';
  END IF;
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
      'controlsSourceRevision', controls_source, 'writerEpoch', p_writer_epoch, 'plan', p_plan)
    WHERE id = p_account;
  RETURN 'written';
END $function$;
GRANT EXECUTE ON FUNCTION public.notesapp_set_hosted_plan(uuid, bigint, public.account_standing, timestamp with time zone, bigint, bigint, bigint, bigint, boolean, boolean, integer, jsonb, bigint, jsonb, bigint) TO notesapp_app;
