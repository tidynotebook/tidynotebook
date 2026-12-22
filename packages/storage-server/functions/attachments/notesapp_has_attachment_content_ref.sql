-- Whether any content row still names one attachment object.
CREATE OR REPLACE FUNCTION public.notesapp_has_attachment_content_ref(p_workspace_id uuid, p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT EXISTS (
			SELECT 1 FROM public.contents
			WHERE workspace_id = p_workspace_id AND object_id = p_id
		);
	$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_has_attachment_content_ref(uuid, uuid) TO notesapp_app;
