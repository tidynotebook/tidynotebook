-- The next live notes whose search row is missing, has an older rule than
-- p_rule, belongs to another version, or waits for a change of its old links, in
-- the order of their identifiers: at most p_limit notes, and at most p_bytes of
-- text or one note.
CREATE OR REPLACE FUNCTION public.notesapp_stale_notes(p_workspace_id uuid, p_after uuid, p_rule integer, p_limit integer, p_bytes integer)
 RETURNS TABLE(file_id uuid, revision_id uuid, path text, row_rule integer, markdown text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id)
    OR NOT public.notesapp_workspace_writable(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    WITH stale AS (
      SELECT f.id, f.head_revision_id, f.path, s.text_rule
        FROM public.files f
        LEFT JOIN public.search_index s
          ON s.workspace_id = p_workspace_id AND s.file_id = f.id
         AND s.file_id > p_after AND s.revision_id = f.head_revision_id
       WHERE f.workspace_id = p_workspace_id AND f.id > p_after
         AND f.kind = 'note' AND NOT f.deleted
         AND f.head_revision_id IS NOT NULL
         AND (s.old_links OR coalesce(s.text_rule, -1) < p_rule)
       ORDER BY f.id
       LIMIT least(greatest(p_limit, 1), 100)
    ), sized AS (
      SELECT stale.id, stale.head_revision_id, stale.path, stale.text_rule,
             c.digest, row_number() OVER ordered AS place,
             sum(c.size) OVER ordered AS bytes
        FROM stale
        -- OFFSET 0 keeps the planner from a read of every text of the
        -- workspace for the few notes of a batch.
        CROSS JOIN LATERAL (
          SELECT head.content_digest
            FROM public.revisions head
           WHERE head.workspace_id = p_workspace_id
             AND head.id = stale.head_revision_id
          OFFSET 0
        ) r
        CROSS JOIN LATERAL (
          SELECT content.digest, content.size
            FROM public.contents content
           WHERE content.workspace_id = p_workspace_id
             AND content.digest = r.content_digest
          OFFSET 0
        ) c
      WINDOW ordered AS (ORDER BY stale.id)
    )
    SELECT sized.id, sized.head_revision_id, sized.path, sized.text_rule,
           coalesce(c.markdown, '')
      FROM sized
      JOIN public.contents c
        ON c.workspace_id = p_workspace_id AND c.digest = sized.digest
     WHERE sized.place = 1 OR sized.bytes <= p_bytes
     ORDER BY sized.id;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_stale_notes(uuid, uuid, integer, integer, integer) TO notesapp_app;
