ALTER TABLE "account_preferences" ADD COLUMN "usage_analytics" boolean DEFAULT true NOT NULL;--> statement-breakpoint

-- Whether an account allows product analytics events. The default matches
-- defaultUsageAnalytics in packages/core. The installation sends no event
-- unless its operator turns analytics on, so the default changes nothing on
-- an installation that keeps it off.
--
-- The analytics recorder checks the accounts of a batch outside any request
-- transaction, where the row policy shows no row, before each send attempt.
-- These functions answer which accounts allow analytics now and nothing
-- else. A removed or unknown account allows nothing.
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
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.id FROM public.accounts a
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
-- costs one read and does not hold the row of its key. Otherwise the keys are
-- locked in key order, so two admissions that share a key cannot deadlock,
-- and checked again under the lock before every key counts one more.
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
	BEGIN
		IF cardinality(p_keys) IS DISTINCT FROM cardinality(p_maxes) THEN
			RAISE EXCEPTION 'Each key of an admission needs one maximum.';
		END IF;
		SELECT max(greatest(0, p_window_ms - (extract(epoch FROM clock_timestamp()
				- c.window_started_at) * 1000)::integer))
			INTO refused_ms
			FROM public.attempt_counters c
			JOIN unnest(p_keys, p_maxes) AS l(key, max_count) ON l.key = c.key
			WHERE c.window_started_at + p_window_ms * interval '1 millisecond'
					> clock_timestamp()
				AND c.count >= l.max_count;
		IF refused_ms IS NOT NULL THEN
			RETURN QUERY SELECT false, refused_ms;
			RETURN;
		END IF;
		FOR target IN SELECT DISTINCT k FROM unnest(p_keys) AS k ORDER BY k LOOP
			PERFORM 1 FROM public.attempt_counters c
				WHERE c.key = target FOR UPDATE;
			IF NOT FOUND THEN
				INSERT INTO public.attempt_counters (key, count, window_started_at)
					VALUES (target, 0, clock_timestamp())
					ON CONFLICT (key) DO NOTHING;
				PERFORM 1 FROM public.attempt_counters c
					WHERE c.key = target FOR UPDATE;
			END IF;
		END LOOP;
		SELECT max(greatest(0, p_window_ms - (extract(epoch FROM clock_timestamp()
				- c.window_started_at) * 1000)::integer))
			INTO refused_ms
			FROM public.attempt_counters c
			JOIN unnest(p_keys, p_maxes) AS l(key, max_count) ON l.key = c.key
			WHERE c.window_started_at + p_window_ms * interval '1 millisecond'
					> clock_timestamp()
				AND c.count >= l.max_count;
		IF refused_ms IS NOT NULL THEN
			RETURN QUERY SELECT false, refused_ms;
			RETURN;
		END IF;
		UPDATE public.attempt_counters c SET
			count = CASE
				WHEN c.window_started_at + p_window_ms * interval '1 millisecond'
					<= clock_timestamp() THEN 1
				ELSE c.count + 1 END,
			window_started_at = CASE
				WHEN c.window_started_at + p_window_ms * interval '1 millisecond'
					<= clock_timestamp() THEN clock_timestamp()
				ELSE c.window_started_at END
			WHERE c.key = ANY (p_keys);
		RETURN QUERY SELECT true, 0;
	END
	$$;
REVOKE ALL ON FUNCTION public.notesapp_admit_attempts(text[], integer[], integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.notesapp_admit_attempts(text[], integer[], integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 78; $$;
