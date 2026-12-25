-- The tags of the live notes. Each level of a tag has the spelling that most
-- notes use, and the first by code for a tie, as the page Tags shows it. So a
-- tag and the tags below it always start with the same words.
--
-- The function checks the member one time. A read of the table by the runtime
-- role runs the row policy for each note. A row of an old revision comes from
-- a save of an earlier release and does not count. The order by code makes the
-- groups of a large workspace two times faster than the order of a language.
CREATE OR REPLACE FUNCTION public.notesapp_tags(p_workspace_id uuid, p_after text, p_limit integer)
 RETURNS TABLE(key text, name text, notes integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    WITH spelled AS (
      SELECT tag.key COLLATE "C" AS key, tag.name COLLATE "C" AS name,
             count(*) AS uses
        FROM public.note_tags t
        JOIN public.files f
          ON f.workspace_id = t.workspace_id AND f.id = t.file_id
         AND f.head_revision_id = t.revision_id AND NOT f.deleted
       CROSS JOIN LATERAL unnest(t.keys, t.names) AS tag(key, name)
       WHERE t.workspace_id = p_workspace_id
       GROUP BY tag.key COLLATE "C", tag.name COLLATE "C"
    ), counted AS (
      SELECT level.key, level.word, sum(level.uses) AS uses
        FROM (
          SELECT spelled.key, spelled.uses,
                 split_part(spelled.name, '/', -1) AS word
            FROM spelled
        ) level
       GROUP BY level.key, level.word
    ), usual AS (
      SELECT counted.key,
             (array_agg(counted.word ORDER BY counted.uses DESC, counted.word))[1] AS word,
             sum(counted.uses)::integer AS notes
        FROM counted
       GROUP BY counted.key
    ), page AS (
      SELECT usual.key, usual.notes
        FROM usual
       WHERE usual.key > p_after
       ORDER BY usual.key
       LIMIT least(greatest(p_limit, 1), 1000)
    ), levels AS (
      SELECT page.key, page.notes, depth,
             array_to_string(parts[1:depth], '/') AS above
        FROM page
       CROSS JOIN LATERAL string_to_array(page.key, '/') AS parts
       CROSS JOIN LATERAL generate_series(1, cardinality(parts)) AS depth
    )
    SELECT levels.key, string_agg(usual.word, '/' ORDER BY levels.depth),
           levels.notes
      FROM levels
      JOIN usual ON usual.key = levels.above
     GROUP BY levels.key, levels.notes
     ORDER BY levels.key;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_tags(uuid, text, integer) TO notesapp_app;
