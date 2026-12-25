-- Whether each live note of the folder p_folder was live at the same place
-- below the folder p_former before p_before, and left it after p_after. With a
-- device, a change of this account and device took it away from there.
CREATE OR REPLACE FUNCTION public.notesapp_notes_were_in_folder(p_workspace_id uuid, p_folder text, p_former text, p_after timestamp with time zone, p_before timestamp with time zone, p_account_id uuid, p_device_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
	SELECT NOT EXISTS (
		SELECT 1 FROM public.files f
		WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
			AND NOT f.deleted AND f.head_revision_id IS NOT NULL
			AND starts_with(f.path, p_folder || '/')
			AND NOT EXISTS (
				SELECT 1 FROM public.notesapp_note_places(f.workspace_id, f.id) p
				WHERE NOT p.deleted
					AND p.path = p_former || substr(f.path, length(p_folder) + 1)
					AND (p.next_deleted OR p.next_path <> p.path)
					AND p.came_at < p_before AND p.left_at > p_after
					AND (p_device_id IS NULL
						OR (p.left_by = p_account_id AND p.left_with = p_device_id))
			)
	)
$function$;
