-- Deletes the reservations that expired, which a stopped process left. The
-- hourly maintenance calls it.
CREATE OR REPLACE FUNCTION public.notesapp_prune_streams()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		removed integer;
	BEGIN
		DELETE FROM public.stream_reservations
			WHERE expires_at <= clock_timestamp();
		GET DIAGNOSTICS removed = ROW_COUNT;
		RETURN removed;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_prune_streams() TO notesapp_app;
