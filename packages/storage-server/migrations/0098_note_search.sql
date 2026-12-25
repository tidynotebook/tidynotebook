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
CREATE OR REPLACE FUNCTION public.notesapp_search_candidates(p_workspace_id uuid, p_match text, p_name text[], p_whole_name text[], p_letters integer, p_first text, p_ranks text[], p_rarity double precision[], p_average double precision, p_starts text[], p_words text[], p_texts text[], p_together text, p_folders text[], p_changed_from timestamp with time zone, p_changed_to timestamp with time zone, p_holds text[], p_tags text[], p_other_tags text[], p_limit integer)
 RETURNS TABLE(file_id uuid, path text, revision_id uuid, changed_at timestamp with time zone, length integer, terms json, held text[], body text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
DECLARE
  weights constant real[] := '{0.1, 0.3, 0.6, 1.0}';
  most_body constant integer := 100000;
  ranks constant tsquery[] := p_ranks;
  whole_name constant tsquery[] := p_whole_name;
  in_name constant tsquery := nullif(array_to_string(p_name, ' & '), '');
  texts constant text[] := coalesce(p_texts, '{}');
  steps constant boolean[] := CASE
    WHEN in_name IS NULL THEN '{NULL}'
    ELSE '{true, false}'
  END::boolean[];
  named boolean;
  given integer;
  room integer := p_limit;
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  FOREACH named IN ARRAY steps LOOP
    RETURN QUERY
      WITH matching AS (
        SELECT t.file_id, f.path, t.revision_id, f.updated_at, t.length, t.terms, t.names,
               1 + 0.12 * power(2, extract(epoch FROM f.updated_at - now()) / (45 * 86400)) AS boost,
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
           AND (named IS NULL OR (t.names @@ in_name) = named)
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
         WHERE named IS NOT NULL OR m.typed
         ORDER BY m.typed DESC,
                  m.boost * CASE
                    WHEN named THEN (
                      SELECT 4 * least(1, p_letters::float8 / greatest(1, length(regexp_replace(title.text, '[^[:alnum:]]', '', 'g'))))
                             + 2 * (SELECT avg((m.names @@ word)::integer) FROM unnest(whole_name) AS word)
                             + (title.text ^@ p_first)::integer
                        FROM (SELECT lower(substring(m.path FROM '([^/]*?)(?:\.md)?$')) AS text) AS title
                    )
                    WHEN NOT named THEN (
                      SELECT sum(word.rarity * CASE
                               WHEN word.rank > 0.17 THEN word.rank + 0.05 * short.part
                               ELSE word.rank * short.part
                             END)
                        FROM (SELECT 2.2 / (1.4 + 0.8 * m.length / greatest(1, p_average)) AS part) AS short,
                             LATERAL (
                               SELECT ts_rank(weights, m.terms, asked.rank) AS rank, asked.rarity
                                 FROM unnest(ranks, p_rarity) AS asked(rank, rarity)
                             ) AS word
                    )
                    ELSE 0
                  END DESC,
                  m.updated_at DESC, m.path
         LIMIT room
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
    GET DIAGNOSTICS given = ROW_COUNT;
    room := room - given;
    EXIT WHEN room <= 0;
  END LOOP;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_search_candidates(uuid, text, text[], text[], integer, text, text[], double precision[], double precision, text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_search_candidates(uuid, text, text[], text[], integer, text, text[], double precision[], double precision, text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) TO notesapp_app;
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
