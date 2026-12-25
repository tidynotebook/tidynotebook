-- The notes that a rename of a tag reads, in the order of their identifiers.
-- `remaining` counts the notes from this one to the end.
CREATE OR REPLACE FUNCTION public.notesapp_tag_rename_candidates(p_workspace_id uuid, p_key text, p_full integer, p_after uuid, p_limit integer)
 RETURNS TABLE(file_id uuid, remaining integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT t.file_id, (count(*) OVER ())::integer
      FROM public.note_tags t
      JOIN public.files f
        ON f.workspace_id = t.workspace_id AND f.id = t.file_id
       AND f.head_revision_id = t.revision_id AND NOT f.deleted
     WHERE t.workspace_id = p_workspace_id AND t.file_id > p_after
       AND (p_key = ANY (t.keys) OR cardinality(t.keys) >= p_full)
     ORDER BY t.file_id
     LIMIT least(greatest(p_limit, 1), 100);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_tag_rename_candidates(uuid, text, integer, uuid, integer) TO notesapp_app;
