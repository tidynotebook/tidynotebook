-- Takes an open folder link to the new name of its folder, or closes it. The
-- caller knows that the last note left the folder. The link goes to p_folder
-- only when each live note there was on the link, and left the old folder in
-- the last 15 minutes with a change of this account and device. A folder above
-- the old one is no new name of it, and a note in Trash there can come back.
CREATE OR REPLACE FUNCTION public.notesapp_follow_folder(p_workspace_id uuid, p_publication_id uuid, p_folder text, p_device_id text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
	v_former text;
	v_since timestamptz;
	v_now timestamptz := clock_timestamp();
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes moves a folder link'
			USING ERRCODE = '42501';
	END IF;
	SELECT p.scope_path, coalesce(p.folder_since, p.created_at) INTO v_former, v_since
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NULL
	FOR UPDATE;
	IF v_former IS NULL THEN
		RETURN;
	END IF;
	IF p_folder <> '' AND NOT starts_with(v_former, p_folder || '/') AND NOT EXISTS (
		SELECT 1 FROM public.files f
		WHERE f.workspace_id = p_workspace_id AND f.kind = 'note' AND f.deleted
			AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, p_folder || '/')
	) AND public.notesapp_notes_were_in_folder(
		p_workspace_id, p_folder, v_former,
		greatest(v_since, v_now - interval '15 minutes'), 'infinity',
		public.notesapp_current_account(), p_device_id
	) THEN
		UPDATE public.publications
		SET scope_path = p_folder, folder_since = v_now
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	ELSE
		UPDATE public.publications SET folder_left_at = v_now
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	END IF;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_follow_folder(uuid, uuid, text, text) TO notesapp_app;
