-- For each word of a query: how many notes hold it, the words that hold it
-- inside, and the words of a like length and start, for a typing error. A word
-- that many notes hold needs no other words, so it gets none.
--
-- The words stay in the server. No answer to a person names one of them.
CREATE OR REPLACE FUNCTION public.notesapp_search_words(p_workspace_id uuid, p_terms text[], p_whole boolean[], p_inside boolean[], p_enough integer, p_few integer)
 RETURNS TABLE(term text, notes integer, inside text[], near text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  asked record;
  needle text;
  -- More words in one query cost more than they find.
  most_words constant integer := 200;
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  FOR asked IN
    SELECT * FROM unnest(p_terms, p_whole, p_inside) AS a(term, whole, within)
  LOOP
    term := asked.term;
    inside := '{}';
    near := '{}';
    needle := '''' || replace(replace(term, '\', '\\'), '''', '''''') || '''';
    IF NOT asked.whole THEN
      needle := needle || ':*';
    END IF;
    SELECT count(*) INTO notes FROM public.note_terms t
     WHERE t.workspace_id = p_workspace_id AND t.terms @@ needle::tsquery;
    IF NOT asked.whole AND asked.within AND notes < p_enough THEN
      SELECT coalesce(array_agg(found.word), '{}') INTO inside FROM (
        SELECT w.word FROM public.search_words w
         WHERE w.workspace_id = p_workspace_id AND strpos(w.word, asked.term) > 1
         ORDER BY length(w.word), w.word
         LIMIT most_words
      ) found;
    END IF;
    IF NOT asked.whole AND length(term) > 3
       AND notes + cardinality(inside) < p_few THEN
      SELECT coalesce(array_agg(w.word), '{}') INTO near
        FROM public.search_words w
       WHERE w.workspace_id = p_workspace_id
         AND length(w.word) BETWEEN length(asked.term) - 2 AND length(asked.term) + 2
         AND left(w.word, 1) IN (left(asked.term, 1), substr(asked.term, 2, 1));
    END IF;
    RETURN NEXT;
  END LOOP;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_search_words(uuid, text[], boolean[], boolean[], integer, integer) TO notesapp_app;
