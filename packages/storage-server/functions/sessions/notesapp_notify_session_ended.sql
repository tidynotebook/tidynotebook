CREATE OR REPLACE FUNCTION public.notesapp_notify_session_ended()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		ended text;
	BEGIN
		FOR ended IN SELECT DISTINCT r.id FROM removed r ORDER BY 1 LOOP
			PERFORM pg_notify('notesapp_sync', 's:' || ended);
		END LOOP;
		RETURN NULL;
	END
	$function$;
