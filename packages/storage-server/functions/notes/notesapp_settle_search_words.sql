-- Brings the counts of `search_words` up to the changes of `note_terms`, and
-- answers whether more changes wait. A word goes with the last note that holds
-- it.
--
-- One call takes the first changes with together at most p_words words, but
-- always one change. So a call with a small limit ends in time, also when each
-- change is full and the database has nothing of the list in memory. The
-- function keeps its own limits, because the runtime role can call it.
--
-- One call at a time writes the words, and it waits for no other. A save only
-- adds its own row of changes, so neither waits for the other. A word of a
-- save that commits during a call is not lost: its row comes after the call.
CREATE OR REPLACE FUNCTION public.notesapp_settle_search_words(p_words integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  most_words constant integer := least(greatest(coalesce(p_words, 1), 1), 20000);
  most_changes constant integer := 300;
  change record;
  words integer := 0;
  workspaces uuid[] := '{}';
  positions bigint[] := '{}';
  more boolean := false;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('notesapp:search-words', 0)) THEN
    RETURN false;
  END IF;
  FOR change IN
    SELECT waiting.workspace_id, waiting.position,
           cardinality(waiting.added) + cardinality(waiting.removed) AS words
      FROM public.search_word_changes waiting
     ORDER BY waiting.workspace_id, waiting.position
     LIMIT most_changes + 1
  LOOP
    words := words + change.words;
    more := cardinality(positions) = most_changes
      OR (cardinality(positions) > 0 AND words > most_words);
    EXIT WHEN more;
    workspaces := workspaces || change.workspace_id;
    positions := positions || change.position;
  END LOOP;
  WITH changes AS (
    DELETE FROM public.search_word_changes waiting
     USING unnest(workspaces, positions) AS taken(workspace_id, position)
     WHERE waiting.workspace_id = taken.workspace_id
       AND waiting.position = taken.position
    RETURNING waiting.workspace_id, waiting.added, waiting.removed
  ), counted AS (
    SELECT changes.workspace_id, changed.word, sum(changed.notes)::integer AS notes
      FROM changes
      CROSS JOIN LATERAL (
        SELECT word, 1 AS notes FROM unnest(changes.added) AS word
        UNION ALL
        SELECT word, -1 FROM unnest(changes.removed) AS word
      ) changed
     GROUP BY changes.workspace_id, changed.word
    HAVING sum(changed.notes) <> 0
  ), totals AS MATERIALIZED (
    SELECT counted.workspace_id, counted.word,
           counted.notes + coalesce(held.notes, 0) AS notes
      FROM counted
      LEFT JOIN public.search_words held
        ON held.workspace_id = counted.workspace_id AND held.word = counted.word
  ), gone AS (
    DELETE FROM public.search_words held USING totals
     WHERE held.workspace_id = totals.workspace_id AND held.word = totals.word
       AND totals.notes <= 0
  )
  INSERT INTO public.search_words (workspace_id, word, notes)
  SELECT totals.workspace_id, totals.word, totals.notes
    FROM totals WHERE totals.notes > 0
  ON CONFLICT (workspace_id, word) DO UPDATE SET notes = EXCLUDED.notes;
  RETURN more;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_settle_search_words(integer) TO notesapp_app;
