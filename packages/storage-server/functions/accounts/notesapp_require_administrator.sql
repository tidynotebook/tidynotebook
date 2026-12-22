-- Refuses a transaction that is not an enabled administrator.
CREATE OR REPLACE FUNCTION public.notesapp_require_administrator()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_administrator() THEN
			RAISE EXCEPTION 'notesapp: only an administrator can do this'
				USING ERRCODE = '42501';
		END IF;
	END
	$function$;
