-- Brings the counts of `search_words` up to the changes of `note_terms`, at
-- most p_limit rows of changes, and answers whether more of them can wait. A
-- word goes with the last note that holds it.
--
-- One call at a time writes the words, and it waits for no other. A save only
-- adds its own row of changes, so neither waits for the other. A word of a
-- save that commits during a call is not lost: its row comes after the call.
CREATE OR REPLACE FUNCTION public.notesapp_settle_search_words(p_limit integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  taken integer;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('notesapp:search-words', 0)) THEN
    RETURN false;
  END IF;
  WITH first AS MATERIALIZED (
    SELECT change.workspace_id, change.position
      FROM public.search_word_changes change
     ORDER BY change.workspace_id, change.position
     LIMIT p_limit
  ), changes AS (
    DELETE FROM public.search_word_changes change USING first
     WHERE change.workspace_id = first.workspace_id
       AND change.position = first.position
    RETURNING change.workspace_id, change.added, change.removed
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
  ), merged AS (
    MERGE INTO public.search_words held USING counted
       ON held.workspace_id = counted.workspace_id AND held.word = counted.word
     WHEN MATCHED AND held.notes + counted.notes <= 0 THEN DELETE
     WHEN MATCHED THEN UPDATE SET notes = held.notes + counted.notes
     WHEN NOT MATCHED AND counted.notes > 0 THEN
       INSERT (workspace_id, word, notes)
       VALUES (counted.workspace_id, counted.word, counted.notes)
    RETURNING 1
  )
  SELECT count(*) INTO taken FROM first;
  RETURN taken = p_limit;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_settle_search_words(integer) TO notesapp_app;
