-- Removes the rows of the challenges that expired before the cutoff, and
-- answers how many. An expired challenge counts for nothing anyway.
CREATE OR REPLACE FUNCTION public.notesapp_prune_challenges(p_cutoff timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_removed integer;
	BEGIN
		DELETE FROM public.used_challenges WHERE expires_at < p_cutoff;
		GET DIAGNOSTICS v_removed = ROW_COUNT;
		RETURN v_removed;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_prune_challenges(timestamp with time zone) TO notesapp_app;
