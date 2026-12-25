-- Writes the search rows and the words that a server made from the text of some
-- notes. A note without a body keeps the text and the words that it has, and
-- only the marks of its row change. A server of an earlier release gives no
-- words and an earlier rule, so a later server reads that note again.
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
     SET text_rule = note.rule, old_links = coalesce(note.old_links, false)
    FROM json_to_recordset(p_notes)
         AS note(file_id uuid, revision_id uuid, body text, rule integer,
                 old_links boolean)
   WHERE s.workspace_id = p_workspace_id AND s.file_id = note.file_id
     AND s.revision_id = note.revision_id AND s.file_id = ANY (held)
     AND note.body IS NULL AND s.text_rule <= note.rule;
  GET DIAGNOSTICS marked = ROW_COUNT;
  WITH notes AS MATERIALIZED (
    SELECT *
      FROM json_to_recordset(p_notes)
           AS note(file_id uuid, revision_id uuid, path text, title text,
                   body text, rule integer, old_links boolean,
                   length integer, holds text[], terms tsvector)
     WHERE note.file_id = ANY (held) AND note.body IS NOT NULL
  ), rows AS (
    INSERT INTO public.search_index AS s
           (workspace_id, file_id, revision_id, path, title, body, text_rule,
            old_links)
    SELECT p_workspace_id, notes.file_id, notes.revision_id, notes.path,
           notes.title, notes.body, notes.rule, coalesce(notes.old_links, false)
      FROM notes
    ON CONFLICT (workspace_id, file_id) DO UPDATE
       SET revision_id = excluded.revision_id, path = excluded.path,
           title = excluded.title, body = excluded.body,
           text_rule = excluded.text_rule, old_links = excluded.old_links
     WHERE s.text_rule <= excluded.text_rule
    RETURNING s.file_id
  ), words AS (
    INSERT INTO public.note_terms
           (workspace_id, file_id, revision_id, length, holds, terms)
    SELECT p_workspace_id, notes.file_id, notes.revision_id, notes.length,
           notes.holds, notes.terms
      FROM notes JOIN rows ON rows.file_id = notes.file_id
     WHERE notes.terms IS NOT NULL
    ON CONFLICT (workspace_id, file_id) DO UPDATE
       SET revision_id = excluded.revision_id, length = excluded.length,
           holds = excluded.holds, terms = excluded.terms
  )
  SELECT count(*) INTO written FROM rows;
  RETURN marked + written;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_fill_search_rows(uuid, json) TO notesapp_app;
