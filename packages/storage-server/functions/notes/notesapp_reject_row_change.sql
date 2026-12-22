-- Rows are immutable. The runtime role holds no UPDATE or DELETE right on the
-- tables that use this trigger, so it cannot reach the trigger at all. A role
-- that does hold those rights, such as the schema owner during an explicit
-- purge, must set `notesapp.purge` inside its transaction first.
CREATE OR REPLACE FUNCTION public.notesapp_reject_row_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF current_setting('notesapp.purge', true) = 'on' THEN
			IF TG_OP = 'DELETE' THEN
				RETURN OLD;
			END IF;
			RETURN NEW;
		END IF;
		RAISE EXCEPTION 'notesapp: % on table % is rejected because its rows are immutable', TG_OP, TG_TABLE_NAME
			USING ERRCODE = '23001';
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_reject_row_change() TO PUBLIC;
