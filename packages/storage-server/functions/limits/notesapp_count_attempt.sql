-- Counts one attempt against one key and answers the count and the time left
-- in the window, in milliseconds. One statement does the whole change, so two
-- processes that count one key at the same time both count: the second waits
-- on the row lock of the first and adds to its result. A window that ended
-- starts again at one.
CREATE OR REPLACE FUNCTION public.notesapp_count_attempt(p_key text, p_window_ms integer)
 RETURNS TABLE(current integer, ttl_ms integer)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		INSERT INTO public.attempt_counters AS c (key, count, window_started_at)
		VALUES (p_key, 1, clock_timestamp())
		ON CONFLICT (key) DO UPDATE SET
			count = CASE
				WHEN c.window_started_at + p_window_ms * interval '1 millisecond'
					<= clock_timestamp() THEN 1
				ELSE c.count + 1 END,
			window_started_at = CASE
				WHEN c.window_started_at + p_window_ms * interval '1 millisecond'
					<= clock_timestamp() THEN clock_timestamp()
				ELSE c.window_started_at END
		RETURNING c.count,
			greatest(0, p_window_ms - (extract(epoch FROM clock_timestamp()
				- c.window_started_at) * 1000)::integer)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_count_attempt(text, integer) TO notesapp_app;
