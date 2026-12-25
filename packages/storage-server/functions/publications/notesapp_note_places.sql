-- Each place where a note was at p_after or later, and when and with which
-- device it went on from there. A changeset can hold more than one revision of
-- a note, and only the last one was ever visible.
CREATE OR REPLACE FUNCTION public.notesapp_note_places(p_workspace_id uuid, p_file_id uuid, p_after timestamp with time zone)
 RETURNS TABLE(path text, deleted boolean, came_at timestamp with time zone, next_path text, next_deleted boolean, left_at timestamp with time zone, left_by uuid, left_with text)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT r.path, r.deleted, c.server_time,
		lead(r.path) OVER later, lead(r.deleted) OVER later,
		lead(c.server_time) OVER later,
		lead(c.actor_account_id) OVER later, lead(c.device_id) OVER later
	FROM public.revisions r
	JOIN public.changesets c
		ON c.workspace_id = r.workspace_id AND c.id = r.changeset_id
	WHERE r.workspace_id = p_workspace_id AND r.file_id = p_file_id
		AND r.server_time >= coalesce((
			SELECT max(b.server_time) FROM public.revisions b
			WHERE b.workspace_id = p_workspace_id AND b.file_id = p_file_id
				AND b.server_time <= p_after
		), '-infinity')
		AND NOT EXISTS (
			SELECT 1 FROM public.revision_parents e
			JOIN public.revisions n
				ON n.workspace_id = e.workspace_id AND n.id = e.child_id
			WHERE e.workspace_id = r.workspace_id AND e.parent_id = r.id
				AND n.changeset_id = r.changeset_id
		)
	WINDOW later AS (ORDER BY c.cursor)
$function$;
