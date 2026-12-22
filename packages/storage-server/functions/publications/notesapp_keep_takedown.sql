-- A taken down link never opens again. The runtime role may write the
-- revocation of a link, so the database refuses a change of it once an
-- administrator took the link down.
CREATE OR REPLACE FUNCTION public.notesapp_keep_takedown()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF OLD.taken_down_at IS NOT NULL
			AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
				OR NEW.taken_down_at IS DISTINCT FROM OLD.taken_down_at) THEN
			RAISE EXCEPTION 'notesapp: a taken down link stays down'
				USING ERRCODE = '42501';
		END IF;
		RETURN NEW;
	END
	$function$;
