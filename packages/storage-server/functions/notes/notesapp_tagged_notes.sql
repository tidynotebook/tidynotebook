-- The live notes that have one tag, by path, after the place of a page. It
-- checks the member one time, for the reason that `notesapp_tags` states. The empty key is no tag.
CREATE OR REPLACE FUNCTION public.notesapp_tagged_notes(p_workspace_id uuid, p_key text, p_after_path text, p_after_file_id uuid, p_limit integer)
 RETURNS TABLE(file_id uuid, path text, revision_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT f.id, f.path, t.revision_id
      FROM public.note_tags t
      JOIN public.files f
        ON f.workspace_id = t.workspace_id AND f.id = t.file_id
       AND f.head_revision_id = t.revision_id AND NOT f.deleted
     WHERE t.workspace_id = p_workspace_id AND t.key = p_key AND t.key <> ''
       AND (p_after_path IS NULL OR (f.path, f.id) > (p_after_path, p_after_file_id))
     ORDER BY f.path, f.id
     LIMIT least(greatest(p_limit, 1), 1000);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_tagged_notes(uuid, text, text, uuid, integer) TO notesapp_app;
