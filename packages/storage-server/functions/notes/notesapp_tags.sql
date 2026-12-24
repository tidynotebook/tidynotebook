-- The tags of the live notes, with the spelling that most notes use.
--
-- The function checks the member one time. A read of the table by the runtime
-- role runs the row policy for each tag of each note, which took more than half
-- of a second for 20,000 notes. A row of an old revision comes from a save of
-- an earlier release and does not count.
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
    SELECT spelling.key,
           (array_agg(spelling.name ORDER BY spelling.uses DESC, spelling.name))[1],
           sum(spelling.uses)::integer
      FROM (
        SELECT t.key, t.name, count(*) AS uses
          FROM public.note_tags t
          JOIN public.files f
            ON f.workspace_id = t.workspace_id AND f.id = t.file_id
           AND f.head_revision_id = t.revision_id AND NOT f.deleted
         WHERE t.workspace_id = p_workspace_id AND t.key > p_after
         GROUP BY t.key, t.name
      ) spelling
     GROUP BY spelling.key
     ORDER BY spelling.key
     LIMIT least(greatest(p_limit, 1), 1000);
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_tags(uuid, text, integer) TO notesapp_app;
