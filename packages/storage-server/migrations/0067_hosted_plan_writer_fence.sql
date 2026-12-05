LOCK TABLE public.installation_settings IN ACCESS EXCLUSIVE MODE NOWAIT;
--> statement-breakpoint
LOCK TABLE public.accounts IN SHARE ROW EXCLUSIVE MODE NOWAIT;
--> statement-breakpoint
CREATE TABLE "hosted_plan_writer_releases" (
	"writer_epoch" bigint PRIMARY KEY NOT NULL,
	"released_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"reason" text NOT NULL,
	CONSTRAINT "hosted_plan_writer_release_actor" CHECK ("hosted_plan_writer_releases"."actor" = 'operator'),
	CONSTRAINT "hosted_plan_writer_release_reason" CHECK (char_length("hosted_plan_writer_releases"."reason") between 1 and 500 and "hosted_plan_writer_releases"."reason" ~ '[^[:space:]]')
);
--> statement-breakpoint
ALTER TABLE "installation_settings" ADD COLUMN "hosted_plan_writer_epoch" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "installation_settings" ADD COLUMN "hosted_plan_writer_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "installation_settings" ADD CONSTRAINT "installation_hosted_plan_writer_epoch" CHECK ("installation_settings"."hosted_plan_writer_epoch" between 0 and 9007199254740991 and (not "installation_settings"."hosted_plan_writer_active" or "installation_settings"."hosted_plan_writer_epoch" > 0));
--> statement-breakpoint
REVOKE ALL ON public.hosted_plan_writer_releases FROM PUBLIC, notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_claim_hosted_plan_writer()
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  writer_epoch bigint;
BEGIN
  IF public.notesapp_is_operator() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can claim the hosted plan writer' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_lock_installation();
  SELECT hosted_plan_writer_epoch + 1 INTO STRICT writer_epoch
    FROM public.installation_settings WHERE id FOR UPDATE;
  UPDATE public.installation_settings
    SET hosted_plan_writer_epoch = writer_epoch, hosted_plan_writer_active = true
    WHERE id;
  RETURN writer_epoch;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_claim_hosted_plan_writer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_claim_hosted_plan_writer() TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_release_hosted_plan_writer(p_writer_epoch bigint, p_reason text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  current_epoch bigint;
BEGIN
  IF public.notesapp_is_operator() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can release the hosted plan writer' USING ERRCODE = '42501';
  END IF;
  IF p_reason IS NULL OR char_length(p_reason) > 500 OR p_reason !~ '[^[:space:]]' THEN
    RAISE EXCEPTION 'notesapp: a release reason must contain 1 to 500 characters' USING ERRCODE = '22023';
  END IF;
  PERFORM public.notesapp_lock_installation();
  SELECT hosted_plan_writer_epoch INTO STRICT current_epoch
    FROM public.installation_settings WHERE id FOR UPDATE;
  IF p_writer_epoch IS DISTINCT FROM current_epoch OR current_epoch = 0 THEN RETURN false; END IF;
  UPDATE public.installation_settings SET hosted_plan_writer_active = false
    WHERE id AND hosted_plan_writer_active;
  IF FOUND THEN
    INSERT INTO public.hosted_plan_writer_releases (writer_epoch, released_at, actor, reason)
      VALUES (current_epoch, clock_timestamp(), 'operator', p_reason);
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_release_hosted_plan_writer(bigint, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_release_hosted_plan_writer(bigint, text) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_accepts_hosted_plan_writer(p_writer_epoch bigint)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  current_epoch bigint;
BEGIN
  IF public.notesapp_is_operator() IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'notesapp: only the operator can check the hosted plan writer' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_lock_installation();
  SELECT CASE WHEN hosted_plan_writer_active THEN hosted_plan_writer_epoch END INTO STRICT current_epoch
    FROM public.installation_settings WHERE id FOR SHARE;
  RETURN p_writer_epoch IS NOT DISTINCT FROM current_epoch;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_accepts_hosted_plan_writer(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_accepts_hosted_plan_writer(bigint) TO notesapp_app;
--> statement-breakpoint
-- A request already inside the former function can reach this trigger after
-- the migration replaces that function. Refuse its update in the same transaction.
CREATE FUNCTION public.notesapp_require_hosted_plan_writer()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  current_epoch bigint;
BEGIN
  SELECT CASE WHEN hosted_plan_writer_active THEN hosted_plan_writer_epoch END INTO STRICT current_epoch
    FROM public.installation_settings WHERE id FOR SHARE;
  IF (NEW.hosted_plan->>'writerEpoch')::bigint IS DISTINCT FROM current_epoch THEN
    RAISE EXCEPTION 'notesapp: the hosted plan writer epoch changed' USING ERRCODE = '40001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.notesapp_require_hosted_plan_writer() FROM PUBLIC;
CREATE TRIGGER notesapp_require_hosted_plan_writer
BEFORE UPDATE OF hosted_plan ON public.accounts
FOR EACH ROW WHEN (NEW.hosted_plan IS NOT NULL)
EXECUTE FUNCTION public.notesapp_require_hosted_plan_writer();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_set_hosted_plan(
  p_account uuid, p_revision bigint, p_standing public.account_standing,
  p_removal_at timestamptz, p_limit bigint, p_text bigint, p_transfer bigint,
  p_download bigint, p_teams boolean, p_collaboration boolean,
  p_member_limit integer, p_plan_limits jsonb, p_source bigint, p_plan jsonb,
  p_writer_epoch bigint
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
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_set_hosted_plan(uuid, bigint, public.account_standing, timestamptz, bigint, bigint, bigint, bigint, boolean, boolean, integer, jsonb, bigint, jsonb, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_set_hosted_plan(uuid, bigint, public.account_standing, timestamptz, bigint, bigint, bigint, bigint, boolean, boolean, integer, jsonb, bigint, jsonb, bigint) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_set_hosted_plan(
  p_account uuid, p_revision bigint, p_standing public.account_standing,
  p_removal_at timestamptz, p_limit bigint, p_text bigint, p_transfer bigint,
  p_download bigint, p_teams boolean, p_collaboration boolean,
  p_member_limit integer, p_plan_limits jsonb, p_source bigint, p_plan jsonb
)
RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE outcome WHEN 'writer_fenced' THEN 'changed' ELSE outcome END
    FROM public.notesapp_set_hosted_plan(
      p_account, p_revision, p_standing, p_removal_at, p_limit, p_text, p_transfer,
      p_download, p_teams, p_collaboration, p_member_limit, p_plan_limits, p_source,
      p_plan, NULL::bigint
    ) AS write(outcome);
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 68; $$;
