-- Gives back a notice that a run claimed and whose mail did not go, so the
-- next run sends it. It moves the count back only from the claimed value.
CREATE OR REPLACE FUNCTION public.notesapp_release_removal_notice(p_account_id uuid, p_notices integer, p_removal_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	BEGIN
		IF NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the operator releases a notice'
				USING ERRCODE = '42501';
		END IF;
		UPDATE public.accounts SET removal_notices = p_notices - 1
		WHERE id = p_account_id
			AND removal_at = p_removal_at
			AND removal_notices = p_notices
			AND removed_at IS NULL;
		RETURN FOUND;
	END
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_release_removal_notice(uuid, integer, timestamp with time zone) TO notesapp_app;
