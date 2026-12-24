CREATE TABLE "note_tags" (
	"workspace_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"key" text NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "note_tags_workspace_id_file_id_key_pk" PRIMARY KEY("workspace_id","file_id","key")
);
--> statement-breakpoint
ALTER TABLE "note_tags" ADD CONSTRAINT "note_tags_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_tags" ADD CONSTRAINT "note_tags_file_fk" FOREIGN KEY ("workspace_id","file_id") REFERENCES "public"."files"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_tags_key_idx" ON "note_tags" USING btree ("workspace_id","key");
--> statement-breakpoint
-- The same rules as `note_links`: each member reads the rows, and a member who
-- can change a note writes them.
ALTER TABLE public.note_tags ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.note_tags FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
	EXECUTE format(
		'CREATE POLICY note_tags_owner_policy ON public.note_tags '
		'FOR ALL TO %I USING (true) WITH CHECK (true)', current_user
	);
END
$$;
--> statement-breakpoint
CREATE POLICY workspace_read ON public.note_tags
	FOR SELECT TO notesapp_app
	USING (public.notesapp_is_member(workspace_id));
--> statement-breakpoint
CREATE POLICY workspace_write ON public.note_tags
	FOR ALL TO notesapp_app
	USING (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'))
	WITH CHECK (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'));
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.note_tags TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER note_tags_locked_guard
	BEFORE INSERT OR UPDATE OR DELETE ON public.note_tags
	FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_locked_write('workspace_id', 'workspace');
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_erase_workspace_step(p_workspace_id uuid, p_batch integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  step text;
  removed bigint;
BEGIN
  IF public.notesapp_stop_workspace_imports(p_workspace_id, p_batch) > 0 THEN
    RETURN false;
  END IF;
  FOREACH step IN ARRAY ARRAY[
    'notification_attempts', 'notification_deliveries', 'reminder_schedule',
    'schedule_requests', 'task_events', 'task_reminders', 'task_completions', 'tasks',
    'search_index', 'snapshot_items', 'snapshots', 'sync_changes', 'note_links', 'note_tags',
    'revision_contributors', 'note_client_bindings', 'live_paths',
    'publication_reports', 'reading_tickets', 'publications',
    'workspace_welcome_notes', 'workspace_invitations',
    'portable_markdown_migration_report', 'archive_import_results', 'archive_import_uploads'
  ] LOOP
    EXECUTE format(
      'DELETE FROM public.%I WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.%I WHERE workspace_id = $1 LIMIT $2))',
      step, step) USING p_workspace_id, p_batch;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed > 0 THEN RETURN false; END IF;
  END LOOP;
  UPDATE public.files SET head_revision_id = NULL
    WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.files
      WHERE workspace_id = p_workspace_id AND head_revision_id IS NOT NULL LIMIT p_batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed > 0 THEN RETURN false; END IF;
  UPDATE public.revisions SET restored_from = NULL
    WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.revisions
      WHERE workspace_id = p_workspace_id AND restored_from IS NOT NULL LIMIT p_batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed > 0 THEN RETURN false; END IF;
  FOREACH step IN ARRAY ARRAY[
    'revision_parents', 'revisions', 'mutation_receipts', 'changesets',
    'contents', 'note_documents', 'files'
  ] LOOP
    EXECUTE format(
      'DELETE FROM public.%I WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.%I WHERE workspace_id = $1 LIMIT $2))',
      step, step) USING p_workspace_id, p_batch;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed > 0 THEN RETURN false; END IF;
  END LOOP;
  WITH doomed AS (
    SELECT ao.ctid AS row_id, ao.workspace_id, ao.id, ao.digest, ao.reclaimed_at
    FROM public.attachment_objects ao WHERE ao.workspace_id = p_workspace_id
    LIMIT p_batch FOR UPDATE
  ), queued AS (
    INSERT INTO public.attachment_reclaim_queue (workspace_id, object_id, digest)
    SELECT d.workspace_id, d.id, d.digest FROM doomed d WHERE d.reclaimed_at IS NULL
    ON CONFLICT (workspace_id, object_id) DO NOTHING
  )
  DELETE FROM public.attachment_objects ao USING doomed d WHERE ao.ctid = d.row_id;
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed > 0 THEN RETURN false; END IF;
  DELETE FROM public.purge_markers
    WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.purge_markers
      WHERE workspace_id = p_workspace_id LIMIT p_batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed > 0 THEN RETURN false; END IF;
  -- The tasks are gone, so the memberships go now, in one statement, so the
  -- billing trigger sees the owner in its transition table. The workspace
  -- row goes last.
  DELETE FROM public.memberships WHERE workspace_id = p_workspace_id;
  DELETE FROM public.workspace_cursors WHERE workspace_id = p_workspace_id;
  DELETE FROM public.workspace_usage WHERE workspace_id = p_workspace_id;
  DELETE FROM public.workspaces WHERE id = p_workspace_id;
  UPDATE public.workspace_erasures SET rows_erased_at = clock_timestamp()
    WHERE workspace_id = p_workspace_id;
  RETURN true;
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_erase_workspace_step(uuid, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_fill_note_tags(p_workspace_id uuid, p_file_ids uuid[], p_revision_ids uuid[], p_tag_file_ids uuid[], p_keys text[], p_names text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  held uuid[];
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  SELECT array_agg(head.id) INTO held
    FROM (
      SELECT f.id
        FROM unnest(p_file_ids, p_revision_ids) AS note(file_id, revision_id)
        JOIN public.files f
          ON f.workspace_id = p_workspace_id AND f.id = note.file_id
         AND f.head_revision_id = note.revision_id AND NOT f.deleted
       FOR NO KEY UPDATE OF f SKIP LOCKED
    ) head;
  DELETE FROM public.note_tags t
   WHERE t.workspace_id = p_workspace_id AND t.file_id = ANY(held);
  INSERT INTO public.note_tags (workspace_id, file_id, revision_id, key, name)
  SELECT p_workspace_id, f.id, f.head_revision_id, tag.key, tag.name
    FROM unnest(p_tag_file_ids, p_keys, p_names) AS tag(file_id, key, name)
    JOIN public.files f
      ON f.workspace_id = p_workspace_id AND f.id = tag.file_id
   WHERE f.id = ANY(held);
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_fill_note_tags(uuid, uuid[], uuid[], uuid[], text[], text[]) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_fill_note_tags(uuid, uuid[], uuid[], uuid[], text[], text[]) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_notes_to_read(p_workspace_id uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT count(*)::integer
    FROM public.files f
   WHERE public.notesapp_is_member(p_workspace_id)
     AND f.workspace_id = p_workspace_id AND f.kind = 'note'
     AND NOT f.deleted AND f.head_revision_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.note_tags t
        WHERE t.workspace_id = f.workspace_id AND t.file_id = f.id
          AND t.key = '' AND t.revision_id = f.head_revision_id
     );
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_notes_to_read(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_notes_to_read(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_tagged_notes(p_workspace_id uuid, p_key text, p_after_path text, p_after_file_id uuid, p_limit integer)
 RETURNS TABLE(file_id uuid, path text, revision_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT f.id, f.path, t.revision_id
      FROM public.note_tags t
      JOIN public.files f
        ON f.workspace_id = t.workspace_id AND f.id = t.file_id
       AND f.head_revision_id = t.revision_id AND NOT f.deleted
     WHERE t.workspace_id = p_workspace_id AND t.key = p_key AND t.key <> ''
       AND (p_after_path IS NULL OR (f.path, f.id) > (p_after_path, p_after_file_id))
     ORDER BY f.path, f.id
     LIMIT least(greatest(p_limit, 1), 1000);
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_tagged_notes(uuid, text, text, uuid, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_tagged_notes(uuid, text, text, uuid, integer) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_tags(uuid, text, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_tags(uuid, text, integer) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_unread_notes(uuid, uuid, integer, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_unread_notes(uuid, uuid, integer, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 96; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
