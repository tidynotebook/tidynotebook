-- The expiry sweep names each account whose trial it ended, so the server can
-- send one trial.ended event for each. The integer function keeps its answer,
-- so a server of the previous version can still run the sweep in a rollout.
CREATE OR REPLACE FUNCTION public.notesapp_expire_account_trials_listed() RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE candidate uuid; ended uuid[] := ARRAY[]::uuid[];
BEGIN
 IF NOT public.notesapp_is_operator() THEN
   RAISE EXCEPTION 'notesapp: only the operator can expire trials' USING ERRCODE = '42501';
 END IF;
 PERFORM public.notesapp_lock_installation();
 IF NOT public.notesapp_scheduled_access_enabled() THEN RETURN ended; END IF;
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
   IF FOUND THEN ended := ended || candidate; END IF;
 END LOOP;
 RETURN ended;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_expire_account_trials_listed() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_expire_account_trials_listed() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_expire_account_trials() RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
 SELECT cardinality(public.notesapp_expire_account_trials_listed());
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 80; $$;
