-- Writes the tags that a server read from the text of some notes.
--
-- A member who can only read starts this write too, because it changes only
-- what the server knows about a text and no text. It takes no lock of the
-- workspace. It passes a note that has a newer revision or that a save holds
-- now, so the tags of that save stay.
CREATE OR REPLACE FUNCTION public.notesapp_fill_note_tags(p_workspace_id uuid, p_file_ids uuid[], p_revision_ids uuid[], p_tag_file_ids uuid[], p_keys text[], p_names text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  held uuid[];
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  SELECT array_agg(head.id) INTO held
    FROM (
      SELECT f.id
        FROM unnest(p_file_ids, p_revision_ids) AS note(file_id, revision_id)
        JOIN public.files f
          ON f.workspace_id = p_workspace_id AND f.id = note.file_id
         AND f.head_revision_id = note.revision_id AND NOT f.deleted
       FOR NO KEY UPDATE OF f SKIP LOCKED
    ) head;
  DELETE FROM public.note_tags t
   WHERE t.workspace_id = p_workspace_id AND t.file_id = ANY(held);
  INSERT INTO public.note_tags (workspace_id, file_id, revision_id, key, name)
  SELECT p_workspace_id, f.id, f.head_revision_id, tag.key, tag.name
    FROM unnest(p_tag_file_ids, p_keys, p_names) AS tag(file_id, key, name)
    JOIN public.files f
      ON f.workspace_id = p_workspace_id AND f.id = tag.file_id
   WHERE f.id = ANY(held);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_fill_note_tags(uuid, uuid[], uuid[], uuid[], text[], text[]) TO notesapp_app;
