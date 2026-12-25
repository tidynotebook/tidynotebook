-- For each word of a query: the words that hold it inside, those of the most
-- notes first, and the words of a like length and start, for a typing error. A
-- word that p_few places of the notes hold is no typing error. A note counts
-- two times when its name and its text hold the word, as on a device. Two
-- letters are inside most words, so they get none when many notes hold a word
-- that starts so.
--
-- `search_words` can be behind the notes, so the last changes count too. The
-- words stay in the server. No answer to a person names one of them.
CREATE OR REPLACE FUNCTION public.notesapp_search_words(p_workspace_id uuid, p_terms text[], p_whole boolean[], p_inside boolean[], p_few integer)
 RETURNS TABLE(term text, inside text[], near text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  asked record;
  -- More words in one query cost more than they find.
  most_words constant integer := 200;
  -- A query has at most 256 characters.
  most_terms constant integer := 256;
  many_notes constant integer := 400;
  most_changes constant integer := 200;
  new_words text[];
  new_notes integer[];
  places integer;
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
    -- One read of the list serves all the words of the query.
    WITH typed AS MATERIALIZED (
      SELECT * FROM unnest(p_terms[:most_terms], p_whole[:most_terms], p_inside[:most_terms])
        WITH ORDINALITY AS a(term, whole, within, at)
    ), held AS (
      SELECT typed.at, w.word, w.word ^@ typed.term AS starts, sum(w.notes) AS notes
        FROM (
          SELECT listed.word, listed.notes FROM public.search_words listed
           WHERE listed.workspace_id = p_workspace_id
          UNION ALL
          SELECT * FROM unnest(new_words, new_notes)
        ) w
        JOIN typed ON NOT typed.whole AND strpos(w.word, typed.term) > 0
       GROUP BY typed.at, w.word, starts
      HAVING sum(w.notes) > 0
    ), started AS (
      SELECT held.at, sum(held.notes) AS notes FROM held WHERE held.starts GROUP BY held.at
    ), within AS (
      SELECT held.*, row_number() OVER (PARTITION BY held.at ORDER BY held.notes DESC, held.word) AS place
        FROM held
        JOIN typed USING (at)
        LEFT JOIN started USING (at)
       WHERE NOT held.starts AND typed.within
         AND (length(typed.term) > 2 OR coalesce(started.notes, 0) < many_notes)
    )
    SELECT typed.term, typed.whole, coalesce(started.notes, 0) + coalesce(sum(within.notes), 0) AS places,
           coalesce(array_agg(within.word) FILTER (WHERE within.word IS NOT NULL), '{}') AS words
      FROM typed
      LEFT JOIN started USING (at)
      LEFT JOIN within ON within.at = typed.at AND within.place <= most_words
     GROUP BY typed.at, typed.term, typed.whole, started.notes
     ORDER BY typed.at
  LOOP
    term := asked.term;
    inside := asked.words;
    places := asked.places;
    near := '{}';
    IF asked.whole THEN
      RETURN NEXT;
      CONTINUE;
    END IF;
    IF length(term) > 3 AND places BETWEEN 1 AND p_few - 1 THEN
      SELECT count(*) INTO places
        FROM public.note_terms t
        CROSS JOIN LATERAL unnest(t.terms) AS l
        CROSS JOIN LATERAL unnest(ARRAY[l.weights && '{A,B}', l.weights && '{C,D}']) AS place(held)
       WHERE t.workspace_id = p_workspace_id AND place.held
         AND t.terms @@ (
           SELECT string_agg(
                    '''' || replace(replace(w.word, '\', '\\'), '''', '''''') || ''':*', ' | ')
             FROM unnest(array_append(inside, asked.term)) AS w(word)
         )::tsquery
         AND (l.lexeme ^@ asked.term OR l.lexeme = ANY (inside));
    END IF;
    IF length(term) > 3 AND places < p_few THEN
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
GRANT EXECUTE ON FUNCTION public.notesapp_search_words(uuid, text[], boolean[], boolean[], integer) TO notesapp_app;
