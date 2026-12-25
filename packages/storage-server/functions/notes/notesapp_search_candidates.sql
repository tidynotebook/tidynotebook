-- The live notes that can be the best answers to a query, with the facts that
-- the server needs to put them in their order.
--
-- - `p_match` holds each word of the query with the words that it can mean,
--   and `p_without` each word that a note must not hold. `p_name` holds, for
--   each word, the word in a name and as a whole word in a name. With no value
--   for `p_name`, the last changed notes come first.
-- - The best notes are chosen by a simple form of the score of the server. The
--   notes whose name holds each word come first, and with enough of them no
--   other note is read. The next notes have the best sum of their words, by
--   the rarity of each word in `p_rarity`. A heading counts more than a text,
--   and a word in a short text more than in a long one.
-- - A note must hold each text of `p_texts` in its body or its path. A body is
--   long, so the notes are read in their order until there are enough. An
--   accent can hide a text, so a note with a letter beyond ASCII can be an
--   answer too, after the notes that hold each text. The notes that hold each
--   text of `p_better` come before the other notes, and no body or path has a
--   match for a pattern of `p_without_texts`.
-- - `p_together` is only looked for in the notes that are chosen.
-- - `held` names the texts that a body or a path holds with no case. A body
--   with a letter beyond ASCII comes with the answer, up to a length, when the
--   query has a text.
-- - Each filter is a value, and no value means no filter. `p_holds` lists the
--   sets of `note_terms.holds` that pass, each as one text.
--
-- The statement is made for each query, because a row for each word of each
-- note takes three times as long as a column. Each value is a parameter or a
-- quoted literal. PostgreSQL writes a statement that fails into its log, and
-- this one can hold words of a note, so each failure leaves with its code alone.
CREATE OR REPLACE FUNCTION public.notesapp_search_candidates(p_workspace_id uuid, p_match text, p_without text, p_name text[], p_whole_name text[], p_letters integer, p_first text, p_ranks text[], p_rarity double precision[], p_average double precision, p_starts text[], p_words text[], p_texts text[], p_better text[], p_without_texts text[], p_together text, p_folders text[], p_changed_from timestamp with time zone, p_changed_to timestamp with time zone, p_holds text[], p_tags text[], p_other_tags text[], p_limit integer)
 RETURNS TABLE(file_id uuid, path text, revision_id uuid, changed_at timestamp with time zone, length integer, terms json, held text[], body text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  texts constant text[] := coalesce(p_texts, '{}');
  better constant text[] := coalesce(p_better, '{}');
  refused constant text[] := coalesce(p_without_texts, '{}');
  all_texts constant text := array_to_string(texts || better || refused, '');
  in_name constant text := nullif(array_to_string(p_name, ' & '), '');
  match constant text := nullif(p_match, '');
  -- What a word counts in a text, in a folder, in a heading and in a name.
  weights constant text := '{0.1, 0.3, 0.6, 1.0}';
  held_text constant text := '(strpos(low.body, %1$L) > 0 OR strpos(low.path, %1$L) > 0)';
  most_body constant integer := 100000;
  conditions text := '';
  typed text := 'true';
  places text := '';
  places_from text := '';
  bodies text := '';
  ranks text := '';
  score text := '0';
  name_score text;
  step text;
  steps text[];
  note record;
  chosen uuid[] := '{}';
  others uuid[] := '{}';
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;

  IF p_without IS NOT NULL THEN
    -- As `NOT`, because the index would read all its words for a query of `!`.
    conditions := conditions || format(' AND NOT t.terms @@ %L::tsquery', p_without);
  END IF;
  IF p_folders IS NOT NULL THEN
    conditions := conditions || ' AND substring(f.path FROM ''^(?:.*/)?'') = ANY ($3)';
  END IF;
  IF p_changed_from IS NOT NULL THEN
    conditions := conditions || format(' AND f.updated_at >= %L', p_changed_from);
  END IF;
  IF p_changed_to IS NOT NULL THEN
    conditions := conditions || format(' AND f.updated_at < %L', p_changed_to);
  END IF;
  IF p_holds IS NOT NULL THEN
    conditions := conditions || ' AND array_to_string(t.holds, '' '') = ANY ($4)';
  END IF;
  IF p_tags IS NOT NULL OR p_other_tags IS NOT NULL THEN
    conditions := conditions || ' AND EXISTS (
      SELECT FROM public.note_tags g
       WHERE g.workspace_id = t.workspace_id AND g.file_id = t.file_id
         AND g.revision_id = t.revision_id
         AND g.keys @> $5 AND NOT g.keys && $6)';
  END IF;

  IF all_texts <> '' THEN
    -- The sort carries the place of a body, because a body itself is too large
    -- for it and a read of the index for each note is slow.
    places := ', s.ctid AS place';
    places_from := 'JOIN public.search_index s ON s.workspace_id = t.workspace_id AND s.file_id = t.file_id';
    -- OFFSET 0 keeps the order of the notes and reads one body at a time. The
    -- lower case of ASCII alone takes less time than the one of all letters.
    bodies := format('
      CROSS JOIN LATERAL (
        SELECT lower(s.body COLLATE %1$I) AS body, lower(m.path COLLATE %1$I) AS path
          FROM public.search_index s
         WHERE s.ctid = m.place AND s.revision_id = m.revision_id
        OFFSET 0
      ) low
      CROSS JOIN LATERAL (SELECT %2$s AS texts, %3$s AS better OFFSET 0) holds
      WHERE (holds.texts OR octet_length(low.body) + octet_length(low.path)
            <> char_length(low.body) + char_length(low.path)) %4$s',
      CASE WHEN octet_length(all_texts) = char_length(all_texts)
             OR lower(all_texts COLLATE pg_c_utf8) = upper(all_texts COLLATE pg_c_utf8)
           THEN 'C' ELSE 'pg_c_utf8' END,
      (SELECT coalesce(string_agg(format(held_text, text), ' AND '), 'true') FROM unnest(texts) AS text),
      (SELECT coalesce(string_agg(format(held_text, text), ' AND '), 'true') FROM unnest(better) AS text),
      (SELECT string_agg(format(' AND low.body !~ (%1$L COLLATE pg_c_utf8) AND low.path !~ (%1$L COLLATE pg_c_utf8)', pattern), '')
         FROM unnest(refused) AS pattern));
    typed := '(holds.texts AND holds.better)';
  END IF;

  FOR at IN 1 .. coalesce(cardinality(p_ranks), 0) LOOP
    ranks := ranks || format(', ts_rank(%L::real[], t.terms, %L::tsquery) AS r%s', weights, p_ranks[at], at);
    score := score || format(
      ' + %1$L::float8 * CASE WHEN m.r%2$s > 0.17 THEN m.r%2$s + 0.05::float8 * m.part ELSE m.r%2$s * m.part END',
      p_rarity[at], at);
  END LOOP;
  SELECT format('4 * least(1, %s::float8 / greatest(1, length(regexp_replace(m.name, ''[^[:alnum:]]'', '''', ''g''))))
                 + (m.name ^@ %L)::integer + 2.0 * (%s) / %s',
                p_letters, p_first,
                string_agg(format('(m.names @@ %L::tsquery)::integer', word), ' + '), count(*))
    INTO name_score FROM unnest(p_whole_name) AS word;

  steps := CASE WHEN in_name IS NULL THEN '{all}' ELSE '{named, other}' END;
  <<choice>>
  FOREACH step IN ARRAY steps LOOP
    FOR note IN EXECUTE format('
      WITH matching AS (
        SELECT t.file_id, f.path, f.updated_at, t.names, t.revision_id, f.head_revision_id,
               1::float8 + 0.12::float8 * exp(least(0, extract(epoch FROM f.updated_at - now())::float8) * ln(2::float8) / 3888000) AS boost,
               2.2::float8 / (1.4::float8 + 0.8::float8 * t.length / $2) AS part %1$s %8$s
          FROM public.note_terms t
          JOIN public.files f
            ON f.workspace_id = t.workspace_id AND f.id = t.file_id AND NOT f.deleted
          %9$s
         WHERE t.workspace_id = $1 %2$s %3$s
        OFFSET 0
      )
      SELECT m.file_id, %4$s AS typed
        FROM (
          SELECT * FROM matching m
           -- Here, because in the join the planner expects one note alone.
           WHERE m.revision_id = m.head_revision_id
           ORDER BY %5$s m.updated_at DESC, m.path
        ) m %6$s
       LIMIT %7$s',
      CASE step
        WHEN 'named' THEN ', lower(substring(f.path FROM ''([^/]*?)(?:\.md)?$'')) AS name'
        WHEN 'other' THEN ranks
      END,
      CASE
        -- A name that holds each word needs no read of the other words.
        WHEN step = 'named' THEN format('AND t.names @@ %L::tsquery', in_name)
        WHEN step = 'other' THEN format('AND t.terms @@ %L::tsquery AND NOT t.names @@ %L::tsquery', match, in_name)
        WHEN match IS NOT NULL THEN format('AND t.terms @@ %L::tsquery', match)
      END,
      conditions, typed,
      CASE step
        WHEN 'named' THEN 'm.boost * (' || name_score || ') DESC,'
        WHEN 'other' THEN 'm.boost * (' || score || ') DESC,'
      END,
      bodies,
      -- A body can be no answer, so only the loop knows when there are enough.
      CASE WHEN all_texts = '' THEN (p_limit - cardinality(chosen))::text ELSE 'ALL' END,
      places, places_from)
      USING p_workspace_id, greatest(1, p_average), p_folders, p_holds,
            coalesce(p_tags, '{}'), coalesce(p_other_tags, '{}')
    LOOP
      IF note.typed THEN
        chosen := chosen || note.file_id;
        EXIT choice WHEN cardinality(chosen) >= p_limit;
      ELSIF cardinality(others) < p_limit THEN
        others := others || note.file_id;
      END IF;
    END LOOP;
  END LOOP;

  RETURN QUERY
    SELECT f.id, f.path, t.revision_id, f.updated_at, t.length,
           (SELECT json_agg(json_build_array(l.lexeme, l.positions, l.weights))
              FROM unnest(t.terms) AS l
             WHERE l.lexeme ^@ ANY (p_starts) OR l.lexeme = ANY (p_words)),
           ARRAY(SELECT asked.text FROM unnest(array_append(texts || better, p_together)) AS asked(text)
                  WHERE strpos(low.body, asked.text) > 0 OR strpos(low.path, asked.text) > 0),
           CASE WHEN (all_texts <> '' OR p_together IS NOT NULL)
                 AND octet_length(s.body) <> char_length(s.body)
                THEN left(s.body, most_body) END
      FROM unnest((chosen || others)[:p_limit]) WITH ORDINALITY AS best(id, place)
      JOIN public.files f ON f.workspace_id = p_workspace_id AND f.id = best.id
      JOIN public.note_terms t
        ON t.workspace_id = f.workspace_id AND t.file_id = f.id
       AND t.revision_id = f.head_revision_id
      LEFT JOIN public.search_index s
        ON s.workspace_id = t.workspace_id AND s.file_id = t.file_id
       AND s.revision_id = t.revision_id
      LEFT JOIN LATERAL (
        SELECT lower(s.body COLLATE pg_c_utf8) AS body, lower(f.path COLLATE pg_c_utf8) AS path
         WHERE all_texts <> '' OR p_together IS NOT NULL
        OFFSET 0
      ) low ON true
     ORDER BY best.place;
EXCEPTION WHEN query_canceled OR OTHERS THEN
  RAISE EXCEPTION USING ERRCODE = SQLSTATE, MESSAGE = 'The search did not finish.';
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_search_candidates(uuid, text, text, text[], text[], integer, text, text[], double precision[], double precision, text[], text[], text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) TO notesapp_app;
