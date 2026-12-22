-- Refuses a change that leaves the installation with no enabled
-- administrator. The caller holds the installation lock, so two
-- administrators who demote each other at the same time are ordered and the
-- second one reads the count that the first one left.
CREATE OR REPLACE FUNCTION public.notesapp_keep_administrator(p_account_id uuid, p_role public.installation_role, p_state public.account_state, p_removed boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		was_admin boolean;
	BEGIN
		SELECT a.installation_role = 'administrator' AND a.state = 'enabled'
			INTO was_admin
		FROM public.accounts a
		WHERE a.id = p_account_id AND a.removed_at IS NULL;
		IF was_admin IS NOT TRUE THEN
			RETURN;
		END IF;
		IF NOT p_removed AND p_role = 'administrator' AND p_state = 'enabled' THEN
			RETURN;
		END IF;
		IF NOT EXISTS (
			SELECT 1 FROM public.accounts a
			WHERE a.id <> p_account_id
				AND a.installation_role = 'administrator'
				AND a.state = 'enabled'
				AND a.removed_at IS NULL
		) THEN
			RAISE EXCEPTION 'notesapp: the installation keeps one enabled administrator'
				USING ERRCODE = 'NA002';
		END IF;
	END
	$function$;
