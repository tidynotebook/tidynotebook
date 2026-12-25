-- Opens a folder link that closed when the notes left, because notes came back.
-- It stays closed when the folder has a live note that was not on the link in
-- the 15 minutes before it closed, or when the workspace has p_limit links.
CREATE OR REPLACE FUNCTION public.notesapp_open_folder_again(p_workspace_id uuid, p_publication_id uuid, p_limit integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes opens a folder link again'
			USING ERRCODE = '42501';
	END IF;
	UPDATE public.publications p
	SET folder_left_at = NULL, folder_since = clock_timestamp()
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NOT NULL
		AND (p.expires_at IS NULL OR p.expires_at > clock_timestamp())
		AND (
			SELECT count(*) FROM public.publications o
			WHERE o.workspace_id = p_workspace_id
				AND o.revoked_at IS NULL AND o.folder_left_at IS NULL
		) < p_limit
		AND public.notesapp_notes_were_in_folder(
			p_workspace_id, p.scope_path, p.scope_path,
			greatest(coalesce(p.folder_since, p.created_at),
				p.folder_left_at - interval '15 minutes'),
			p.folder_left_at, NULL, NULL);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_open_folder_again(uuid, uuid, integer) TO notesapp_app;
