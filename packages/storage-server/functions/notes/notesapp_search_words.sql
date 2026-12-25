-- For each word of a query: how many notes hold it, the words that hold it
-- inside, and the words of a like length and start, for a typing error. A word
-- that many notes hold needs no other words, so it gets none. The count can be
-- too high for the start of a word, because it adds the notes of each word.
--
-- `search_words` can be behind the notes, so the last changes count too. The
-- words stay in the server. No answer to a person names one of them.
CREATE OR REPLACE FUNCTION public.notesapp_search_words(p_workspace_id uuid, p_terms text[], p_whole boolean[], p_inside boolean[], p_enough integer, p_few integer)
 RETURNS TABLE(term text, notes integer, inside text[], near text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  asked record;
  -- More words in one query cost more than they find.
  most_words constant integer := 200;
  most_changes constant integer := 200;
  new_words text[];
  new_notes integer[];
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  SELECT array_agg(changed.word), array_agg(changed.count) INTO new_words, new_notes
    FROM (
      SELECT * FROM public.search_word_changes c
       WHERE c.workspace_id = p_workspace_id
       ORDER BY c.position DESC LIMIT most_changes
    ) change
    CROSS JOIN LATERAL (
      SELECT word, 1 AS count FROM unnest(change.added) AS word
      UNION ALL
      SELECT word, -1 FROM unnest(change.removed) AS word
    ) changed;
  FOR asked IN
    SELECT * FROM unnest(p_terms, p_whole, p_inside) AS a(term, whole, within)
  LOOP
    term := asked.term;
    inside := '{}';
    near := '{}';
    IF asked.whole THEN
      SELECT greatest(0, coalesce(sum(w.notes), 0)) INTO notes FROM (
        SELECT held.notes FROM public.search_words held
         WHERE held.workspace_id = p_workspace_id AND held.word = asked.term
        UNION ALL
        SELECT new.notes FROM unnest(new_words, new_notes) AS new(word, notes)
         WHERE new.word = asked.term
      ) w;
      RETURN NEXT;
      CONTINUE;
    END IF;
    SELECT greatest(0, coalesce(sum(w.notes), 0)) INTO notes FROM (
      SELECT held.notes FROM public.search_words held
       WHERE held.workspace_id = p_workspace_id AND held.word ^@ asked.term
      UNION ALL
      SELECT new.notes FROM unnest(new_words, new_notes) AS new(word, notes)
       WHERE new.word ^@ asked.term
    ) w;
    IF asked.within AND notes < p_enough THEN
      SELECT coalesce(array_agg(found.word), '{}') INTO inside FROM (
        SELECT DISTINCT length(w.word), w.word FROM (
          SELECT held.word FROM public.search_words held
           WHERE held.workspace_id = p_workspace_id
          UNION ALL
          SELECT unnest(new_words)
        ) w
         WHERE strpos(w.word, asked.term) > 1
         ORDER BY length(w.word), w.word
         LIMIT most_words
      ) found;
    END IF;
    IF length(term) > 3 AND notes + cardinality(inside) < p_few THEN
      SELECT coalesce(array_agg(DISTINCT w.word), '{}') INTO near FROM (
        SELECT held.word FROM public.search_words held
         WHERE held.workspace_id = p_workspace_id
        UNION ALL
        SELECT unnest(new_words)
      ) w
       WHERE length(w.word) BETWEEN length(asked.term) - 2 AND length(asked.term) + 2
         AND left(w.word, 1) IN (left(asked.term, 1), substr(asked.term, 2, 1));
    END IF;
    RETURN NEXT;
  END LOOP;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_search_words(uuid, text[], boolean[], boolean[], integer, integer) TO notesapp_app;
