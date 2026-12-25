-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_fill_search_rows(p_workspace_id uuid, p_notes json)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  held uuid[];
  written integer;
  marked integer;
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id)
    OR NOT public.notesapp_workspace_writable(p_workspace_id) THEN
    RETURN 0;
  END IF;
  SELECT array_agg(live.id) INTO held
    FROM (
      SELECT f.id
        FROM json_to_recordset(p_notes) AS note(file_id uuid, revision_id uuid)
        JOIN public.files f
          ON f.workspace_id = p_workspace_id AND f.id = note.file_id
         AND f.head_revision_id = note.revision_id AND NOT f.deleted
       FOR NO KEY UPDATE OF f SKIP LOCKED
    ) live;
  UPDATE public.search_index s
     SET text_rule = note.rule
    FROM json_to_recordset(p_notes)
         AS note(file_id uuid, revision_id uuid, body text, rule integer)
   WHERE s.workspace_id = p_workspace_id AND s.file_id = note.file_id
     AND s.revision_id = note.revision_id AND s.file_id = ANY (held)
     AND note.body IS NULL AND s.text_rule < note.rule;
  GET DIAGNOSTICS marked = ROW_COUNT;
  INSERT INTO public.search_index AS s
         (workspace_id, file_id, revision_id, path, title, body, text_rule)
  SELECT p_workspace_id, note.file_id, note.revision_id, note.path, note.title,
         note.body, note.rule
    FROM json_to_recordset(p_notes)
         AS note(file_id uuid, revision_id uuid, path text, title text,
                 body text, rule integer)
   WHERE note.file_id = ANY (held) AND note.body IS NOT NULL
  ON CONFLICT (workspace_id, file_id) DO UPDATE
     SET revision_id = excluded.revision_id, path = excluded.path,
         title = excluded.title, body = excluded.body,
         text_rule = excluded.text_rule
   WHERE s.text_rule <= excluded.text_rule;
  GET DIAGNOSTICS written = ROW_COUNT;
  RETURN marked + written;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_fill_search_rows(uuid, json) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_fill_search_rows(uuid, json) TO notesapp_app;
--> statement-breakpoint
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
         AND coalesce(s.text_rule, -1) < p_rule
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_stale_notes(uuid, uuid, integer, integer, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_stale_notes(uuid, uuid, integer, integer, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 98; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
