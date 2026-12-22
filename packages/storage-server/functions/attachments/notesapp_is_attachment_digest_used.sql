-- Whether another live object of the workspace still needs the shared file of
-- one digest.
CREATE OR REPLACE FUNCTION public.notesapp_is_attachment_digest_used(p_workspace_id uuid, p_digest text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT EXISTS (
			SELECT 1 FROM public.attachment_objects
			WHERE workspace_id = p_workspace_id
			  AND digest = p_digest
			  AND state != 'unavailable'
		);
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_is_attachment_digest_used(uuid, text) TO notesapp_app;
