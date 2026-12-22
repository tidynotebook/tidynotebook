-- The mark claims one row for one reclaim run. `reclaimed_at` records that
-- the bytes of the row were handled, so the row is never claimed again.
CREATE OR REPLACE FUNCTION public.notesapp_mark_attachment_unavailable(p_workspace_id uuid, p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
	DECLARE
		v_updated boolean := false;
	BEGIN
		UPDATE public.attachment_objects
		SET state = 'unavailable', reclaimed_at = clock_timestamp()
		WHERE workspace_id = p_workspace_id AND id = p_id
		  AND reclaimed_at IS NULL;
		GET DIAGNOSTICS v_updated = ROW_COUNT;
		RETURN v_updated;
	END;
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_mark_attachment_unavailable(uuid, uuid) TO notesapp_app;
