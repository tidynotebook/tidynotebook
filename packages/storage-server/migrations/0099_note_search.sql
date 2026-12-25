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
  -- PostgreSQL 16 does not have `pg_c_utf8`, the fast one for all letters.
  letters constant text := CASE WHEN to_regcollation('pg_catalog.pg_c_utf8') IS NULL
                                THEN 'default' ELSE 'pg_c_utf8' END;
  one_case boolean;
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
    EXECUTE format('SELECT lower($1 COLLATE %1$I) = upper($1 COLLATE %1$I)', letters)
      INTO one_case USING all_texts;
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
      CASE WHEN octet_length(all_texts) = char_length(all_texts) OR one_case
           THEN 'C' ELSE letters END,
      (SELECT coalesce(string_agg(format(held_text, text), ' AND '), 'true') FROM unnest(texts) AS text),
      (SELECT coalesce(string_agg(format(held_text, text), ' AND '), 'true') FROM unnest(better) AS text),
      (SELECT string_agg(format(' AND low.body !~ (%1$L COLLATE %2$I) AND low.path !~ (%1$L COLLATE %2$I)', pattern, letters), '')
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

  RETURN QUERY EXECUTE format('
    SELECT f.id, f.path, t.revision_id, f.updated_at, t.length,
           (SELECT json_agg(json_build_array(l.lexeme, l.positions, l.weights))
              FROM unnest(t.terms) AS l
             WHERE l.lexeme ^@ ANY ($3) OR l.lexeme = ANY ($4)),
           ARRAY(SELECT asked.text FROM unnest($5) AS asked(text)
                  WHERE strpos(low.body, asked.text) > 0 OR strpos(low.path, asked.text) > 0),
           CASE WHEN $6 AND octet_length(s.body) <> char_length(s.body)
                THEN left(s.body, $7) END
      FROM unnest($2) WITH ORDINALITY AS best(id, place)
      JOIN public.files f ON f.workspace_id = $1 AND f.id = best.id
      JOIN public.note_terms t
        ON t.workspace_id = f.workspace_id AND t.file_id = f.id
       AND t.revision_id = f.head_revision_id
      LEFT JOIN public.search_index s
        ON s.workspace_id = t.workspace_id AND s.file_id = t.file_id
       AND s.revision_id = t.revision_id
      LEFT JOIN LATERAL (
        SELECT lower(s.body COLLATE %1$I) AS body, lower(f.path COLLATE %1$I) AS path
         WHERE $6
        OFFSET 0
      ) low ON true
     ORDER BY best.place', letters)
    USING p_workspace_id, (chosen || others)[:p_limit], p_starts, p_words,
          array_append(texts || better, p_together),
          all_texts <> '' OR p_together IS NOT NULL, most_body;
EXCEPTION WHEN query_canceled OR OTHERS THEN
  RAISE EXCEPTION USING ERRCODE = SQLSTATE, MESSAGE = 'The search did not finish.';
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_search_candidates(uuid, text, text, text[], text[], integer, text, text[], double precision[], double precision, text[], text[], text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_search_candidates(uuid, text, text, text[], text[], integer, text, text[], double precision[], double precision, text[], text[], text[], text[], text[], text, text[], timestamp with time zone, timestamp with time zone, text[], text[], text[], integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_search_state(p_workspace_id uuid)
 RETURNS TABLE(notes integer, read integer, average_length double precision, zone text)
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
           coalesce(avg(t.length), 0)::double precision,
           coalesce((SELECT p.time_zone FROM public.account_preferences p
                      WHERE p.account_id = public.notesapp_current_account()), 'UTC')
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
AS $function$ SELECT 100; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
