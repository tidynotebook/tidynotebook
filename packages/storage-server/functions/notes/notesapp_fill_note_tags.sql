-- Writes the tags that a server read from the text of some notes.
--
-- A member who can only read starts this write too, because it changes only
-- what the server knows about a text and no text. It takes no lock of the
-- workspace. It passes a note that has a newer revision or that a save holds
-- now, so the tags of that save stay.
CREATE OR REPLACE FUNCTION public.notesapp_fill_note_tags(p_workspace_id uuid, p_notes json)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  INSERT INTO public.note_tags (workspace_id, file_id, revision_id, keys, names)
  SELECT p_workspace_id, held.file_id, held.revision_id, held.keys, held.names
    FROM (
      SELECT note.*
        FROM json_to_recordset(p_notes)
             AS note(file_id uuid, revision_id uuid, keys text[], names text[])
        JOIN public.files f
          ON f.workspace_id = p_workspace_id AND f.id = note.file_id
         AND f.head_revision_id = note.revision_id AND NOT f.deleted
       FOR NO KEY UPDATE OF f SKIP LOCKED
    ) held
  ON CONFLICT (workspace_id, file_id) DO UPDATE
     SET revision_id = excluded.revision_id,
         keys = excluded.keys, names = excluded.names;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_fill_note_tags(uuid, json) TO notesapp_app;
