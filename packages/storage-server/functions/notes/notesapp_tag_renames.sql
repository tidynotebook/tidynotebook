-- The renames that are not expired, the newest first, or the one of p_id. Each
-- number counts the notes that are in that state now.
CREATE OR REPLACE FUNCTION public.notesapp_tag_renames(p_workspace_id uuid, p_id uuid, p_limit integer)
 RETURNS TABLE(id uuid, from_name text, to_name text, state text, started_at timestamp with time zone, expires_at timestamp with time zone, waiting integer, renamed integer, kept integer, undone integer, not_undone integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT r.id, r.from_name, r.to_name, r.state, r.started_at, r.expires_at,
           counts.waiting, counts.renamed, counts.kept, counts.undone, counts.not_undone
      FROM (
        SELECT one.*
          FROM public.tag_renames one
         WHERE one.workspace_id = p_workspace_id AND one.expires_at > now()
           AND (p_id IS NULL OR one.id = p_id)
         ORDER BY one.started_at DESC, one.id
         LIMIT least(greatest(p_limit, 1), 100)
      ) r
     CROSS JOIN LATERAL (
        SELECT (count(*) FILTER (WHERE n.state = 'waiting'))::integer AS waiting,
               (count(*) FILTER (WHERE n.state = 'renamed'))::integer AS renamed,
               (count(*) FILTER (WHERE n.state = 'kept'))::integer AS kept,
               (count(*) FILTER (WHERE n.state = 'undone'))::integer AS undone,
               (count(*) FILTER (WHERE n.state = 'left'))::integer AS not_undone
          FROM public.tag_rename_notes n
         WHERE n.workspace_id = p_workspace_id AND n.rename_id = r.id
     ) counts
     ORDER BY r.started_at DESC, r.id;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_tag_renames(uuid, uuid, integer) TO notesapp_app;
