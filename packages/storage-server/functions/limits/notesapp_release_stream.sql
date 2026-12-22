CREATE OR REPLACE FUNCTION public.notesapp_release_stream(p_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		DELETE FROM public.stream_reservations WHERE id = p_id
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_release_stream(uuid) TO notesapp_app;
