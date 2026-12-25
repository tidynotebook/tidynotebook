-- Whether the folder of a link still has a note, apart from the notes p_except
-- that came with the present change. In a rename that comes in parts, a note
-- that came after the first part left belongs to a new folder with the old
-- name, so it does not count.
CREATE OR REPLACE FUNCTION public.notesapp_folder_keeps_notes(p_workspace_id uuid, p_publication_id uuid, p_except uuid[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	WITH link AS (
		SELECT p.scope_path || '/' AS prefix,
			greatest(coalesce(p.folder_since, p.created_at),
				clock_timestamp() - interval '15 minutes') AS since
		FROM public.publications p
		WHERE p.workspace_id = p_workspace_id AND p.id = p_publication_id
			AND public.notesapp_member_role(p_workspace_id) IN ('owner', 'admin', 'editor')
	), first_left AS (
		SELECT min(s.left_at) AS at
		FROM link l
		JOIN LATERAL (
			SELECT DISTINCT r.file_id FROM public.changesets c
			JOIN public.revisions r
				ON r.workspace_id = c.workspace_id AND r.changeset_id = c.id
			JOIN public.files f
				ON f.workspace_id = r.workspace_id AND f.id = r.file_id AND f.kind = 'note'
			WHERE c.workspace_id = p_workspace_id AND c.server_time > l.since
				AND (r.deleted OR NOT starts_with(r.path, l.prefix))
		) recent ON true
		CROSS JOIN LATERAL public.notesapp_note_places(p_workspace_id, recent.file_id, l.since) s
		WHERE NOT s.deleted AND starts_with(s.path, l.prefix)
			AND (s.next_deleted OR NOT starts_with(s.next_path, l.prefix))
			AND s.left_at > l.since
	)
	SELECT EXISTS (
		SELECT 1 FROM link l
		CROSS JOIN first_left o
		JOIN public.files f ON f.workspace_id = p_workspace_id
			AND f.kind = 'note' AND NOT f.deleted AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, l.prefix) AND f.id <> ALL(p_except)
		WHERE o.at IS NULL OR EXISTS (
			SELECT 1 FROM public.notesapp_note_places(p_workspace_id, f.id, o.at) s
			WHERE NOT s.deleted AND starts_with(s.path, l.prefix)
				AND s.came_at < o.at AND (s.left_at IS NULL OR s.left_at >= o.at)
		)
	)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_folder_keeps_notes(uuid, uuid, uuid[]) TO notesapp_app;
