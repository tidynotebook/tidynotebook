-- Custom SQL migration file, put your code below! --
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_note_folders(p_workspace_id uuid)
 RETURNS SETOF text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT DISTINCT substring(f.path FROM '^(?:.*/)?')
      FROM public.files f
     WHERE f.workspace_id = p_workspace_id AND f.kind = 'note' AND NOT f.deleted;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_note_folders(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_note_folders(uuid) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_search_candidates(uuid, text, text, text[], double precision[], text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_search_candidates(uuid, text, text, text[], double precision[], text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_search_state(p_workspace_id uuid)
 RETURNS TABLE(notes integer, read integer, average_length double precision)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT count(*)::integer, count(t.file_id)::integer,
           coalesce(avg(t.length), 0)::double precision
      FROM public.files f
      LEFT JOIN public.note_terms t
        ON t.workspace_id = f.workspace_id AND t.file_id = f.id
       AND t.revision_id = f.head_revision_id
     WHERE f.workspace_id = p_workspace_id AND f.kind = 'note'
       AND NOT f.deleted AND f.head_revision_id IS NOT NULL;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_search_state(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_search_state(uuid) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_search_words(uuid, text[], boolean[], boolean[], integer, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_search_words(uuid, text[], boolean[], boolean[], integer, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 99; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
