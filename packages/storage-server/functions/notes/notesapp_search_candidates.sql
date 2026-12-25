-- The live notes that can be the best answers to a query, with the facts that
-- the server needs to put them in their order.
--
-- - `p_match` holds each word of the query with the words that it can mean,
--   and `p_without` the words that a note must not hold. `p_name` holds, for
--   each word, the word in a name and as a whole word in a name. With no value
--   for `p_name`, a note must hold each text of `p_texts`.
-- - The best notes are chosen by a simple form of the score of the server. The
--   notes whose name holds each word come first, and with enough of them no
--   other note is read. The next notes have the best sum of their words, by
--   the rarity of each word in `p_rarity`. A heading counts more than a text,
--   and a word in a short text more than in a long one.
-- - `p_together` is only looked for in the notes that are chosen.
-- - `held` names the texts that a body or a path holds with no case. An accent
--   can hide a text, so a body with a letter beyond ASCII comes with the
--   answer, up to a length, when the query has a text.
-- - Each filter is a value, and no value means no filter. `p_holds` lists the
--   sets of `note_terms.holds` that pass, each as one text.
--
-- The statement is made for each query, because a row for each word of each
-- note takes three times as long as a column. Each value is a parameter or a
-- quoted literal.
CREATE OR REPLACE FUNCTION public.notesapp_search_candidates(p_workspace_id uuid, p_match text, p_without text, p_name text[], p_whole_name text[], p_letters integer, p_first text, p_ranks text[], p_rarity double precision[], p_average double precision, p_starts text[], p_words text[], p_texts text[], p_together text, p_folders text[], p_changed_from timestamp with time zone, p_changed_to timestamp with time zone, p_holds text[], p_tags text[], p_other_tags text[], p_limit integer)
 RETURNS TABLE(file_id uuid, path text, revision_id uuid, changed_at timestamp with time zone, length integer, terms json, held text[], body text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  texts constant text[] := coalesce(p_texts, '{}');
  in_name constant text := nullif(array_to_string(p_name, ' & '), '');
  -- What a word counts in a text, in a folder, in a heading and in a name.
  weights constant text := '{0.1, 0.3, 0.6, 1.0}';
  most_body constant integer := 100000;
  conditions text := '';
  typed text := 'true';
  bodies text := '';
  ranks text := '';
  score text := '0';
  name_score text;
  step text;
  steps text[];
  given integer;
  room integer := p_limit;
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;

  IF p_without IS NOT NULL THEN
    conditions := conditions || format(' AND t.terms @@ %L::tsquery', p_without);
  END IF;
  IF p_folders IS NOT NULL THEN
    conditions := conditions || ' AND substring(f.path FROM ''^(?:.*/)?'') = ANY ($4)';
  END IF;
  IF p_changed_from IS NOT NULL THEN
    conditions := conditions || format(' AND f.updated_at >= %L', p_changed_from);
  END IF;
  IF p_changed_to IS NOT NULL THEN
    conditions := conditions || format(' AND f.updated_at < %L', p_changed_to);
  END IF;
  IF p_holds IS NOT NULL THEN
    conditions := conditions || ' AND array_to_string(t.holds, '' '') = ANY ($5)';
  END IF;
  IF p_tags IS NOT NULL OR p_other_tags IS NOT NULL THEN
    conditions := conditions || ' AND EXISTS (
      SELECT FROM public.note_tags g
       WHERE g.workspace_id = t.workspace_id AND g.file_id = t.file_id
         AND g.revision_id = t.revision_id
         AND g.keys @> $6 AND NOT g.keys && $7)';
  END IF;

  IF texts <> '{}' THEN
    -- The collation of the database can make this read two times as long.
    bodies := '
      JOIN public.search_index s ON s.workspace_id = t.workspace_id
       AND s.file_id = t.file_id AND s.revision_id = t.revision_id
      CROSS JOIN LATERAL (
        SELECT lower(s.body COLLATE pg_c_utf8) AS body, lower(f.path COLLATE pg_c_utf8) AS path OFFSET 0
      ) low';
    SELECT string_agg(format('(strpos(low.body, %1$L) > 0 OR strpos(low.path, %1$L) > 0)', text), ' AND ')
      INTO typed FROM unnest(texts) AS text;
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
  FOREACH step IN ARRAY steps LOOP
    RETURN QUERY EXECUTE format('
      WITH matching AS (
        SELECT t.file_id, f.path, t.revision_id, f.updated_at, t.length, t.terms, t.names,
               1::float8 + 0.12::float8 * exp(least(0, extract(epoch FROM f.updated_at - now())::float8) * ln(2::float8) / 3888000) AS boost,
               2.2::float8 / (1.4::float8 + 0.8::float8 * t.length / $2) AS part,
               %1$s AS typed %2$s
          FROM public.note_terms t
          JOIN public.files f
            ON f.workspace_id = t.workspace_id AND f.id = t.file_id
           AND f.head_revision_id = t.revision_id AND NOT f.deleted
          %3$s
         WHERE t.workspace_id = $1 %4$s %5$s
        OFFSET 0
      ), best AS MATERIALIZED (
        SELECT * FROM matching m %6$s
         ORDER BY m.typed DESC, %7$s m.updated_at DESC, m.path
         LIMIT $3
      )
      SELECT best.file_id, best.path, best.revision_id, best.updated_at, best.length,
             (SELECT json_agg(json_build_array(l.lexeme, l.positions, l.weights))
                FROM unnest(best.terms) AS l
               WHERE l.lexeme ^@ ANY ($8) OR l.lexeme = ANY ($9)),
             ARRAY(SELECT text FROM unnest($10) AS text
                    WHERE strpos(lower(s.body COLLATE pg_c_utf8), text) > 0 OR strpos(lower(best.path), text) > 0),
             CASE WHEN $10 <> ''{}'' AND octet_length(s.body) <> char_length(s.body)
                  THEN left(s.body, $11) END
        FROM best
        LEFT JOIN public.search_index s
          ON s.workspace_id = $1 AND s.file_id = best.file_id
         AND s.revision_id = best.revision_id',
      typed,
      CASE step
        WHEN 'named' THEN ', lower(substring(f.path FROM ''([^/]*?)(?:\.md)?$'')) AS name'
        WHEN 'other' THEN ranks
      END,
      bodies,
      CASE step
        -- A name that holds each word needs no read of the other words.
        WHEN 'named' THEN format('AND t.names @@ %L::tsquery', in_name)
        WHEN 'other' THEN format('AND t.terms @@ %L::tsquery AND NOT t.names @@ %L::tsquery', p_match, in_name)
      END,
      conditions,
      CASE WHEN step = 'all' THEN 'WHERE m.typed' END,
      CASE step
        WHEN 'named' THEN 'm.boost * (' || name_score || ') DESC,'
        WHEN 'other' THEN 'm.boost * (' || score || ') DESC,'
      END)
      USING p_workspace_id, greatest(1, p_average), room, p_folders, p_holds,
            coalesce(p_tags, '{}'), coalesce(p_other_tags, '{}'), p_starts, p_words,
            array_remove(array_append(texts, p_together), NULL), most_body;
    GET DIAGNOSTICS given = ROW_COUNT;
    room := room - given;
    EXIT WHEN room <= 0;
  END LOOP;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_search_candidates(uuid, text, text, text[], text[], integer, text, text[], double precision[], double precision, text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) TO notesapp_app;
