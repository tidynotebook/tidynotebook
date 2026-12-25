-- Writes the search rows that a server made from the text of some notes. A note
-- without a body keeps the body of its row, and only the rule of the row
-- changes.
--
-- A member who can only read starts this write too, because it changes only
-- what the server knows about a text and no text. It takes no lock of the
-- workspace. It passes a note that has a newer revision or that a save holds
-- now, so the row of that save stays, and it never replaces a row of a newer
-- rule.
CREATE OR REPLACE FUNCTION public.notesapp_fill_search_rows(p_workspace_id uuid, p_notes json)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  held uuid[];
  written integer;
  marked integer;
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id)
    OR NOT public.notesapp_workspace_writable(p_workspace_id) THEN
    RETURN 0;
  END IF;
  SELECT array_agg(live.id) INTO held
    FROM (
      SELECT f.id
        FROM json_to_recordset(p_notes) AS note(file_id uuid, revision_id uuid)
        JOIN public.files f
          ON f.workspace_id = p_workspace_id AND f.id = note.file_id
         AND f.head_revision_id = note.revision_id AND NOT f.deleted
       FOR NO KEY UPDATE OF f SKIP LOCKED
    ) live;
  UPDATE public.search_index s
     SET text_rule = note.rule
    FROM json_to_recordset(p_notes)
         AS note(file_id uuid, revision_id uuid, body text, rule integer)
   WHERE s.workspace_id = p_workspace_id AND s.file_id = note.file_id
     AND s.revision_id = note.revision_id AND s.file_id = ANY (held)
     AND note.body IS NULL AND s.text_rule < note.rule;
  GET DIAGNOSTICS marked = ROW_COUNT;
  INSERT INTO public.search_index AS s
         (workspace_id, file_id, revision_id, path, title, body, text_rule)
  SELECT p_workspace_id, note.file_id, note.revision_id, note.path, note.title,
         note.body, note.rule
    FROM json_to_recordset(p_notes)
         AS note(file_id uuid, revision_id uuid, path text, title text,
                 body text, rule integer)
   WHERE note.file_id = ANY (held) AND note.body IS NOT NULL
  ON CONFLICT (workspace_id, file_id) DO UPDATE
     SET revision_id = excluded.revision_id, path = excluded.path,
         title = excluded.title, body = excluded.body,
         text_rule = excluded.text_rule
   WHERE s.text_rule <= excluded.text_rule;
  GET DIAGNOSTICS written = ROW_COUNT;
  RETURN marked + written;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_fill_search_rows(uuid, json) TO notesapp_app;
