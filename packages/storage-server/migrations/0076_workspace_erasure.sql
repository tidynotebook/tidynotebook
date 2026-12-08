-- A workspace delete hides the workspace in one short transaction and queues
-- its rows. The erase job then removes the rows in bounded batches, so a
-- workspace of any size is deleted without one long statement.
ALTER TABLE public.workspaces ADD COLUMN deleting_at timestamptz;
--> statement-breakpoint
CREATE TABLE public.workspace_erasures (
  workspace_id uuid PRIMARY KEY,
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0,
  last_failed_at timestamptz,
  rows_erased_at timestamptz
);
--> statement-breakpoint
-- The erase batches look up each removed revision in files_head_revision_idx,
-- and each removed membership in tasks_assignee_idx. An operator can build
-- both CONCURRENTLY before the rollout with the same names and definitions.
CREATE INDEX IF NOT EXISTS files_head_revision_idx ON public.files (workspace_id, head_revision_id)
  WHERE head_revision_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS tasks_assignee_idx ON public.tasks (workspace_id, assignee_id)
  WHERE assignee_id IS NOT NULL;
--> statement-breakpoint
-- IF NOT EXISTS keeps an index that a failed concurrent build left invalid.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_index i
      WHERE i.indexrelid IN ('public.files_head_revision_idx'::regclass, 'public.tasks_assignee_idx'::regclass)
        AND NOT (i.indisvalid AND i.indisready)) THEN
    RAISE EXCEPTION 'notesapp: drop the invalid index files_head_revision_idx or tasks_assignee_idx and build it again';
  END IF;
END
$$;
--> statement-breakpoint
CREATE INDEX workspace_erasures_requested ON public.workspace_erasures (requested_at);
--> statement-breakpoint
-- Tells each member that its access ended. The membership rows stay until
-- the erase batches have removed the tasks that name them, so the assignee
-- foreign key holds. The delete marker hides the workspace from every
-- membership check in the meantime.
CREATE FUNCTION public.notesapp_end_workspace_access(p_workspace_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  member_id uuid;
  next_cursor bigint;
BEGIN
  FOR member_id IN SELECT account_id FROM public.memberships
    WHERE workspace_id = p_workspace_id ORDER BY account_id LOOP
    UPDATE public.workspace_cursors SET last_cursor = last_cursor + 1
      WHERE workspace_id = p_workspace_id RETURNING last_cursor INTO STRICT next_cursor;
    INSERT INTO public.sync_changes (workspace_id, cursor, entity_kind, entity_id, deleted)
      VALUES (p_workspace_id, next_cursor, 'membership', member_id, true);
    PERFORM pg_notify('notesapp_sync', 'a:' || member_id::text);
  END LOOP;
END $$;
--> statement-breakpoint
-- Stops at most p_batch open imports of the workspace or, when none is open,
-- queues at most p_batch of its import sessions for removal. The delete request calls it
-- once so that its own cleanup can remove the uploads at once, and the
-- erase steps call it until no work is left.
CREATE FUNCTION public.notesapp_stop_workspace_imports(p_workspace_id uuid, p_batch integer)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  removed integer := 0;
  intake record;
BEGIN
  -- Open imports stop, and their uploads and sessions are queued for removal,
  -- before the rows that name them go.
  FOR intake IN
    SELECT u.account_id, u.import_id, u.session_id, u.generation
      FROM public.archive_import_uploads u
      WHERE u.workspace_id = p_workspace_id AND NOT u.closed
      ORDER BY u.account_id, u.import_id LIMIT p_batch
  LOOP
    UPDATE public.archive_import_uploads SET closed = true, parts = NULL,
        previous_parts = '[]', generation = NULL
      WHERE workspace_id = p_workspace_id AND account_id = intake.account_id
        AND import_id = intake.import_id;
    PERFORM public.notesapp_queue_archive_intake_removal(p_workspace_id, intake.account_id,
      'staging/imports/' || intake.account_id || '/' || p_workspace_id || '/' || intake.import_id || '.zip',
      intake.session_id, intake.generation);
    removed := removed + 1;
  END LOOP;
  IF removed > 0 THEN RETURN removed; END IF;
  FOR intake IN
    SELECT d.account_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      WHERE d.workspace_id = p_workspace_id AND d.action = 'session'
        AND (d.due_at > clock_timestamp() OR NOT EXISTS (SELECT 1 FROM public.archive_import_deletes o
          WHERE o.object_key = d.object_key AND o.action = 'object'))
      ORDER BY d.object_key LIMIT p_batch
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(p_workspace_id, intake.account_id,
      intake.object_key, intake.session_id, intake.generation);
    removed := removed + 1;
  END LOOP;
  RETURN removed;
END $$;
--> statement-breakpoint
-- archive_import_results forces row security and had no policy for the schema
-- owner, so the erase steps saw none of its rows and the final workspace
-- delete cascaded all of them in one statement.
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY archive_import_result_owner_read ON public.archive_import_results FOR SELECT TO %I USING (true)',
    current_user
  );
  EXECUTE format(
    'CREATE POLICY archive_import_result_owner_delete ON public.archive_import_results FOR DELETE TO %I USING (true)',
    current_user
  );
END
$$;
--> statement-breakpoint
-- Every access path to a workspace goes through a membership, a publication
-- token, or an invitation token. All three end here, in the transaction of
-- the request, before any row of the workspace is erased: the delete marker
-- ends the memberships, and the links and invitations go.
CREATE FUNCTION public.notesapp_queue_workspace_erasure(p_workspace_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.workspaces SET deleting_at = coalesce(deleting_at, clock_timestamp())
    WHERE id = p_workspace_id;
  UPDATE public.publications SET revoked_at = now()
    WHERE workspace_id = p_workspace_id AND revoked_at IS NULL;
  DELETE FROM public.workspace_invitations WHERE workspace_id = p_workspace_id;
  PERFORM public.notesapp_end_workspace_access(p_workspace_id);
  -- Open import uploads stop now, not when the erase removes the workspace row.
  INSERT INTO public.archive_multipart_scans (scope) VALUES (p_workspace_id::text)
    ON CONFLICT DO NOTHING;
  PERFORM public.notesapp_stop_workspace_imports(p_workspace_id, 16);
  INSERT INTO public.workspace_erasures (workspace_id) VALUES (p_workspace_id)
    ON CONFLICT (workspace_id) DO NOTHING;
END $$;
--> statement-breakpoint
-- A workspace that waits for its erase counts as gone for its open uploads.
CREATE OR REPLACE FUNCTION public.notesapp_save_archive_multipart_page(
  p_scope text, p_version bigint, p_key_marker text, p_upload_id_marker text,
  p_client_order boolean, p_sessions jsonb, p_delay bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_scope <> 'all' AND p_key_marker IS NULL THEN
    DELETE FROM public.archive_multipart_scans WHERE scope = p_scope AND version = p_version;
  ELSE
    UPDATE public.archive_multipart_scans SET version = version + 1,
      key_marker = p_key_marker, upload_id_marker = p_upload_id_marker,
      client_order = p_client_order,
      ready_at = clock_timestamp() + CASE WHEN p_key_marker IS NULL THEN interval '1 hour' ELSE interval '0' END
    WHERE scope = p_scope AND version = p_version;
  END IF;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.archive_multipart_retries (object_key, session_id, workspace_id, not_before)
  SELECT s.key, s."sessionId", s."workspaceId", clock_timestamp() + p_delay * interval '1 millisecond'
  FROM jsonb_to_recordset(p_sessions) AS s(key text, "sessionId" text, "accountId" uuid, "workspaceId" uuid, "importId" uuid)
  WHERE (p_scope = 'all' OR p_scope = s."workspaceId"::text)
    AND (NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = s."workspaceId" AND w.deleting_at IS NULL)
      OR NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = s."accountId" AND a.removed_at IS NULL)
      OR EXISTS (SELECT 1 FROM public.archive_import_uploads u
        WHERE u.workspace_id = s."workspaceId" AND u.account_id = s."accountId" AND u.import_id = s."importId" AND u.closed
          AND NOT EXISTS (SELECT 1 FROM public.archive_import_deletes d
            WHERE d.object_key = s.key AND d.action = 'session'
              AND d.retirement_observed_at IS NOT NULL AND NOT d.retirement_delete_started)))
  ON CONFLICT DO NOTHING;
END
$$;
--> statement-breakpoint
-- An archive job of a member does not hold the uploads of a workspace that waits for its erase.
CREATE OR REPLACE FUNCTION public.notesapp_due_archive_import_deletes(p_now timestamptz, p_workspace uuid, p_verify_activity boolean DEFAULT true)
RETURNS TABLE (object_key text, action text, session_id text, retirement_observed_at timestamptz, retirement_delete_started boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- Share the reservation lock so a completion cannot start before retirement commits.
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  PERFORM public.notesapp_prune_archive_jobs();

  IF p_workspace IS NULL THEN
    DELETE FROM public.archive_delete_claims claim WHERE claim.object_key IN (
      SELECT expired.object_key FROM public.archive_delete_claims expired
      WHERE expired.expires_at <= clock_timestamp()
      ORDER BY expired.expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
    );
  END IF;

  RETURN QUERY
    WITH eligible AS MATERIALIZED (
      SELECT d.*, intake.id AS import_id, u.closed,
        (w.id IS NOT NULL AND a.id IS NOT NULL) AS scope_exists
      FROM public.archive_import_deletes d
      CROSS JOIN LATERAL (
        SELECT substring(d.object_key FROM
          '^staging/imports/[^/]+/[^/]+/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[.]zip$')::uuid AS id
      ) AS intake
      LEFT JOIN public.archive_import_uploads u
        ON u.workspace_id = d.workspace_id AND u.account_id = d.account_id AND u.import_id = intake.id
      LEFT JOIN public.workspaces w ON w.id = d.workspace_id AND w.deleting_at IS NULL
      LEFT JOIN public.accounts a ON a.id = d.account_id AND a.removed_at IS NULL
      WHERE d.due_at <= CASE WHEN p_workspace IS NULL THEN p_now ELSE greatest(p_now, statement_timestamp()) END
        AND (p_workspace IS NULL OR d.workspace_id = p_workspace)
        AND (p_verify_activity OR d.retirement_observed_at IS NULL OR d.retirement_delete_started)
        AND NOT EXISTS (
          SELECT 1 FROM public.archive_jobs j
          WHERE j.id = d.generation OR (intake.id IS NOT NULL AND w.id IS NOT NULL AND j.account_id = d.account_id)
        )
        AND (NOT d.intake_confirmed OR u.closed OR w.id IS NULL OR a.id IS NULL)
        AND (d.action = 'session' OR NOT EXISTS (
          SELECT 1 FROM public.archive_import_deletes s WHERE s.object_key = d.object_key AND s.action = 'session'
        ))
      ORDER BY d.due_at, d.object_key, d.action LIMIT 100
    ), retired AS (
      INSERT INTO public.archive_import_uploads (workspace_id, account_id, import_id, closed)
        SELECT DISTINCT e.workspace_id, e.account_id, e.import_id, true FROM eligible e
        WHERE e.import_id IS NOT NULL AND e.scope_exists AND e.closed IS DISTINCT FROM true
        ON CONFLICT (workspace_id, account_id, import_id) DO UPDATE
          SET closed = true, parts = NULL, previous_parts = '[]', generation = NULL
    )
    SELECT e.object_key, e.action, e.session_id,
      CASE WHEN e.action = 'session' THEN e.retirement_observed_at END,
      e.retirement_delete_started FROM eligible e
      ORDER BY e.due_at, e.object_key, e.action;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_delete_workspace(p_workspace_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  caller uuid := public.notesapp_current_account();
  member_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::text)::bigint);
  IF public.notesapp_member_role(p_workspace_id) IS DISTINCT FROM 'owner' THEN
    RAISE EXCEPTION 'Only the owner can delete a workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace_id);
  FOR member_id IN SELECT account_id FROM public.memberships
    WHERE workspace_id = p_workspace_id ORDER BY account_id LOOP
    PERFORM public.notesapp_lock_account(member_id);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
      WHERE m.account_id = caller AND m.workspace_id <> p_workspace_id AND w.deleting_at IS NULL) THEN
    RAISE EXCEPTION 'An account keeps its last workspace' USING ERRCODE = '42501';
  END IF;
  PERFORM public.notesapp_transfer_stranded_members(p_workspace_id, caller);
  PERFORM public.notesapp_queue_workspace_erasure(p_workspace_id);
END $$;
--> statement-breakpoint
-- An owner account that goes queues its workspaces like a workspace delete.
CREATE OR REPLACE FUNCTION public.notesapp_remove_account(p_account_id uuid)
	RETURNS void
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	DECLARE
		target record;
    affected uuid;
		held record;
	BEGIN
		PERFORM public.notesapp_lock_installation();
		IF public.notesapp_current_account() IS DISTINCT FROM p_account_id
			AND NOT public.notesapp_is_administrator()
			AND NOT public.notesapp_is_operator() THEN
			RAISE EXCEPTION 'notesapp: only the account or an administrator can remove it'
				USING ERRCODE = '42501';
		END IF;
		SELECT a.installation_role, a.state INTO target FROM public.accounts a
		WHERE a.id = p_account_id AND a.removed_at IS NULL;
		IF NOT FOUND THEN
			RAISE EXCEPTION 'notesapp: no such account' USING ERRCODE = 'P0002';
		END IF;
		IF public.notesapp_current_account() = p_account_id
			AND target.state <> 'enabled' THEN
			RAISE EXCEPTION 'notesapp: a disabled account cannot remove itself'
				USING ERRCODE = '42501';
		END IF;
		PERFORM public.notesapp_keep_administrator(p_account_id,
			target.installation_role, target.state, true);
		FOR held IN
			SELECT m.workspace_id, m.role FROM public.memberships m
			WHERE m.account_id = p_account_id ORDER BY m.workspace_id
		LOOP
			PERFORM pg_advisory_xact_lock(hashtext(held.workspace_id::text)::bigint);
		END LOOP;
		FOR affected IN
      SELECT p_account_id
      UNION SELECT member.account_id FROM public.memberships member
        JOIN public.memberships account_owner ON account_owner.workspace_id = member.workspace_id
        WHERE account_owner.account_id = p_account_id AND account_owner.role = 'owner'
      ORDER BY 1
    LOOP
      PERFORM public.notesapp_lock_account(affected);
    END LOOP;
		-- A workspace that waits for its erase keeps its rows until the erase.
		FOR held IN
			SELECT m.workspace_id, m.role FROM public.memberships m
			JOIN public.workspaces w ON w.id = m.workspace_id
			WHERE m.account_id = p_account_id AND w.deleting_at IS NULL ORDER BY m.workspace_id
		LOOP
			IF held.role = 'owner' THEN
				PERFORM public.notesapp_transfer_stranded_members(held.workspace_id, p_account_id);
				PERFORM public.notesapp_queue_workspace_erasure(held.workspace_id);
			ELSE
				DELETE FROM public.memberships
				WHERE workspace_id = held.workspace_id AND account_id = p_account_id;
        PERFORM public.notesapp_membership_changed(held.workspace_id, p_account_id, true);
			END IF;
		END LOOP;
		DELETE FROM public.account_preferences WHERE account_id = p_account_id;
		DELETE FROM public.account_audit_events WHERE account_id = p_account_id;
		DELETE FROM public.account_handoffs WHERE account_id = p_account_id;
		DELETE FROM public.auth_user u
		USING public.account_identities ai
		WHERE ai.account_id = p_account_id AND u.id = ai.auth_user_id;
		UPDATE public.accounts SET
			removed_at = now(),
			state = 'disabled',
			installation_role = 'member',
			address_proof = NULL,
			removal_at = NULL,
			removal_notices = 0
		WHERE id = p_account_id;
		PERFORM public.notesapp_record_account_event(p_account_id, 'removed');
	END
	$$;
--> statement-breakpoint
-- One step deletes at most p_batch rows of the first table that still holds
-- rows of the workspace, children before parents, and answers true once only
-- the small rows of the workspace itself were left and are gone too. The
-- caller holds the workspace lock and the purge setting.
CREATE FUNCTION public.notesapp_erase_workspace_step(p_workspace_id uuid, p_batch integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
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
    'search_index', 'snapshot_items', 'snapshots', 'sync_changes', 'note_links',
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
END $$;
--> statement-breakpoint
-- One batch of the erase job, in its own short transaction, so a failure or
-- a stop between calls loses nothing: the next call goes on. The queue row
-- stays until the stored objects of the workspace are deleted too, so the age
-- signal covers that cleanup.
CREATE FUNCTION public.notesapp_erase_workspace_batch(p_workspace_id uuid, p_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  prior_purge text := coalesce(current_setting('notesapp.purge', true), '');
  done boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::text)::bigint);
  IF NOT EXISTS (SELECT 1 FROM public.workspace_erasures
      WHERE workspace_id = p_workspace_id AND rows_erased_at IS NULL) THEN
    RAISE EXCEPTION 'notesapp: the workspace is not queued for erasure' USING ERRCODE = '42501';
  END IF;
  -- The history tables refuse a delete outside a purge. An error rolls the
  -- setting back with its statement, so only the normal exit restores it.
  PERFORM set_config('notesapp.purge', 'on', true);
  done := public.notesapp_erase_workspace_step(p_workspace_id, greatest(1, least(p_limit, 10000)));
  PERFORM set_config('notesapp.purge', prior_purge, true);
  RETURN done;
END $$;
--> statement-breakpoint
-- The member and workspace delete triggers of migration 0071 queue the import
-- cleanup in one statement. For a workspace that waits for its erase, the
-- erase steps above do that work in bounded batches instead.
CREATE OR REPLACE FUNCTION public.notesapp_queue_workspace_archive_deletes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
BEGIN
  IF OLD.deleting_at IS NOT NULL THEN RETURN OLD; END IF;
  -- The upload and its scheduled session cleanup can both name the intake.
  FOR intake IN
    SELECT d.account_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      WHERE d.workspace_id = OLD.id AND d.action = 'session'
    UNION ALL
    SELECT u.account_id, 'staging/imports/' || u.account_id || '/' || OLD.id || '/' || u.import_id || '.zip',
      u.session_id, u.generation
      FROM public.archive_import_uploads u WHERE u.workspace_id = OLD.id AND NOT u.closed
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(
      OLD.id, intake.account_id, intake.object_key, intake.session_id, intake.generation);
  END LOOP;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_queue_removed_member_archive_deletes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id AND deleting_at IS NULL) THEN
    RETURN OLD;
  END IF;
  FOR intake IN
    SELECT DISTINCT ON (candidates.import_id) candidates.import_id, candidates.session_id FROM (
      SELECT substring(d.object_key FROM
        '^staging/imports/[^/]+/[^/]+/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})[.]zip$')::uuid AS import_id,
        d.session_id, 1 AS priority
        FROM public.archive_import_deletes d
        WHERE d.workspace_id = OLD.workspace_id AND d.account_id = OLD.account_id AND d.action = 'session'
      UNION ALL
      SELECT u.import_id, u.session_id, 0 FROM public.archive_import_uploads u
        WHERE u.workspace_id = OLD.workspace_id AND u.account_id = OLD.account_id AND NOT u.closed
    ) AS candidates WHERE candidates.import_id IS NOT NULL
    ORDER BY candidates.import_id, candidates.session_id IS NULL, candidates.priority
  LOOP
    INSERT INTO public.archive_import_uploads (workspace_id, account_id, import_id, closed)
      VALUES (OLD.workspace_id, OLD.account_id, intake.import_id, true)
      ON CONFLICT (workspace_id, account_id, import_id) DO UPDATE
        SET closed = true, parts = NULL, previous_parts = '[]', generation = NULL;
    PERFORM public.notesapp_queue_archive_intake_removal(
      OLD.workspace_id, OLD.account_id,
      'staging/imports/' || OLD.account_id || '/' || OLD.workspace_id || '/' || intake.import_id || '.zip',
      intake.session_id, NULL);
  END LOOP;
  RETURN OLD;
END
$$;
--> statement-breakpoint
-- A workspace that waits for its erase keeps its membership rows until the
-- erase batches remove its tasks. Every function below that reads a
-- membership to grant access, count seats or usage, or send a reminder
-- treats such a workspace as gone. The erase steps close its imports, so the
-- account removal trigger skips it too.
CREATE OR REPLACE FUNCTION public.notesapp_is_member(p_workspace_id uuid) RETURNS boolean
	LANGUAGE sql
	STABLE
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
		SELECT EXISTS (
			SELECT 1
			FROM public.memberships m
			JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
			WHERE m.workspace_id = p_workspace_id
				AND m.account_id = public.notesapp_current_account()
		)
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_member_role(p_workspace_id uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT CASE WHEN m.role <> 'owner' AND NOT public.notesapp_workspace_live_collaboration(p_workspace_id)
    THEN 'viewer' ELSE m.role::text END
  FROM public.memberships m
  JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
  WHERE m.workspace_id = p_workspace_id AND m.account_id = public.notesapp_current_account()
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_shares_workspace_with(p_account_id uuid)
	RETURNS boolean
	LANGUAGE sql
	STABLE
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
		SELECT p_account_id = public.notesapp_current_account()
			OR EXISTS (
				SELECT 1
				FROM public.memberships mine
				JOIN public.memberships theirs
					ON theirs.workspace_id = mine.workspace_id
				JOIN public.workspaces w ON w.id = mine.workspace_id AND w.deleting_at IS NULL
				WHERE mine.account_id = public.notesapp_current_account()
					AND theirs.account_id = p_account_id
			)
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_notice_access(
		p_session_id text,
		p_account_id uuid)
	RETURNS uuid[]
	LANGUAGE sql
	STABLE
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
		SELECT CASE WHEN EXISTS (
			SELECT 1 FROM public.auth_session s
			JOIN public.account_identities ai ON ai.auth_user_id = s.user_id
			JOIN public.accounts a ON a.id = ai.account_id
			WHERE s.id = p_session_id
				AND s.expires_at > now()
				AND a.id = p_account_id
				AND a.state = 'enabled'
				AND a.removed_at IS NULL)
		THEN coalesce(
			(SELECT array_agg(m.workspace_id ORDER BY m.workspace_id)
				FROM public.memberships m
				JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
				WHERE m.account_id = p_account_id),
			'{}'::uuid[])
		ELSE NULL END
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_owner_seat_counts(p_owner uuid, p_emails text[])
RETURNS TABLE(members_used integer, pending_invites integer, additional_places integer)
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  WITH owned AS MATERIALIZED (
    SELECT m.workspace_id FROM public.memberships m
      JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
    WHERE m.account_id = p_owner AND m.role = 'owner'
  ), counted AS MATERIALIZED (
    SELECT DISTINCT m.account_id FROM public.memberships m JOIN owned USING (workspace_id)
    WHERE m.account_id <> p_owner
  ), addresses AS MATERIALIZED (
    SELECT lower(btrim(u.email)) AS email FROM public.account_identities ai
      JOIN public.auth_user u ON u.id = ai.auth_user_id
    WHERE ai.account_id = p_owner OR ai.account_id IN (SELECT account_id FROM counted)
  ), reserved AS MATERIALIZED (
    SELECT DISTINCT i.email FROM public.workspace_invitations i JOIN owned USING (workspace_id)
    WHERE i.status = 'pending' AND i.expires_at > now()
      AND i.email NOT IN (SELECT email FROM addresses)
  )
  SELECT (SELECT count(*) FROM counted)::integer,
    (SELECT count(*) FROM reserved)::integer,
    (SELECT count(*) FROM (
      SELECT unnest(p_emails) AS email
      EXCEPT SELECT email FROM addresses
      EXCEPT SELECT email FROM reserved
    ) candidates)::integer
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_owner_workspace_memberships(p_owner uuid, p_member uuid)
RETURNS integer
LANGUAGE sql STABLE SET search_path = pg_catalog, public AS $$
  SELECT count(*)::integer FROM public.memberships owned
    JOIN public.memberships m ON m.workspace_id = owned.workspace_id
    JOIN public.workspaces w ON w.id = owned.workspace_id AND w.deleting_at IS NULL
  WHERE owned.account_id = p_owner AND owned.role = 'owner'
    AND m.account_id = p_member AND m.role <> 'owner'
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_notify_owner_seats(p_owner uuid)
RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  recipient uuid;
BEGIN
  IF (SELECT member_limit FROM public.accounts WHERE id = p_owner) IS NULL THEN RETURN; END IF;
  FOR recipient IN
    SELECT p_owner UNION
    SELECT m.account_id FROM public.memberships m JOIN public.memberships owned USING (workspace_id)
      JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
    WHERE owned.account_id = p_owner AND owned.role = 'owner' AND m.role = 'admin'
  LOOP
    PERFORM pg_notify('notesapp_sync', 'a:' || recipient::text);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_account_usage(p_workspace_id uuid)
	RETURNS TABLE (
		used_bytes bigint,
		limit_bytes bigint,
		text_bytes bigint,
		text_limit_bytes bigint,
		standing text)
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	DECLARE
		owner_id uuid;
	BEGIN
		IF NOT public.notesapp_is_member(p_workspace_id) THEN
			RAISE EXCEPTION 'notesapp: the account is not a member of this workspace'
				USING ERRCODE = '42501';
		END IF;
		owner_id := public.notesapp_workspace_owner(p_workspace_id);
		IF owner_id IS NULL THEN
			RAISE EXCEPTION 'notesapp: the workspace has no owner'
				USING ERRCODE = '23503';
		END IF;
		PERFORM public.notesapp_lock_account(owner_id);
		RETURN QUERY
		SELECT coalesce((SELECT sum(w.bytes_used) FROM public.workspace_usage w
				JOIN public.memberships m ON m.workspace_id = w.workspace_id
				JOIN public.workspaces live ON live.id = w.workspace_id AND live.deleting_at IS NULL
				WHERE m.account_id = owner_id AND m.role = 'owner'), 0)::bigint,
			a.limit_bytes,
			coalesce((SELECT sum(w.text_bytes) FROM public.workspace_usage w
				JOIN public.memberships m ON m.workspace_id = w.workspace_id
				JOIN public.workspaces live ON live.id = w.workspace_id AND live.deleting_at IS NULL
				WHERE m.account_id = owner_id AND m.role = 'owner'), 0)::bigint,
			a.text_limit_bytes,
			public.notesapp_effective_standing(a)::text
		FROM public.accounts a WHERE a.id = owner_id;
	END
	$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_create_workspace(
		p_workspace_id uuid,
		p_name text)
	RETURNS void
	LANGUAGE plpgsql
	SECURITY DEFINER
	SET search_path = pg_catalog, public
	AS $$
	DECLARE
		creator uuid := public.notesapp_current_account();
		owned_limit integer;
	BEGIN
		IF creator IS NULL THEN
			RAISE EXCEPTION 'notesapp: the transaction has no account identity'
				USING ERRCODE = '42501';
		END IF;
		IF NOT public.notesapp_account_writable(creator) THEN
			RAISE EXCEPTION 'notesapp: the account is locked'
				USING ERRCODE = 'NA004';
		END IF;
		PERFORM public.notesapp_lock_account(creator);
		SELECT (plan_limits ->> 'ownedWorkspaces')::integer INTO owned_limit
			FROM public.accounts WHERE id = creator;
		IF owned_limit IS NOT NULL AND
			(SELECT count(*) FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
				WHERE m.account_id = creator AND m.role = 'owner' AND w.deleting_at IS NULL) >= owned_limit THEN
			RAISE EXCEPTION 'notesapp: workspace count limit' USING ERRCODE = 'NA007';
		END IF;
		INSERT INTO public.workspaces (id, name, personal)
			VALUES (p_workspace_id, p_name, false);
		INSERT INTO public.workspace_usage (workspace_id, bytes_used)
			VALUES (p_workspace_id, 0);
		INSERT INTO public.workspace_cursors (workspace_id, last_cursor)
			VALUES (p_workspace_id, 0);
		INSERT INTO public.memberships (workspace_id, account_id, role)
			VALUES (p_workspace_id, creator, 'owner');
	END
	$$;
--> statement-breakpoint
-- A workspace that waits for its erase does not count as another workspace
-- of a member that leaves or is removed.
CREATE OR REPLACE FUNCTION public.notesapp_change_workspace_member(p_workspace uuid, p_member uuid, p_role text, p_leave boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  caller uuid := public.notesapp_current_account();
  caller_role text;
  target_role text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  caller_role := public.notesapp_member_role(p_workspace);
  IF p_leave IS NULL OR caller_role IS NULL OR (p_leave AND (caller <> p_member OR p_role IS NOT NULL))
    OR (NOT p_leave AND (caller_role NOT IN ('owner', 'admin') OR (p_role IS NULL AND caller = p_member))) THEN
    RETURN 'forbidden';
  END IF;
  PERFORM public.notesapp_require_writable(p_workspace);
  PERFORM public.notesapp_lock_account(p_member);
  SELECT m.role::text INTO target_role FROM public.memberships m
    WHERE m.workspace_id = p_workspace AND m.account_id = p_member;
  IF target_role IS NULL THEN RETURN 'not_found'; END IF;
  IF target_role = 'owner' THEN RETURN 'forbidden'; END IF;
  IF p_role IS NOT NULL THEN
    IF NOT public.notesapp_workspace_live_collaboration(p_workspace) THEN RETURN 'forbidden'; END IF;
    IF p_role NOT IN ('admin', 'editor', 'viewer') THEN RETURN 'forbidden'; END IF;
    IF target_role <> p_role THEN
      UPDATE public.memberships SET role = p_role::public.membership_role
        WHERE workspace_id = p_workspace AND account_id = p_member;
      PERFORM public.notesapp_membership_changed(p_workspace, p_member, false);
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
      WHERE m.account_id = p_member AND m.workspace_id <> p_workspace AND w.deleting_at IS NULL) THEN
      IF p_leave THEN RETURN 'last_workspace'; END IF;
      PERFORM public.notesapp_new_personal_workspace(p_member, gen_random_uuid(), 'Personal');
    END IF;
    DELETE FROM public.memberships WHERE workspace_id = p_workspace AND account_id = p_member;
    PERFORM public.notesapp_membership_changed(p_workspace, p_member, true);
  END IF;
  RETURN 'ok';
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_transfer_stranded_members(p_workspace uuid, p_owner uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  member_id uuid;
BEGIN
  -- The queue tells each member that its access ended, and the erase removes
  -- the tasks and memberships later.
  FOR member_id IN SELECT account_id FROM public.memberships
    WHERE workspace_id = p_workspace AND account_id <> p_owner LOOP
    IF NOT EXISTS (SELECT 1 FROM public.memberships m JOIN public.workspaces w ON w.id = m.workspace_id
        WHERE m.account_id = member_id AND m.workspace_id <> p_workspace AND w.deleting_at IS NULL) THEN
      PERFORM public.notesapp_new_personal_workspace(member_id, gen_random_uuid(), 'Personal');
    END IF;
  END LOOP;
  PERFORM pg_notify('notesapp_sync', 'a:' || p_owner::text);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_begin_dispatch(token uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE item public.tasks%ROWTYPE; delivery public.notification_deliveries%ROWTYPE;
  schedule public.reminder_schedule%ROWTYPE; channel public.notification_channels%ROWTYPE;
  pref public.account_preferences%ROWTYPE; badge integer; local_today date;
BEGIN
  SELECT t.* INTO item FROM public.notification_deliveries d
    JOIN public.reminder_schedule s ON (s.workspace_id,s.id)=(d.workspace_id,d.schedule_id)
    JOIN public.tasks t ON (t.workspace_id,t.id)=(s.workspace_id,s.task_id)
    WHERE d.claim_token=token FOR SHARE OF t;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT c.* INTO channel FROM public.notification_deliveries d
    JOIN public.notification_channels c ON (c.account_id,c.id)=(d.recipient_id,d.channel_id)
    WHERE d.claim_token=token FOR SHARE OF c;
  SELECT d.* INTO delivery FROM public.notification_deliveries d
    WHERE d.claim_token=token AND d.state='claimed' AND d.claim_expiry>clock_timestamp() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO schedule FROM public.reminder_schedule s WHERE s.workspace_id=delivery.workspace_id AND s.id=delivery.schedule_id;
  SELECT * INTO pref FROM public.account_preferences p WHERE p.account_id=delivery.recipient_id FOR SHARE SKIP LOCKED;
  IF delivery.provider_accepted_at IS NOT NULL AND delivery.received_at IS NOT NULL THEN
    UPDATE public.notification_deliveries SET state='accepted',claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF item.state <> 'open' OR item.trashed_at IS NOT NULL OR item.assignee_id IS DISTINCT FROM delivery.recipient_id
    OR item.occurrence_id IS DISTINCT FROM schedule.occurrence_id OR schedule.generation <> delivery.generation
    OR schedule.state <> 'planned' OR schedule.recipient_id <> delivery.recipient_id
    OR channel.enabled IS DISTINCT FROM true
    OR channel.revision IS DISTINCT FROM delivery.channel_revision
    OR (channel.kind <> 'webpush' AND
      (SELECT (a.plan_limits ->> 'externalReminders')::boolean FROM public.accounts a
        WHERE a.id = delivery.recipient_id) IS FALSE)
    OR NOT EXISTS (SELECT FROM public.memberships m WHERE m.workspace_id=item.workspace_id AND m.account_id=delivery.recipient_id)
    OR EXISTS (SELECT FROM public.workspaces w WHERE w.id=item.workspace_id AND w.deleting_at IS NOT NULL)
  THEN
    UPDATE public.notification_deliveries
    SET state=CASE WHEN provider_accepted_at IS NULL THEN 'cancelled' ELSE 'accepted' END,
      outcome_reason='invalidated',finished_at=coalesce(finished_at,clock_timestamp()),
      claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.instant < clock_timestamp()-interval '12 hours' THEN
    UPDATE public.notification_deliveries
      SET state=CASE WHEN provider_accepted_at IS NULL THEN 'dead_letter' ELSE 'accepted' END,
        outcome_reason='missed_window',finished_at=coalesce(finished_at,clock_timestamp()),
        claim_token=NULL,claim_expiry=NULL,receipt_retry_at=NULL
      WHERE claim_token=token;
    RETURN NULL;
  END IF;
  IF schedule.preference_version IS DISTINCT FROM pref.task_preference_version THEN
    UPDATE public.notification_deliveries
    SET state=CASE WHEN provider_accepted_at IS NULL THEN 'retry' ELSE 'accepted' END,
      outcome_reason='preferences_pending',next_attempt=now()+interval '30 seconds',
      receipt_retry_at=CASE WHEN provider_accepted_at IS NOT NULL THEN now()+interval '30 seconds' END,
      claim_token=NULL,claim_expiry=NULL
    WHERE claim_token=token;
    RETURN NULL;
  END IF;
  local_today := (now() AT TIME ZONE pref.time_zone)::date;
  SELECT count(*) INTO badge FROM public.tasks t
    JOIN public.memberships m ON (m.workspace_id,m.account_id)=(t.workspace_id,t.assignee_id)
    JOIN public.workspaces w ON w.id=t.workspace_id AND w.deleting_at IS NULL
    WHERE t.assignee_id=delivery.recipient_id AND t.state='open' AND t.trashed_at IS NULL AND t.due_date<=local_today;
  IF delivery.provider_accepted_at IS NULL THEN
    UPDATE public.notification_deliveries SET state='dispatching',attempt=attempt+1,
      claim_expiry=clock_timestamp()+interval '60 seconds',outcome_reason=NULL,
      receipt_id=CASE WHEN channel.kind='webpush' THEN coalesce(receipt_id,gen_random_uuid()) END
    WHERE claim_token=token;
  END IF;
  RETURN jsonb_build_object('kind',channel.kind,'publicConfig',channel.public_config,'sealedConfig',channel.sealed_config,
    'message',jsonb_build_object('title',CASE WHEN channel.show_task_name THEN item.title ELSE 'Reminder' END,
      'body',public.notesapp_deadline_label(item.due_date,item.due_time,pref.time_zone,schedule.instant),
      'url','/w/' || item.workspace_id || '/tasks/' ||
        CASE WHEN item.due_date IS NULL THEN 'inbox' WHEN item.due_date<=local_today THEN 'today' ELSE 'upcoming' END || '/' || item.id,
      'timestamp',floor(extract(epoch from schedule.instant)*1000)::bigint,'tag',
      CASE WHEN channel.kind='webpush' AND NOT delivery.legacy_web_push_tag THEN
        left(translate(encode(sha256(convert_to(delivery.schedule_id::text || '_' ||
          delivery.generation::text || '_' || delivery.channel_id::text,'UTF8')),'base64'),'+/','-_'),32)
      ELSE item.id::text || ':' || item.occurrence_id::text END,
      'priority',item.priority,'badge',badge));
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_queue_removed_account_archive_deletes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
BEGIN
  FOR intake IN
    SELECT d.workspace_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      JOIN public.workspaces w ON w.id = d.workspace_id AND w.deleting_at IS NULL
      WHERE d.account_id = NEW.id AND d.action = 'session'
    UNION ALL
    SELECT u.workspace_id, 'staging/imports/' || NEW.id || '/' || u.workspace_id || '/' || u.import_id || '.zip',
      u.session_id, u.generation
      FROM public.archive_import_uploads u
      JOIN public.workspaces w ON w.id = u.workspace_id AND w.deleting_at IS NULL
      WHERE u.account_id = NEW.id AND NOT u.closed
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(
      intake.workspace_id, NEW.id, intake.object_key, intake.session_id, intake.generation);
  END LOOP;
  RETURN NEW;
END
$$;
--> statement-breakpoint
-- The next workspace to erase, and the size and age of the queue, for the
-- erase job and its age signal. A workspace whose rows are gone stays in the
-- queue until its stored objects are deleted too.
CREATE FUNCTION public.notesapp_workspace_erasure_queue()
RETURNS TABLE (next_workspace_id uuid, queued integer, oldest_requested_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  DELETE FROM public.workspace_erasures e
    WHERE e.rows_erased_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.attachment_reclaim_queue q WHERE q.workspace_id = e.workspace_id)
      AND NOT EXISTS (SELECT 1 FROM public.archive_import_deletes d WHERE d.workspace_id = e.workspace_id)
      AND NOT EXISTS (SELECT 1 FROM public.archive_multipart_scans s WHERE s.scope = e.workspace_id::text)
      AND NOT EXISTS (SELECT 1 FROM public.archive_multipart_retries r WHERE r.workspace_id = e.workspace_id);
  RETURN QUERY
    SELECT (SELECT e.workspace_id FROM public.workspace_erasures e
              WHERE e.rows_erased_at IS NULL
              ORDER BY e.last_failed_at NULLS FIRST, e.requested_at LIMIT 1),
           (SELECT count(*)::integer FROM public.workspace_erasures),
           (SELECT min(e.requested_at) FROM public.workspace_erasures e);
END $$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_note_workspace_erasure_failure(p_workspace_id uuid)
RETURNS integer LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE public.workspace_erasures
    SET attempts = attempts + 1, last_failed_at = clock_timestamp()
    WHERE workspace_id = p_workspace_id
    RETURNING attempts;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_end_workspace_access(uuid),
  public.notesapp_erase_workspace_step(uuid, integer),
  public.notesapp_queue_workspace_erasure(uuid),
  public.notesapp_stop_workspace_imports(uuid, integer),
  public.notesapp_erase_workspace_batch(uuid, integer),
  public.notesapp_workspace_erasure_queue(),
  public.notesapp_note_workspace_erasure_failure(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_erase_workspace_batch(uuid, integer),
  public.notesapp_workspace_erasure_queue(),
  public.notesapp_note_workspace_erasure_failure(uuid) TO notesapp_app;
--> statement-breakpoint
REVOKE ALL ON public.workspace_erasures FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 77; $$;
