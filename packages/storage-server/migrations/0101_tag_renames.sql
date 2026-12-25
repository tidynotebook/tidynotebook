CREATE TABLE "tag_rename_notes" (
	"workspace_id" uuid NOT NULL,
	"rename_id" uuid NOT NULL,
	"file_id" uuid NOT NULL,
	"state" text NOT NULL,
	"reason" text,
	"undo_work" "bytea",
	"undo_epoch" integer,
	"places" integer,
	CONSTRAINT "tag_rename_notes_workspace_id_rename_id_file_id_pk" PRIMARY KEY("workspace_id","rename_id","file_id"),
	CONSTRAINT "tag_rename_notes_state_check" CHECK ("tag_rename_notes"."state" in ('waiting', 'same', 'renamed', 'kept', 'undone', 'left'))
);
--> statement-breakpoint
CREATE TABLE "tag_renames" (
	"workspace_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"from_name" text NOT NULL,
	"from_key" text NOT NULL,
	"to_name" text NOT NULL,
	"to_key" text NOT NULL,
	"state" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"step_id" uuid,
	"step_until" timestamp with time zone,
	"undo_room" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "tag_renames_workspace_id_id_pk" PRIMARY KEY("workspace_id","id"),
	CONSTRAINT "tag_renames_state_check" CHECK ("tag_renames"."state" in ('renaming', 'renamed', 'undoing', 'undone'))
);
--> statement-breakpoint
ALTER TABLE "tag_rename_notes" ADD CONSTRAINT "tag_rename_notes_rename_fk" FOREIGN KEY ("workspace_id","rename_id") REFERENCES "public"."tag_renames"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_rename_notes" ADD CONSTRAINT "tag_rename_notes_file_fk" FOREIGN KEY ("workspace_id","file_id") REFERENCES "public"."files"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_renames" ADD CONSTRAINT "tag_renames_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tag_rename_notes_state_idx" ON "tag_rename_notes" USING btree ("workspace_id","rename_id","state","file_id");--> statement-breakpoint
CREATE INDEX "tag_rename_notes_file_idx" ON "tag_rename_notes" USING btree ("workspace_id","file_id");--> statement-breakpoint
CREATE INDEX "tag_renames_expiry_idx" ON "tag_renames" USING btree ("expires_at");
--> statement-breakpoint
-- Each member reads the renames, and a member who can change a note changes
-- them. Only the function that starts a rename adds rows.
ALTER TABLE public.tag_renames ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.tag_renames FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
	EXECUTE format(
		'CREATE POLICY tag_renames_owner_policy ON public.tag_renames '
		'FOR ALL TO %I USING (true) WITH CHECK (true)', current_user
	);
END
$$;
--> statement-breakpoint
CREATE POLICY workspace_read ON public.tag_renames
	FOR SELECT TO notesapp_app
	USING (public.notesapp_is_member(workspace_id));
--> statement-breakpoint
CREATE POLICY workspace_change ON public.tag_renames
	FOR UPDATE TO notesapp_app
	USING (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'))
	WITH CHECK (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'));
--> statement-breakpoint
GRANT SELECT ON public.tag_renames TO notesapp_app;
--> statement-breakpoint
GRANT UPDATE (step_id, step_until) ON public.tag_renames TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER tag_renames_locked_guard
	BEFORE INSERT OR UPDATE OR DELETE ON public.tag_renames
	FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_locked_write('workspace_id', 'workspace');
--> statement-breakpoint
ALTER TABLE public.tag_rename_notes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.tag_rename_notes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
	EXECUTE format(
		'CREATE POLICY tag_rename_notes_owner_policy ON public.tag_rename_notes '
		'FOR ALL TO %I USING (true) WITH CHECK (true)', current_user
	);
END
$$;
--> statement-breakpoint
CREATE POLICY workspace_read ON public.tag_rename_notes
	FOR SELECT TO notesapp_app
	USING (public.notesapp_is_member(workspace_id));
--> statement-breakpoint
CREATE POLICY workspace_change ON public.tag_rename_notes
	FOR UPDATE TO notesapp_app
	USING (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'))
	WITH CHECK (public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor'));
--> statement-breakpoint
GRANT SELECT ON public.tag_rename_notes TO notesapp_app;
--> statement-breakpoint
GRANT UPDATE (state, reason, undo_work, undo_epoch, places) ON public.tag_rename_notes TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER tag_rename_notes_locked_guard
	BEFORE INSERT OR UPDATE OR DELETE ON public.tag_rename_notes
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
    'tag_rename_notes', 'tag_renames',
    'note_terms', 'search_word_changes', 'search_words',
    'revision_contributors', 'note_client_bindings', 'live_paths',
    'publication_reports', 'reading_tickets', 'publications',
    'workspace_welcome_notes', 'workspace_invitations', 'read_only_folders',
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
CREATE OR REPLACE FUNCTION public.notesapp_reserved_workspace_id(p_workspace_id uuid)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  SELECT hashtext(p_workspace_id::text) IN (
    hashtext('notesapp:installation'),
    hashtext('notesapp:account-events'),
    hashtext('notesapp:archive-jobs'),
    hashtext('notesapp:oauth-client-bound'),
    hashtext('notesapp:oauth-client-expiry'),
    hashtext('notesapp:serial:oauth-resource-seed'),
    hashtext('notesapp:job:sync'),
    hashtext('notesapp:job:attachments'),
    hashtext('notesapp:job:objects'),
    hashtext('notesapp:job:publications'),
    hashtext('notesapp:job:tag-renames'),
    hashtext('notesapp:job:attempts'),
    hashtext('notesapp:job:pending'),
    hashtext('notesapp:job:streams'),
    hashtext('notesapp:job:trials'),
    hashtext('notesapp:job:schedules'),
    hashtext('notesapp:job:planner'),
    hashtext('notesapp:job:sender'),
    hashtext('notesapp:job:removals'),
    hashtext('notesapp:job:oauth-clients'),
    hashtext('notesapp:job:oauth-repeats'),
    hashtext('notesapp:job:usage'),
    hashtext('notesapp:job:notes'),
    hashtext('notesapp:job:workspace-erasure')
  );
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_reserved_workspace_id(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_reserved_workspace_id(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_add_undo_room(p_workspace_id uuid, p_rename_id uuid, p_text_delta bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor') THEN
    RAISE EXCEPTION 'notesapp: the member cannot write'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.tag_renames r
     SET undo_room = r.undo_room + p_text_delta
   WHERE r.workspace_id = p_workspace_id AND r.id = p_rename_id
     AND r.state = 'renaming' AND p_text_delta BETWEEN 0 AND 2097152;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notesapp: invalid save of a rename' USING ERRCODE = '42501';
  END IF;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_add_undo_room(uuid, uuid, bigint) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_add_undo_room(uuid, uuid, bigint) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_use_undo_room(p_workspace_id uuid, p_rename_id uuid, p_text_delta bigint)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  owned record;
  above bigint;
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor') THEN
    RAISE EXCEPTION 'notesapp: the member cannot write'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  IF p_text_delta NOT BETWEEN 0 AND 2097152 THEN
    RAISE EXCEPTION 'notesapp: invalid undo of a rename' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO owned FROM public.notesapp_account_usage(p_workspace_id);
  above := least(p_text_delta, greatest(0,
    owned.used_bytes + p_text_delta - owned.limit_bytes,
    owned.text_bytes + p_text_delta - owned.text_limit_bytes));
  UPDATE public.tag_renames r
     SET undo_room = r.undo_room - above
   WHERE r.workspace_id = p_workspace_id AND r.id = p_rename_id
     AND r.state = 'undoing' AND r.undo_room >= above;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  UPDATE public.workspace_usage
     SET bytes_used = bytes_used + p_text_delta, text_bytes = text_bytes + p_text_delta
   WHERE workspace_id = p_workspace_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'notesapp: the workspace has no usage record' USING ERRCODE = '23503';
  END IF;
  RETURN true;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_use_undo_room(uuid, uuid, bigint) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_use_undo_room(uuid, uuid, bigint) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_cleanup_tag_renames(p_batch integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  expired record;
  removed integer;
BEGIN
  SELECT r.workspace_id, r.id INTO expired
    FROM public.tag_renames r
   WHERE r.expires_at <= now()
   ORDER BY r.expires_at
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  DELETE FROM public.tag_rename_notes
   WHERE ctid = ANY (ARRAY(
     SELECT n.ctid FROM public.tag_rename_notes n
      WHERE n.workspace_id = expired.workspace_id AND n.rename_id = expired.id
      LIMIT p_batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed < p_batch THEN
    DELETE FROM public.tag_renames r
     WHERE r.workspace_id = expired.workspace_id AND r.id = expired.id;
    removed := removed + 1;
  END IF;
  RETURN removed;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_cleanup_tag_renames(integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_cleanup_tag_renames(integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_move_tag_rename(p_workspace_id uuid, p_id uuid, p_state text, p_days integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  held record;
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor') THEN
    RAISE EXCEPTION 'notesapp: the member cannot write'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  SELECT r.state, r.to_key, r.started_at INTO held
    FROM public.tag_renames r
   WHERE r.workspace_id = p_workspace_id AND r.id = p_id AND r.expires_at > now()
     FOR UPDATE;
  IF NOT FOUND OR (held.state, p_state) NOT IN (
      ('renaming', 'renamed'), ('renaming', 'undoing'), ('renamed', 'undoing'),
      ('undoing', 'undone')) THEN
    RAISE EXCEPTION 'notesapp: the rename cannot take this state'
      USING ERRCODE = 'check_violation';
  END IF;
  IF p_state = 'undoing' THEN
    IF EXISTS (SELECT 1 FROM public.tag_renames r
        WHERE r.workspace_id = p_workspace_id AND r.id <> p_id AND r.expires_at > now()
          AND r.state IN ('renaming', 'undoing')) THEN
      RETURN 'tag_rename_open';
    END IF;
    IF EXISTS (SELECT 1 FROM public.tag_renames r
        WHERE r.workspace_id = p_workspace_id AND r.id <> p_id AND r.expires_at > now()
          AND r.state = 'renamed' AND r.started_at > held.started_at
          AND (r.from_key = held.to_key
            OR starts_with(r.from_key, held.to_key || '/')
            OR starts_with(held.to_key, r.from_key || '/'))
          AND EXISTS (SELECT 1 FROM public.tag_rename_notes later
            JOIN public.tag_rename_notes own
              ON own.workspace_id = later.workspace_id AND own.file_id = later.file_id
             AND own.rename_id = p_id AND own.state = 'renamed'
           WHERE later.workspace_id = r.workspace_id AND later.rename_id = r.id
             AND later.state = 'renamed')) THEN
      RETURN 'tag_rename_newer';
    END IF;
  END IF;
  IF p_state IN ('renamed', 'undone') THEN
    DELETE FROM public.tag_rename_notes n
     WHERE n.workspace_id = p_workspace_id AND n.rename_id = p_id
       AND (n.state IN ('waiting', 'same') OR (p_state = 'undone' AND n.state = 'kept'));
  END IF;
  UPDATE public.tag_renames r
     SET state = p_state,
         expires_at = greatest(r.expires_at, now() + make_interval(days => p_days))
   WHERE r.workspace_id = p_workspace_id AND r.id = p_id;
  RETURN NULL;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_move_tag_rename(uuid, uuid, text, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_move_tag_rename(uuid, uuid, text, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_start_tag_rename(p_workspace_id uuid, p_id uuid, p_from text, p_from_key text, p_to text, p_to_key text, p_full integer, p_days integer, p_most integer)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF public.notesapp_member_role(p_workspace_id) IS NULL
    OR public.notesapp_member_role(p_workspace_id) NOT IN ('owner', 'admin', 'editor') THEN
    RAISE EXCEPTION 'notesapp: the member cannot write'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  IF EXISTS (SELECT 1 FROM public.tag_renames r
      WHERE r.workspace_id = p_workspace_id AND r.id = p_id) THEN
    RETURN 'mutation_reused';
  END IF;
  IF EXISTS (SELECT 1 FROM public.tag_renames r
      WHERE r.workspace_id = p_workspace_id AND r.expires_at > now()
        AND r.state IN ('renaming', 'undoing')) THEN
    RETURN 'tag_rename_open';
  END IF;
  IF (SELECT count(*) FROM public.tag_renames r
      WHERE r.workspace_id = p_workspace_id AND r.expires_at > now()
        AND r.state = 'renamed') >= p_most THEN
    RETURN 'tag_rename_limit';
  END IF;
  IF NOT (SELECT room.enough
      FROM public.notesapp_tag_rename_room(p_workspace_id, p_from_key, p_full) room) THEN
    RETURN CASE WHEN public.notesapp_allows_quota_cleanup(p_workspace_id)
      THEN 'managed_quota' ELSE 'quota' END;
  END IF;
  UPDATE public.tag_renames r SET expires_at = now()
   WHERE r.workspace_id = p_workspace_id AND r.id IN (
     SELECT old.id FROM public.tag_renames old
      WHERE old.workspace_id = p_workspace_id AND old.expires_at > now()
        AND old.state = 'undone'
      ORDER BY old.started_at DESC, old.id
      OFFSET p_most);
  INSERT INTO public.tag_renames (workspace_id, id, from_name, from_key, to_name, to_key, state, expires_at)
  VALUES (p_workspace_id, p_id, p_from, p_from_key, p_to, p_to_key, 'renaming',
          now() + make_interval(days => p_days));
  INSERT INTO public.tag_rename_notes (workspace_id, rename_id, file_id, state)
  SELECT p_workspace_id, p_id, t.file_id, 'waiting'
    FROM public.note_tags t
    JOIN public.files f
      ON f.workspace_id = t.workspace_id AND f.id = t.file_id
     AND f.head_revision_id = t.revision_id AND NOT f.deleted
   WHERE t.workspace_id = p_workspace_id
     AND (p_from_key = ANY (t.keys) OR cardinality(t.keys) >= p_full);
  RETURN NULL;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_start_tag_rename(uuid, uuid, text, text, text, text, integer, integer, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_start_tag_rename(uuid, uuid, text, text, text, text, integer, integer, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_tag_rename_candidates(p_workspace_id uuid, p_key text, p_full integer, p_after uuid, p_limit integer)
 RETURNS TABLE(file_id uuid, remaining integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT t.file_id, (count(*) OVER ())::integer
      FROM public.note_tags t
      JOIN public.files f
        ON f.workspace_id = t.workspace_id AND f.id = t.file_id
       AND f.head_revision_id = t.revision_id AND NOT f.deleted
     WHERE t.workspace_id = p_workspace_id AND t.file_id > p_after
       AND (p_key = ANY (t.keys) OR cardinality(t.keys) >= p_full)
     ORDER BY t.file_id
     LIMIT least(greatest(p_limit, 1), 100);
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_tag_rename_candidates(uuid, text, integer, uuid, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_tag_rename_candidates(uuid, text, integer, uuid, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_tag_rename_room(p_workspace_id uuid, p_key text, p_full integer)
 RETURNS TABLE(bytes bigint, enough boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  needed bigint;
BEGIN
  IF NOT public.notesapp_is_member(p_workspace_id) THEN
    RETURN;
  END IF;
  SELECT coalesce(sum(c.size + 2 * (1024 + 512)), 0)::bigint INTO needed
    FROM public.note_tags t
    JOIN public.files f
      ON f.workspace_id = t.workspace_id AND f.id = t.file_id
     AND f.head_revision_id = t.revision_id AND NOT f.deleted
    JOIN public.revisions v
      ON v.workspace_id = f.workspace_id AND v.id = f.head_revision_id
    JOIN public.contents c
      ON c.workspace_id = v.workspace_id AND c.digest = v.content_digest
   WHERE t.workspace_id = p_workspace_id
     AND (p_key = ANY (t.keys) OR cardinality(t.keys) >= p_full);
  RETURN QUERY
    SELECT needed,
           needed = 0
           OR (used.bytes + needed <= a.limit_bytes - 1048576
             AND (a.text_limit_bytes IS NULL
               OR used.texts + needed <= a.text_limit_bytes - 1048576))
      FROM public.accounts a
     CROSS JOIN LATERAL (
       SELECT coalesce(sum(u.bytes_used), 0) AS bytes, coalesce(sum(u.text_bytes), 0) AS texts
         FROM public.workspace_usage u
         JOIN public.memberships m ON m.workspace_id = u.workspace_id
         JOIN public.workspaces w ON w.id = u.workspace_id AND w.deleting_at IS NULL
        WHERE m.account_id = a.id AND m.role = 'owner'
     ) used
     WHERE a.id = public.notesapp_workspace_owner(p_workspace_id);
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_tag_rename_room(uuid, text, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_tag_rename_room(uuid, text, integer) TO notesapp_app;
--> statement-breakpoint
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
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_tag_renames(uuid, uuid, integer) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_tag_renames(uuid, uuid, integer) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 102; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
