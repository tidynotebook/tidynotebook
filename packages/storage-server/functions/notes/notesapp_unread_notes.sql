-- The next live notes whose tags no server read yet, in the order of their
-- identifiers: at most p_limit notes, and at most p_bytes of text or one note.
CREATE OR REPLACE FUNCTION public.notesapp_unread_notes(p_workspace_id uuid, p_after uuid, p_limit integer, p_bytes integer)
 RETURNS TABLE(file_id uuid, revision_id uuid, markdown text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    WITH unread AS (
      SELECT f.id, f.head_revision_id
        FROM public.files f
       WHERE f.workspace_id = p_workspace_id AND f.id > p_after
         AND f.kind = 'note' AND NOT f.deleted
         AND f.head_revision_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM public.note_tags t
            WHERE t.workspace_id = p_workspace_id AND t.file_id > p_after
              AND t.file_id = f.id AND t.key = '' AND t.revision_id = f.head_revision_id
         )
       ORDER BY f.id
       LIMIT least(greatest(p_limit, 1), 100)
    ), sized AS (
      SELECT unread.id, unread.head_revision_id, c.digest,
             row_number() OVER ordered AS place,
             sum(c.size) OVER ordered AS bytes
        FROM unread
        -- OFFSET 0 keeps the planner from a read of every text of the
        -- workspace for the few notes of a batch.
        CROSS JOIN LATERAL (
          SELECT head.content_digest
            FROM public.revisions head
           WHERE head.workspace_id = p_workspace_id
             AND head.id = unread.head_revision_id
          OFFSET 0
        ) r
        CROSS JOIN LATERAL (
          SELECT content.digest, content.size
            FROM public.contents content
           WHERE content.workspace_id = p_workspace_id
             AND content.digest = r.content_digest
          OFFSET 0
        ) c
      WINDOW ordered AS (ORDER BY unread.id)
    )
    SELECT sized.id, sized.head_revision_id, coalesce(c.markdown, '')
      FROM sized
      JOIN public.contents c
        ON c.workspace_id = p_workspace_id AND c.digest = sized.digest
     WHERE sized.place = 1 OR sized.bytes <= p_bytes
     ORDER BY sized.id;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_unread_notes(uuid, uuid, integer, integer) TO notesapp_app;
