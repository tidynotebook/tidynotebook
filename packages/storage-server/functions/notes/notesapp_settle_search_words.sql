-- Brings `search_words` up to the changes of `note_terms`, and answers whether
-- more work waits. A call takes at most p_changes rows of changes. When no
-- more of them wait, it looks at no more than p_words removed words, and it
-- deletes those that no note of the workspace holds.
--
-- One call at a time writes the words, and it waits for no other. A save only
-- adds its own row of changes, so neither waits for the other. A word of a
-- save that commits during a call is not lost: its row comes after the call.
CREATE OR REPLACE FUNCTION public.notesapp_settle_search_words(p_changes integer, p_words integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  workspaces uuid[];
  positions bigint[];
  doubted integer;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('notesapp:search-words', 0)) THEN
    RETURN false;
  END IF;
  SELECT array_agg(taken.workspace_id), array_agg(taken.position)
    INTO workspaces, positions
    FROM (
      SELECT change.workspace_id, change.position
        FROM public.search_word_changes change
       ORDER BY change.workspace_id, change.position
       LIMIT p_changes
    ) taken;
  IF positions IS NOT NULL THEN
    INSERT INTO public.search_words (workspace_id, word)
    SELECT DISTINCT change.workspace_id, word.added
      FROM unnest(workspaces, positions) AS taken(workspace_id, position)
      JOIN public.search_word_changes change USING (workspace_id, position)
      CROSS JOIN LATERAL unnest(change.added) AS word(added)
    ON CONFLICT DO NOTHING;
    UPDATE public.search_words held SET in_doubt = true
      FROM (
        SELECT DISTINCT change.workspace_id, word.removed
          FROM unnest(workspaces, positions) AS taken(workspace_id, position)
          JOIN public.search_word_changes change USING (workspace_id, position)
          CROSS JOIN LATERAL unnest(change.removed) AS word(removed)
      ) gone
     WHERE held.workspace_id = gone.workspace_id AND held.word = gone.removed
       AND NOT held.in_doubt;
    DELETE FROM public.search_word_changes change
     USING unnest(workspaces, positions) AS taken(workspace_id, position)
     WHERE change.workspace_id = taken.workspace_id
       AND change.position = taken.position;
    IF cardinality(positions) = p_changes THEN
      RETURN true;
    END IF;
  END IF;
  -- The probe sees each save that committed before this statement. The count
  -- keeps the planner from a read of the words of every note.
  WITH doubt AS MATERIALIZED (
    SELECT word.workspace_id, word.word,
           (
             SELECT count(*) FROM public.note_terms note
              WHERE note.workspace_id = word.workspace_id
                AND note.terms @@ ('''' || replace(replace(word.word, '\', '\\'), '''', '''''') || '''')::tsquery
           ) > 0 AS found
      FROM (
        SELECT held.workspace_id, held.word FROM public.search_words held
         WHERE held.in_doubt LIMIT p_words
      ) word
  ), kept AS (
    UPDATE public.search_words held SET in_doubt = false FROM doubt
     WHERE held.workspace_id = doubt.workspace_id AND held.word = doubt.word AND doubt.found
  ), dropped AS (
    DELETE FROM public.search_words held USING doubt
     WHERE held.workspace_id = doubt.workspace_id AND held.word = doubt.word AND NOT doubt.found
  )
  SELECT count(*) INTO doubted FROM doubt;
  RETURN doubted = p_words;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_settle_search_words(integer, integer) TO notesapp_app;
