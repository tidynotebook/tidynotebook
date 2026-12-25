CREATE TABLE "note_terms" (
	"workspace_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"length" integer NOT NULL,
	"holds" text[] NOT NULL,
	"terms" "tsvector" NOT NULL,
	CONSTRAINT "note_terms_workspace_id_file_id_pk" PRIMARY KEY("workspace_id","file_id")
);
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
	"in_doubt" boolean DEFAULT false NOT NULL,
	CONSTRAINT "search_words_workspace_id_word_pk" PRIMARY KEY("workspace_id","word")
);
--> statement-breakpoint
ALTER TABLE "note_terms" ADD CONSTRAINT "note_terms_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "note_terms" ADD CONSTRAINT "note_terms_file_fk" FOREIGN KEY ("workspace_id","file_id") REFERENCES "public"."files"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_word_changes" ADD CONSTRAINT "search_word_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_words" ADD CONSTRAINT "search_words_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "note_terms_terms_idx" ON "note_terms" USING gin ("workspace_id","terms") WITH (fastupdate=false);--> statement-breakpoint
CREATE INDEX "search_words_in_doubt_idx" ON "search_words" USING btree ("workspace_id","word") WHERE "search_words"."in_doubt";--> statement-breakpoint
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
CREATE OR REPLACE FUNCTION public.notesapp_settle_search_words(p_changes integer, p_words integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  workspaces uuid[];
  positions bigint[];
  doubted integer;
BEGIN
  IF NOT pg_try_advisory_xact_lock(hashtextextended('notesapp:search-words', 0)) THEN
    RETURN false;
  END IF;
  SELECT array_agg(taken.workspace_id), array_agg(taken.position)
    INTO workspaces, positions
    FROM (
      SELECT change.workspace_id, change.position
        FROM public.search_word_changes change
       ORDER BY change.workspace_id, change.position
       LIMIT p_changes
    ) taken;
  IF positions IS NOT NULL THEN
    INSERT INTO public.search_words (workspace_id, word)
    SELECT DISTINCT change.workspace_id, word.added
      FROM unnest(workspaces, positions) AS taken(workspace_id, position)
      JOIN public.search_word_changes change USING (workspace_id, position)
      CROSS JOIN LATERAL unnest(change.added) AS word(added)
    ON CONFLICT DO NOTHING;
    UPDATE public.search_words held SET in_doubt = true
      FROM (
        SELECT DISTINCT change.workspace_id, word.removed
          FROM unnest(workspaces, positions) AS taken(workspace_id, position)
          JOIN public.search_word_changes change USING (workspace_id, position)
          CROSS JOIN LATERAL unnest(change.removed) AS word(removed)
      ) gone
     WHERE held.workspace_id = gone.workspace_id AND held.word = gone.removed
       AND NOT held.in_doubt;
    DELETE FROM public.search_word_changes change
     USING unnest(workspaces, positions) AS taken(workspace_id, position)
     WHERE change.workspace_id = taken.workspace_id
       AND change.position = taken.position;
    IF cardinality(positions) = p_changes THEN
      RETURN true;
    END IF;
  END IF;
  -- The probe sees each save that committed before this statement. The count
  -- keeps the planner from a read of the words of every note.
  WITH doubt AS MATERIALIZED (
    SELECT word.workspace_id, word.word,
           (
             SELECT count(*) FROM public.note_terms note
              WHERE note.workspace_id = word.workspace_id
                AND note.terms @@ ('''' || replace(replace(word.word, '\', '\\'), '''', '''''') || '''')::tsquery
           ) > 0 AS found
      FROM (
        SELECT held.workspace_id, held.word FROM public.search_words held
         WHERE held.in_doubt LIMIT p_words
      ) word
  ), kept AS (
    UPDATE public.search_words held SET in_doubt = false FROM doubt
     WHERE held.workspace_id = doubt.workspace_id AND held.word = doubt.word AND doubt.found
  ), dropped AS (
    DELETE FROM public.search_words held USING doubt
     WHERE held.workspace_id = doubt.workspace_id AND held.word = doubt.word AND NOT doubt.found
  )
  SELECT count(*) INTO doubted FROM doubt;
  RETURN doubted = p_words;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_settle_search_words(integer, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_settle_search_words(integer, integer) TO notesapp_app;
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
