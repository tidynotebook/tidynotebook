-- Refuses a write of the runtime role to a workspace whose owner is locked,
-- or to an account that is locked, with NA004.
--
-- The first argument names the column that holds the workspace or the
-- account, and the second names which of the two it is. The function is not
-- a security definer on purpose: `current_user` is then the role of the
-- statement. A write that a function of the schema owner makes, such as the
-- removal of an account, passes here, and each such function that a locked
-- account could reach checks the standing itself.
CREATE OR REPLACE FUNCTION public.notesapp_guard_locked_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		written jsonb;
		target uuid;
	BEGIN
		IF current_user IS DISTINCT FROM 'notesapp_app' THEN
			IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
			RETURN NEW;
		END IF;
		IF TG_OP = 'DELETE' THEN
			written := to_jsonb(OLD);
		ELSE
			written := to_jsonb(NEW);
		END IF;
		target := (written ->> TG_ARGV[0])::uuid;
		IF (TG_ARGV[1] = 'account' AND NOT public.notesapp_account_writable(target))
			OR (TG_ARGV[1] = 'workspace'
				AND NOT public.notesapp_workspace_writable(target)) THEN
			RAISE EXCEPTION 'notesapp: the owner account is locked'
				USING ERRCODE = 'NA004';
		END IF;
		IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
		RETURN NEW;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_guard_locked_write() TO notesapp_app;
