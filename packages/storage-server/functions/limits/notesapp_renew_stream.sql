-- Moves the expiry of a live reservation. False means it expired or was
-- released, and the stream it held must stop.
CREATE OR REPLACE FUNCTION public.notesapp_renew_stream(p_id uuid, p_ttl_ms integer)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		WITH renewed AS (
			UPDATE public.stream_reservations
				SET expires_at = clock_timestamp() + p_ttl_ms * interval '1 millisecond'
				WHERE id = p_id AND expires_at > clock_timestamp()
				RETURNING id)
		SELECT EXISTS (SELECT 1 FROM renewed)
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_renew_stream(uuid, integer) TO notesapp_app;
