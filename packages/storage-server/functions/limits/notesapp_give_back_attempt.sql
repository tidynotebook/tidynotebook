-- Takes one attempt off the count of one key, for work that was counted and
-- then did not happen. The window keeps its start.
CREATE OR REPLACE FUNCTION public.notesapp_give_back_attempt(p_key text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		UPDATE public.attempt_counters SET count = count - 1
			WHERE key = p_key AND count > 0
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_give_back_attempt(text) TO notesapp_app;
