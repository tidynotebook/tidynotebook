-- Moves or closes an open folder link after a change that took notes out of its
-- folder, or put the notes p_arrived in it.
--
-- The link goes to p_folder only when each live note there was on the link, and
-- left the old folder in the last 15 minutes with a change of this account and
-- device. A folder above the old one is no new name of it, and a note in Trash
-- there can come back. A note that was in the old folder before the first of
-- these notes left holds the link. A later one belongs to a new folder with the
-- old name, except when this device put it there before its last note left. The
-- person then still uses the old folder.
--
-- A link that does not move stays open. When its folder has no notes, the first
-- notes that come must be its own. Another note closes it, and it stays closed.
CREATE OR REPLACE FUNCTION public.notesapp_follow_folder(p_workspace_id uuid, p_publication_id uuid, p_folder text, p_device_id text, p_arrived uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
DECLARE
	v_former text;
	v_since timestamptz;
	v_empty boolean;
	v_recent timestamptz;
	v_first_left timestamptz;
	v_last_left timestamptz;
	v_left bigint;
	v_here uuid[];
	v_there uuid[];
BEGIN
	IF coalesce(public.notesapp_member_role(p_workspace_id), '') NOT IN ('owner', 'admin', 'editor') THEN
		RAISE EXCEPTION 'notesapp: only a member who can change notes moves a folder link'
			USING ERRCODE = '42501';
	END IF;
	SELECT p.scope_path, coalesce(p.folder_since, p.created_at), p.folder_empty
	INTO v_former, v_since, v_empty
	FROM public.publications p
	WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
		AND p.scope_kind = 'folder' AND p.revoked_at IS NULL
		AND p.taken_down_at IS NULL AND p.folder_left_at IS NULL
	FOR UPDATE;
	IF NOT FOUND THEN
		RETURN;
	END IF;

	v_recent := greatest(v_since, clock_timestamp() - interval '15 minutes');
	v_here := ARRAY(
		SELECT f.id FROM public.files f
		WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
			AND NOT f.deleted AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, v_former || '/')
	);
	IF p_folder <> '' AND NOT starts_with(v_former, p_folder || '/') AND NOT EXISTS (
		SELECT 1 FROM public.files f
		WHERE f.workspace_id = p_workspace_id AND f.kind = 'note' AND f.deleted
			AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, p_folder || '/')
	) AND NOT EXISTS (
		-- Such a note holds the link, and this answer needs no history.
		SELECT 1 FROM public.files f
		JOIN public.revisions r
			ON r.workspace_id = f.workspace_id AND r.id = f.head_revision_id
		WHERE f.workspace_id = p_workspace_id AND f.id = ANY(v_here)
			AND r.server_time < v_recent
	) THEN
		v_there := ARRAY(
			SELECT f.id FROM public.files f
			WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
				AND NOT f.deleted AND f.head_revision_id IS NOT NULL
				AND starts_with(f.path, p_folder || '/')
		);
		SELECT min(o.left_at), max(o.left_at), count(*)
		INTO v_first_left, v_last_left, v_left
		FROM (
			SELECT max(s.left_at) AS left_at
			FROM public.notesapp_note_stays(p_workspace_id, v_there, v_former, v_recent) s
			WHERE s.went_out AND s.left_at > v_recent
				AND s.left_by = public.notesapp_current_account()
				AND s.left_with = p_device_id
			GROUP BY s.file_id
		) o;
		IF v_left > 0 AND v_left = cardinality(v_there) AND NOT EXISTS (
			SELECT 1
			FROM public.notesapp_note_stays(p_workspace_id, v_here, v_former, v_first_left) s
			WHERE s.came_at < v_first_left
				AND (s.left_at IS NULL OR s.left_at >= v_first_left)
		) AND NOT EXISTS (
			-- This device put a note here before its last note left, or wrote a new one
			-- in the same change: no rename. A note that comes from another folder in
			-- the same change can be a second rename.
			SELECT 1 FROM public.revisions r
			JOIN public.changesets c
				ON c.workspace_id = r.workspace_id AND c.id = r.changeset_id
			WHERE r.workspace_id = p_workspace_id AND r.file_id = ANY(v_here)
				AND NOT r.deleted AND starts_with(r.path, v_former || '/')
				AND c.actor_account_id = public.notesapp_current_account()
				AND c.device_id = p_device_id AND c.server_time >= v_first_left
				AND (c.server_time < v_last_left OR NOT EXISTS (
					SELECT 1 FROM public.revisions o
					WHERE o.workspace_id = r.workspace_id AND o.file_id = r.file_id
						AND o.server_time < v_last_left
				))
		) THEN
			UPDATE public.publications
			SET scope_path = p_folder, folder_since = clock_timestamp(), folder_empty = false
			WHERE workspace_id = p_workspace_id AND id = p_publication_id;
			RETURN;
		END IF;
	END IF;

	IF cardinality(p_arrived) > 0 AND v_here <@ p_arrived AND cardinality(p_arrived) > (
		SELECT count(DISTINCT s.file_id)
		FROM public.notesapp_note_stays(p_workspace_id, p_arrived, v_former, v_since) s
		WHERE s.left_at > v_since
	) AND (NOT v_empty OR EXISTS (
		-- A server without this rule does not clear `folder_empty`.
		SELECT 1 FROM public.revisions r
		JOIN public.files f
			ON f.workspace_id = r.workspace_id AND f.id = r.file_id AND f.kind = 'note'
		WHERE r.workspace_id = p_workspace_id AND r.server_time > v_since
			AND NOT r.deleted AND starts_with(r.path, v_former || '/')
			AND r.file_id <> ALL(p_arrived)
	)) THEN
		UPDATE public.publications SET folder_left_at = clock_timestamp()
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	ELSIF v_empty THEN
		UPDATE public.publications SET folder_empty = false
		WHERE workspace_id = p_workspace_id AND id = p_publication_id;
	END IF;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_follow_folder(uuid, uuid, text, text, uuid[]) TO notesapp_app;
