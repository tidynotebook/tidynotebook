-- The live notes that can be the best answers to a query, with the facts that
-- the server needs to put them in their order.
--
-- - `p_match` holds each word of the query with the words that it can mean,
--   and `p_named` the words that the name of a note must hold. With no value
--   for `p_named`, the notes must hold each text of `p_texts`.
-- - The best notes are chosen by a simple score: a name that holds each word
--   first, then a note that holds each text as typed, then the sum of
--   `ts_rank` of each word in `p_ranks`, by its rarity in `p_rarity`.
-- - `p_together` is only looked for in the notes that are chosen.
-- - `held` names the texts that a body or a path holds with no case. An accent
--   can hide a text, so a body with a letter beyond ASCII comes with the
--   answer, up to a length, when the query has a text.
-- - Each filter is a value, and no value means no filter. `p_holds` lists the
--   sets of `note_terms.holds` that pass, each as one text.
CREATE OR REPLACE FUNCTION public.notesapp_search_candidates(p_workspace_id uuid, p_match text, p_named text, p_ranks text[], p_rarity double precision[], p_starts text[], p_words text[], p_texts text[], p_together text, p_folders text[], p_changed_from timestamp with time zone, p_changed_to timestamp with time zone, p_holds text[], p_tags text[], p_other_tags text[], p_limit integer)
 RETURNS TABLE(file_id uuid, path text, revision_id uuid, changed_at timestamp with time zone, length integer, terms json, held text[], body text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  weights constant real[] := '{0.1, 0.2, 0.4, 1.0}';
  most_body constant integer := 100000;
  ranks tsquery[] := p_ranks;
  texts text[] := coalesce(p_texts, '{}');
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    WITH matching AS (
      SELECT t.file_id, f.path, t.revision_id, f.updated_at, t.length, t.terms,
             CASE WHEN texts = '{}' THEN true ELSE (
               SELECT bool_and(strpos(lower(s.body), text) > 0 OR strpos(lower(f.path), text) > 0)
                 FROM public.search_index s, unnest(texts) AS text
                WHERE s.workspace_id = t.workspace_id AND s.file_id = t.file_id
             ) END AS typed
        FROM public.note_terms t
        JOIN public.files f
          ON f.workspace_id = t.workspace_id AND f.id = t.file_id
         AND f.head_revision_id = t.revision_id AND NOT f.deleted
       WHERE t.workspace_id = p_workspace_id
         AND (p_match IS NULL OR t.terms @@ p_match::tsquery)
         AND (p_folders IS NULL OR substring(f.path FROM '^(?:.*/)?') = ANY (p_folders))
         AND (p_changed_from IS NULL OR f.updated_at >= p_changed_from)
         AND (p_changed_to IS NULL OR f.updated_at < p_changed_to)
         AND (p_holds IS NULL OR array_to_string(t.holds, ' ') = ANY (p_holds))
         AND (p_tags IS NULL AND p_other_tags IS NULL OR EXISTS (
           SELECT FROM public.note_tags g
            WHERE g.workspace_id = t.workspace_id AND g.file_id = t.file_id
              AND g.revision_id = t.revision_id
              AND g.keys @> coalesce(p_tags, '{}')
              AND NOT g.keys && coalesce(p_other_tags, '{}')
         ))
    ), best AS MATERIALIZED (
      SELECT m.*
        FROM matching m
       WHERE p_named IS NOT NULL OR m.typed
       ORDER BY coalesce(ts_filter(m.terms, '{a}') @@ p_named::tsquery, false) DESC,
                m.typed DESC,
                (SELECT sum(ts_rank(weights, m.terms, word.rank) * word.rarity)
                   FROM unnest(ranks, p_rarity) AS word(rank, rarity)) DESC NULLS LAST,
                m.updated_at DESC, m.path
       LIMIT p_limit
    )
    SELECT best.file_id, best.path, best.revision_id, best.updated_at, best.length,
           (SELECT json_agg(json_build_array(l.lexeme, l.positions, l.weights))
              FROM unnest(best.terms) AS l
             WHERE l.lexeme ^@ ANY (p_starts) OR l.lexeme = ANY (p_words)),
           ARRAY(SELECT text FROM unnest(array_append(texts, p_together)) AS text
                  WHERE strpos(lower(s.body), text) > 0 OR strpos(lower(best.path), text) > 0),
           CASE WHEN (texts <> '{}' OR p_together IS NOT NULL)
                 AND octet_length(s.body) <> char_length(s.body)
                THEN left(s.body, most_body) END
      FROM best
      LEFT JOIN public.search_index s
        ON s.workspace_id = p_workspace_id AND s.file_id = best.file_id
       AND s.revision_id = best.revision_id;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_search_candidates(uuid, text, text, text[], double precision[], text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) TO notesapp_app;
