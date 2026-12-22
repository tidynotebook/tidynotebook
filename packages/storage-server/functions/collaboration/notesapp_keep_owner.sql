-- A workspace always keeps an owner.
--
-- The guard is the database side of the last owner rule. A policy sees one row
-- at a time and cannot count the remaining owners, so the rule needs a
-- trigger. Workspace deletion sets `notesapp.purge`, exactly like the
-- immutability trigger, because it removes the whole workspace.
CREATE OR REPLACE FUNCTION public.notesapp_keep_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF current_setting('notesapp.purge', true) = 'on' THEN
			RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
		END IF;
		IF OLD.role <> 'owner' THEN
			RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
		END IF;
		IF TG_OP = 'UPDATE' AND NEW.role = 'owner' THEN
			RETURN NEW;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM public.memberships m
			WHERE m.workspace_id = OLD.workspace_id
				AND m.role = 'owner'
				AND m.account_id <> OLD.account_id
		) THEN
			RAISE EXCEPTION 'notesapp: a workspace must keep at least one owner'
				USING ERRCODE = '23514';
		END IF;
		RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_keep_owner() TO PUBLIC;
