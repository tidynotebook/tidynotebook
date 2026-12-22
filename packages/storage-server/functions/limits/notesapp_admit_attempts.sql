-- Admits one attempt against several keys, such as the address and the
-- account of one ingest batch, or against none of them. A key at its maximum
-- refuses the admission before any lock or write, so a caller over a limit
-- costs one read. Otherwise each key takes a transaction advisory lock in
-- key order, which serializes two admissions that share a key with no row
-- and no deadlock. The limits are checked again under the locks, and only an
-- admission that passes them writes: a refusal leaves no row behind.
CREATE OR REPLACE FUNCTION public.notesapp_admit_attempts(p_keys text[], p_maxes integer[], p_window_ms integer)
 RETURNS TABLE(admitted boolean, ttl_ms integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_admit_attempts(text[], integer[], integer) TO notesapp_app;
