-- Each time that one of the notes was live in a folder, at p_after or later. A
-- stay ends with the next change of the note, and `went_out` tells whether that
-- change took it out of the folder. A changeset can hold more than one revision
-- of a note, and only the last one was ever visible. It takes all the notes at
-- once, because a call for each note of a large folder is slow.
CREATE OR REPLACE FUNCTION public.notesapp_note_stays(p_workspace_id uuid, p_file_ids uuid[], p_folder text, p_after timestamp with time zone)
 RETURNS TABLE(file_id uuid, came_at timestamp with time zone, left_at timestamp with time zone, left_by uuid, left_with text, went_out boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT s.file_id, s.came_at, s.left_at, s.left_by, s.left_with, NOT s.next_inside
	FROM (
		SELECT r.file_id, c.server_time AS came_at, i.inside,
			lead(c.server_time) OVER later AS left_at,
			lead(c.actor_account_id) OVER later AS left_by,
			lead(c.device_id) OVER later AS left_with,
			lead(i.inside) OVER later AS next_inside
		FROM unnest(p_file_ids) n(file_id)
		CROSS JOIN LATERAL (
			SELECT coalesce(max(b.server_time), '-infinity') AS at
			FROM public.revisions b
			WHERE b.workspace_id = p_workspace_id AND b.file_id = n.file_id
				AND b.server_time < p_after
		) start
		JOIN public.revisions r
			ON r.workspace_id = p_workspace_id AND r.file_id = n.file_id
			AND r.server_time >= start.at
		JOIN public.changesets c
			ON c.workspace_id = r.workspace_id AND c.id = r.changeset_id
		CROSS JOIN LATERAL (
			SELECT NOT r.deleted AND starts_with(r.path, p_folder || '/') AS inside
		) i
		WHERE NOT EXISTS (
			SELECT 1 FROM public.revision_parents e
			JOIN public.revisions n
				ON n.workspace_id = e.workspace_id AND n.id = e.child_id
			WHERE e.workspace_id = r.workspace_id AND e.parent_id = r.id
				AND n.changeset_id = r.changeset_id
		)
		WINDOW later AS (PARTITION BY r.file_id ORDER BY c.cursor)
	) s
	WHERE s.inside
$function$;
