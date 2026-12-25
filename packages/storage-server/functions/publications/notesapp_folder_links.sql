-- The open folder links of a workspace. Each member who can change notes gets
-- them, because a link follows a rename by a member who cannot publish.
CREATE OR REPLACE FUNCTION public.notesapp_folder_links(p_workspace_id uuid)
 RETURNS TABLE(publication_id uuid, scope_path text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT p.id, p.scope_path
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id
		AND public.notesapp_member_role(p_workspace_id) IN ('owner', 'admin', 'editor')
		AND p.scope_kind = 'folder' AND p.folder_left_at IS NULL
		AND p.revoked_at IS NULL AND p.taken_down_at IS NULL
		AND (p.expires_at IS NULL OR p.expires_at > clock_timestamp())
	ORDER BY p.created_at, p.id
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_folder_links(uuid) TO notesapp_app;
