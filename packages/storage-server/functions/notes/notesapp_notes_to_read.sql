-- The number of live notes whose tags no server read yet for their newest
-- revision: notes of before the tags, and notes that an older server saved.
CREATE OR REPLACE FUNCTION public.notesapp_notes_to_read(p_workspace_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT count(*)::integer
    FROM public.files f
   WHERE public.notesapp_is_member(p_workspace_id)
     AND f.workspace_id = p_workspace_id AND f.kind = 'note'
     AND NOT f.deleted AND f.head_revision_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.note_tags t
        WHERE t.workspace_id = f.workspace_id AND t.file_id = f.id
          AND t.key = '' AND t.revision_id = f.head_revision_id
     );
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_notes_to_read(uuid) TO notesapp_app;
