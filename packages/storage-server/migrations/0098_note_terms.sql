-- A save locks its workspace and its file before the tables of the search. The
-- foreign keys below take these locks later, so they come first here.
LOCK TABLE public.workspaces, public.files IN SHARE ROW EXCLUSIVE MODE;
--> statement-breakpoint
CREATE TABLE "note_terms" (
	"workspace_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"length" integer NOT NULL,
	"holds" text[] NOT NULL,
	"terms" "tsvector" NOT NULL,
	"names" "tsvector" GENERATED ALWAYS AS (ts_filter(terms, '{a,b}')) STORED NOT NULL,
	CONSTRAINT "note_terms_workspace_id_file_id_pk" PRIMARY KEY("workspace_id","file_id")
);
--> statement-breakpoint
-- A search reads the words of many notes, and it reads them faster when they are
-- not compressed.
ALTER TABLE public.note_terms ALTER COLUMN terms SET STORAGE EXTERNAL;
--> statement-breakpoint
CREATE TABLE "search_word_changes" (
	"workspace_id" uuid NOT NULL,
	"position" bigint GENERATED ALWAYS AS IDENTITY (sequence name "search_word_changes_position_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"added" text[] NOT NULL,
	"removed" text[] NOT NULL,
	CONSTRAINT "search_word_changes_workspace_id_position_pk" PRIMARY KEY("workspace_id","position")
);
--> statement-breakpoint
CREATE TABLE "search_words" (
	"workspace_id" uuid NOT NULL,
	"word" text NOT NULL,
	"notes" integer NOT NULL,
	CONSTRAINT "search_words_workspace_id_word_pk" PRIMARY KEY("workspace_id","word")
);
--> statement-breakpoint
ALTER TABLE "search_index" ADD COLUMN "old_links" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "note_terms" ADD CONSTRAINT "note_terms_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_terms" ADD CONSTRAINT "note_terms_file_fk" FOREIGN KEY ("workspace_id","file_id") REFERENCES "public"."files"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_word_changes" ADD CONSTRAINT "search_word_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_words" ADD CONSTRAINT "search_words_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_terms_terms_idx" ON "note_terms" USING gin ("workspace_id","terms") WITH (fastupdate=false);
--> statement-breakpoint
-- The same rules as `note_tags`: each member reads the rows, and a member who
-- can change a note writes them.
ALTER TABLE public.note_terms ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.note_terms FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- The runtime role gets no right on these two tables. Only the functions of the
-- schema read and write them.
ALTER TABLE public.search_words ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.search_words FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.search_word_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.search_word_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
DECLARE
	name text;
BEGIN
	FOREACH name IN ARRAY ARRAY['note_terms', 'search_words', 'search_word_changes'] LOOP
		EXECUTE format(
			'CREATE POLICY %I ON public.%I FOR ALL TO %I USING (true) WITH CHECK (true)',
			name || '_owner_policy', name, current_user
		);
	END LOOP;
END
$$;
--> statement-breakpoint
CREATE POLICY workspace_read ON public.note_terms
	FOR SELECT TO notesapp_app
	USING (public.notesapp_is_member(workspace_id));
--> statement-breakpoint
CREATE POLICY workspace_write ON public.note_terms
	FOR ALL TO notesapp_app
	USING (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'))
	WITH CHECK (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.note_terms TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER note_terms_locked_guard
	BEFORE INSERT OR UPDATE OR DELETE ON public.note_terms
	FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_locked_write('workspace_id', 'workspace');
--> statement-breakpoint
-- A trigger needs its function. The definition is at the end of this file.
CREATE FUNCTION public.notesapp_queue_search_words() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
--> statement-breakpoint
CREATE TRIGGER note_terms_search_words
	AFTER INSERT OR DELETE OR UPDATE OF terms ON public.note_terms
	FOR EACH ROW EXECUTE FUNCTION public.notesapp_queue_search_words();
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
    'note_terms', 'search_word_changes', 'search_words',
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
CREATE OR REPLACE FUNCTION public.notesapp_drop_deleted_terms()
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  most_notes constant integer := 200;
  removed integer;
BEGIN
  WITH deleted AS MATERIALIZED (
    SELECT file.workspace_id, file.id
      FROM public.files file
      JOIN public.note_terms held
        ON held.workspace_id = file.workspace_id AND held.file_id = file.id
     WHERE file.deleted
     LIMIT most_notes
       FOR UPDATE OF file SKIP LOCKED
  )
  DELETE FROM public.note_terms held USING deleted
   WHERE held.workspace_id = deleted.workspace_id AND held.file_id = deleted.id;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed = most_notes;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_drop_deleted_terms() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_drop_deleted_terms() TO notesapp_app;
--> statement-breakpoint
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
     SET text_rule = note.rule, old_links = coalesce(note.old_links, false)
    FROM json_to_recordset(p_notes)
         AS note(file_id uuid, revision_id uuid, body text, rule integer,
                 old_links boolean)
   WHERE s.workspace_id = p_workspace_id AND s.file_id = note.file_id
     AND s.revision_id = note.revision_id AND s.file_id = ANY (held)
     AND note.body IS NULL AND s.text_rule <= note.rule;
  GET DIAGNOSTICS marked = ROW_COUNT;
  WITH notes AS MATERIALIZED (
    SELECT *
      FROM json_to_recordset(p_notes)
           AS note(file_id uuid, revision_id uuid, path text, title text,
                   body text, rule integer, old_links boolean,
                   length integer, holds text[], terms tsvector)
     WHERE note.file_id = ANY (held) AND note.body IS NOT NULL
  ), rows AS (
    INSERT INTO public.search_index AS s
           (workspace_id, file_id, revision_id, path, title, body, text_rule,
            old_links)
    SELECT p_workspace_id, notes.file_id, notes.revision_id, notes.path,
           notes.title, notes.body, notes.rule, coalesce(notes.old_links, false)
      FROM notes
    ON CONFLICT (workspace_id, file_id) DO UPDATE
       SET revision_id = excluded.revision_id, path = excluded.path,
           title = excluded.title, body = excluded.body,
           text_rule = excluded.text_rule, old_links = excluded.old_links
     WHERE s.text_rule <= excluded.text_rule
    RETURNING s.file_id
  ), words AS (
    INSERT INTO public.note_terms
           (workspace_id, file_id, revision_id, length, holds, terms)
    SELECT p_workspace_id, notes.file_id, notes.revision_id, notes.length,
           notes.holds, notes.terms
      FROM notes JOIN rows ON rows.file_id = notes.file_id
     WHERE notes.terms IS NOT NULL
    ON CONFLICT (workspace_id, file_id) DO UPDATE
       SET revision_id = excluded.revision_id, length = excluded.length,
           holds = excluded.holds, terms = excluded.terms
  )
  SELECT count(*) INTO written FROM rows;
  RETURN marked + written;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_fill_search_rows(uuid, json) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_fill_search_rows(uuid, json) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_queue_search_words()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  workspace uuid;
  held text[] := '{}';
  holds text[] := '{}';
BEGIN
  IF TG_OP <> 'INSERT' THEN
    workspace := OLD.workspace_id;
    held := tsvector_to_array(OLD.terms);
  END IF;
  IF TG_OP <> 'DELETE' THEN
    workspace := NEW.workspace_id;
    holds := tsvector_to_array(NEW.terms);
  END IF;
  IF held = holds THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.search_word_changes (workspace_id, added, removed)
  SELECT workspace,
         coalesce(array_agg(changed.word) FILTER (WHERE changed.added), '{}'),
         coalesce(array_agg(changed.word) FILTER (WHERE NOT changed.added), '{}')
    FROM (
      SELECT coalesce(was.word, now.word) AS word, was.word IS NULL AS added,
             (row_number() OVER () - 1) / 1000 AS part
        FROM unnest(held) AS was(word)
        FULL JOIN unnest(holds) AS now(word) ON now.word = was.word
       WHERE was.word IS NULL OR now.word IS NULL
    ) changed
   GROUP BY changed.part;
  RETURN NULL;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_search_words() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_settle_search_words(p_words integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  most_words constant integer := least(greatest(coalesce(p_words, 1), 1), 20000);
  most_changes constant integer := 300;
  change record;
  words integer := 0;
  workspaces uuid[] := '{}';
  positions bigint[] := '{}';
  more boolean := false;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('notesapp:search-words', 0)) THEN
    RETURN false;
  END IF;
  FOR change IN
    SELECT waiting.workspace_id, waiting.position,
           cardinality(waiting.added) + cardinality(waiting.removed) AS words
      FROM public.search_word_changes waiting
     ORDER BY waiting.workspace_id, waiting.position
     LIMIT most_changes + 1
  LOOP
    words := words + change.words;
    more := cardinality(positions) = most_changes
      OR (cardinality(positions) > 0 AND words > most_words);
    EXIT WHEN more;
    workspaces := workspaces || change.workspace_id;
    positions := positions || change.position;
  END LOOP;
  WITH changes AS (
    DELETE FROM public.search_word_changes waiting
     USING unnest(workspaces, positions) AS taken(workspace_id, position)
     WHERE waiting.workspace_id = taken.workspace_id
       AND waiting.position = taken.position
    RETURNING waiting.workspace_id, waiting.added, waiting.removed
  ), counted AS (
    SELECT changes.workspace_id, changed.word, sum(changed.notes)::integer AS notes
      FROM changes
      CROSS JOIN LATERAL (
        SELECT word, 1 AS notes FROM unnest(changes.added) AS word
        UNION ALL
        SELECT word, -1 FROM unnest(changes.removed) AS word
      ) changed
     GROUP BY changes.workspace_id, changed.word
    HAVING sum(changed.notes) <> 0
  ), totals AS MATERIALIZED (
    SELECT counted.workspace_id, counted.word,
           counted.notes + coalesce(held.notes, 0) AS notes
      FROM counted
      LEFT JOIN public.search_words held
        ON held.workspace_id = counted.workspace_id AND held.word = counted.word
  ), gone AS (
    DELETE FROM public.search_words held USING totals
     WHERE held.workspace_id = totals.workspace_id AND held.word = totals.word
       AND totals.notes <= 0
  )
  INSERT INTO public.search_words (workspace_id, word, notes)
  SELECT totals.workspace_id, totals.word, totals.notes
    FROM totals WHERE totals.notes > 0
  ON CONFLICT (workspace_id, word) DO UPDATE SET notes = EXCLUDED.notes;
  RETURN more;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_settle_search_words(integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_settle_search_words(integer) TO notesapp_app;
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
AS $function$ SELECT 99; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
