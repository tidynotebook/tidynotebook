-- Deletes the counters whose window started before an instant. The hourly
-- maintenance calls it, so the table holds recent keys only.
CREATE OR REPLACE FUNCTION public.notesapp_prune_attempts(p_before timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		removed integer;
	BEGIN
		DELETE FROM public.attempt_counters WHERE window_started_at < p_before;
		GET DIAGNOSTICS removed = ROW_COUNT;
		RETURN removed;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_prune_attempts(timestamp with time zone) TO notesapp_app;
