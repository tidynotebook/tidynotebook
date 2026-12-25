-- Closes an open folder link when notes come into its empty folder, and notes
-- left the folder since the link opened it. A server without the rule of
-- notesapp_follow_folder left such a link open. The link stays open when only
-- its own notes come back.
CREATE OR REPLACE FUNCTION public.notesapp_check_filled_folder(p_workspace_id uuid, p_publication_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
	v_folder text;
	v_since timestamptz;
	v_left timestamptz;
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes checks a folder link'
			USING ERRCODE = '42501';
	END IF;
	SELECT p.scope_path, coalesce(p.folder_since, p.created_at) INTO v_folder, v_since
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NULL
	FOR UPDATE;
	SELECT max(p.left_at) INTO v_left
	FROM (
		SELECT DISTINCT r.file_id FROM public.revisions r
		WHERE r.workspace_id = p_workspace_id AND NOT r.deleted
			AND starts_with(r.path, v_folder || '/') AND r.path LIKE '%.md'
	) seen
	CROSS JOIN LATERAL public.notesapp_note_places(p_workspace_id, seen.file_id) p
	WHERE NOT p.deleted AND starts_with(p.path, v_folder || '/')
		AND (p.next_deleted OR NOT starts_with(p.next_path, v_folder || '/'))
		AND p.left_at > v_since;
	IF v_left IS NULL OR public.notesapp_notes_were_in_folder(
		p_workspace_id, v_folder, v_folder,
		greatest(v_since, v_left - interval '15 minutes'),
		v_left, NULL, NULL
	) THEN
		RETURN;
	END IF;
	UPDATE public.publications SET folder_left_at = v_left
	WHERE workspace_id = p_workspace_id AND id = p_publication_id;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_check_filled_folder(uuid, uuid) TO notesapp_app;
