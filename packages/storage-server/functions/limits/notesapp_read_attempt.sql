-- Answers the count of one key in its window without counting an attempt.
CREATE OR REPLACE FUNCTION public.notesapp_read_attempt(p_key text, p_window_ms integer)
 RETURNS TABLE(current integer, ttl_ms integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT c.count,
			greatest(0, p_window_ms - (extract(epoch FROM clock_timestamp()
				- c.window_started_at) * 1000)::integer)
		FROM public.attempt_counters c
		WHERE c.key = p_key
			AND c.window_started_at + p_window_ms * interval '1 millisecond'
				> clock_timestamp()
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_read_attempt(text, integer) TO notesapp_app;
