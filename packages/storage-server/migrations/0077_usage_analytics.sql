ALTER TABLE "account_preferences" ADD COLUMN "usage_analytics" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD COLUMN "usage_analytics_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD COLUMN "usage_analytics_period" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint

-- The current period in which an account allows analytics. A change from off
-- to on starts a new period. `usage_analytics_since` is its start, so an
-- event that the server captured while the account was off is never sent
-- after it turns on again. Null means that the account allowed analytics
-- from its start. `usage_analytics_period` is a random id of the period that
-- a browser sends with its events, so the server drops an event of an
-- earlier period or of another account. Only this trigger sets the two
-- columns: a new row starts with a new id and no start, and an update keeps
-- them unless it turns analytics on.
CREATE FUNCTION public.notesapp_usage_analytics_period()
RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.usage_analytics_since := NULL;
    NEW.usage_analytics_period := gen_random_uuid();
  ELSIF NEW.usage_analytics AND NOT OLD.usage_analytics THEN
    NEW.usage_analytics_since := clock_timestamp();
    NEW.usage_analytics_period := gen_random_uuid();
  ELSE
    NEW.usage_analytics_since := OLD.usage_analytics_since;
    NEW.usage_analytics_period := OLD.usage_analytics_period;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER account_preferences_usage_analytics_period
  BEFORE INSERT OR UPDATE ON public.account_preferences
  FOR EACH ROW EXECUTE FUNCTION public.notesapp_usage_analytics_period();
--> statement-breakpoint

-- Whether an account allows product analytics events. The default matches
-- defaultUsageAnalytics in packages/core. The installation sends no event
-- unless its operator turns analytics on, so the default changes nothing on
-- an installation that keeps it off.
--
-- The analytics recorder checks the accounts of a batch outside any request
-- transaction, where the row policy shows no row, before each send attempt.
-- These functions answer which accounts allow analytics now and nothing
-- else. A removed or unknown account allows nothing. An account without a
-- settings row has had no opt-in, and its account id names its period.
CREATE FUNCTION public.notesapp_usage_analytics_allowed(target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.accounts a
      LEFT JOIN public.account_preferences p ON p.account_id = a.id
      WHERE a.id = target AND a.removed_at IS NULL
        AND coalesce(p.usage_analytics, true)
  )
$$;
REVOKE ALL ON FUNCTION public.notesapp_usage_analytics_allowed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_analytics_allowed(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_usage_analytics_allowed_accounts(targets uuid[])
RETURNS TABLE (id uuid, since timestamptz, period uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.id, p.usage_analytics_since, coalesce(p.usage_analytics_period, a.id)
    FROM public.accounts a
    LEFT JOIN public.account_preferences p ON p.account_id = a.id
    WHERE a.id = ANY (targets) AND a.removed_at IS NULL
      AND coalesce(p.usage_analytics, true)
$$;
REVOKE ALL ON FUNCTION public.notesapp_usage_analytics_allowed_accounts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_usage_analytics_allowed_accounts(uuid[]) TO notesapp_app;
--> statement-breakpoint
-- Admits one attempt against several keys, such as the address and the
-- account of one ingest batch, or against none of them. A key at its maximum
-- refuses the admission before any lock or write, so a caller over a limit
-- costs one read. Otherwise each key takes a transaction advisory lock in
-- key order, which serializes two admissions that share a key with no row
-- and no deadlock. The limits are checked again under the locks, and only an
-- admission that passes them writes: a refusal leaves no row behind.
CREATE FUNCTION public.notesapp_admit_attempts(
	p_keys text[], p_maxes integer[], p_window_ms integer)
	RETURNS TABLE (admitted boolean, ttl_ms integer)
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	DECLARE
		refused_ms integer;
		target text;
		-- One reading of the clock decides every window of this admission.
		at_now timestamptz := clock_timestamp();
	BEGIN
		IF cardinality(p_keys) IS DISTINCT FROM cardinality(p_maxes) THEN
			RAISE EXCEPTION 'Each key of an admission needs one maximum.';
		END IF;
		SELECT max(greatest(0, p_window_ms - (extract(epoch FROM at_now
				- c.window_started_at) * 1000)::integer))
			INTO refused_ms
			FROM public.attempt_counters c
			JOIN unnest(p_keys, p_maxes) AS l(key, max_count) ON l.key = c.key
			WHERE c.window_started_at + p_window_ms * interval '1 millisecond'
					> at_now
				AND c.count >= l.max_count;
		IF refused_ms IS NOT NULL THEN
			RETURN QUERY SELECT false, refused_ms;
			RETURN;
		END IF;
		FOR target IN SELECT DISTINCT k FROM unnest(p_keys) AS k ORDER BY k LOOP
			PERFORM pg_advisory_xact_lock(
				hashtextextended('notesapp_admit_attempts:' || target, 0));
		END LOOP;
		at_now := clock_timestamp();
		SELECT max(greatest(0, p_window_ms - (extract(epoch FROM at_now
				- c.window_started_at) * 1000)::integer))
			INTO refused_ms
			FROM public.attempt_counters c
			JOIN unnest(p_keys, p_maxes) AS l(key, max_count) ON l.key = c.key
			WHERE c.window_started_at + p_window_ms * interval '1 millisecond'
					> at_now
				AND c.count >= l.max_count;
		IF refused_ms IS NOT NULL THEN
			RETURN QUERY SELECT false, refused_ms;
			RETURN;
		END IF;
		-- A key that a caller names twice counts once.
		INSERT INTO public.attempt_counters AS c (key, count, window_started_at)
			SELECT d.k, 1, at_now
			FROM (SELECT DISTINCT k FROM unnest(p_keys) AS k) AS d
			ON CONFLICT (key) DO UPDATE SET
				count = CASE
					WHEN c.window_started_at + p_window_ms * interval '1 millisecond'
						<= at_now THEN 1
					ELSE c.count + 1 END,
				window_started_at = CASE
					WHEN c.window_started_at + p_window_ms * interval '1 millisecond'
						<= at_now THEN at_now
					ELSE c.window_started_at END;
		RETURN QUERY SELECT true, 0;
	END
	$$;
REVOKE ALL ON FUNCTION public.notesapp_admit_attempts(text[], integer[], integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_admit_attempts(text[], integer[], integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 78; $$;
