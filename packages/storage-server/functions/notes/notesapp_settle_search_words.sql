-- Brings `search_words` up to the changes of `note_terms`, at most p_limit
-- rows of changes, and answers how many rows it took. A word stays while a
-- note of the workspace holds it.
--
-- One run at a time writes the words, and it waits for no other. A save only
-- adds its own row of changes, so neither waits for the other. A save that
-- commits during a run is not lost: its row comes after the run.
CREATE OR REPLACE FUNCTION public.notesapp_settle_search_words(p_limit integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  workspaces uuid[];
  positions bigint[];
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('notesapp:search-words', 0)) THEN
    RETURN 0;
  END IF;
  -- A removed word costs one read of the index of the notes.
  SELECT array_agg(taken.workspace_id), array_agg(taken.position)
    INTO workspaces, positions
    FROM (
      SELECT first.workspace_id, first.position,
             row_number() OVER ordered AS place,
             sum(10 * cardinality(first.removed) + cardinality(first.added))
               OVER ordered AS cost
        FROM (
          SELECT * FROM public.search_word_changes change
           ORDER BY change.workspace_id, change.position
           LIMIT greatest(p_limit, 1)
        ) first
      WINDOW ordered AS (ORDER BY first.workspace_id, first.position)
    ) taken
   WHERE taken.place = 1 OR taken.cost <= 50000;
  IF positions IS NULL THEN
    RETURN 0;
  END IF;
  INSERT INTO public.search_words (workspace_id, word)
  SELECT DISTINCT change.workspace_id, word.added
    FROM unnest(workspaces, positions) AS taken(workspace_id, position)
    JOIN public.search_word_changes change USING (workspace_id, position)
    CROSS JOIN LATERAL unnest(change.added) AS word(added)
  ON CONFLICT DO NOTHING;
  -- This statement sees each save that committed before it. The count keeps the
  -- planner from a read of the words of every note.
  DELETE FROM public.search_words held
   USING (
     SELECT DISTINCT change.workspace_id, word.removed
       FROM unnest(workspaces, positions) AS taken(workspace_id, position)
       JOIN public.search_word_changes change USING (workspace_id, position)
       CROSS JOIN LATERAL unnest(change.removed) AS word(removed)
   ) gone
   WHERE held.workspace_id = gone.workspace_id AND held.word = gone.removed
     AND (
       SELECT count(*) FROM public.note_terms note
        WHERE note.workspace_id = held.workspace_id
          AND note.terms @@ ('''' || replace(replace(held.word, '\', '\\'), '''', '''''') || '''')::tsquery
     ) = 0;
  DELETE FROM public.search_word_changes change
   USING unnest(workspaces, positions) AS taken(workspace_id, position)
   WHERE change.workspace_id = taken.workspace_id
     AND change.position = taken.position;
  RETURN cardinality(positions);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_settle_search_words(integer) TO notesapp_app;
