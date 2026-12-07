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
-- The erase batches look up each removed revision here.
CREATE INDEX files_head_revision_idx ON public.files (workspace_id, head_revision_id)
  WHERE head_revision_id IS NOT NULL;
--> statement-breakpoint
CREATE INDEX workspace_erasures_requested ON public.workspace_erasures (requested_at);
--> statement-breakpoint
-- Removes all members of a workspace in one statement, so the membership
-- triggers see the owner in their transition table, and tells each member
-- that its access ended. The task, reminder and delivery rows of the members
-- go with the erase batches, not in the request.
CREATE FUNCTION public.notesapp_remove_workspace_members(p_workspace_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
-- The last owner goes too, which notesapp_keep_owner refuses outside a purge.
SET notesapp.purge = 'on' AS $$
DECLARE
  removed uuid[];
  member_id uuid;
  next_cursor bigint;
BEGIN
  WITH gone AS (
    DELETE FROM public.memberships WHERE workspace_id = p_workspace_id RETURNING account_id
  )
  SELECT coalesce(array_agg(account_id ORDER BY account_id), '{}') INTO removed FROM gone;
  FOREACH member_id IN ARRAY removed LOOP
    UPDATE public.workspace_cursors SET last_cursor = last_cursor + 1
      WHERE workspace_id = p_workspace_id RETURNING last_cursor INTO STRICT next_cursor;
    INSERT INTO public.sync_changes (workspace_id, cursor, entity_kind, entity_id, deleted)
      VALUES (p_workspace_id, next_cursor, 'membership', member_id, true);
    PERFORM pg_notify('notesapp_sync', 'a:' || member_id::text);
  END LOOP;
END $$;
--> statement-breakpoint
-- Every access path to a workspace goes through a membership, a publication
-- token, or an invitation token. All three end here, in the transaction of
-- the request, before any row of the workspace is erased.
CREATE FUNCTION public.notesapp_queue_workspace_erasure(p_workspace_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.workspaces SET deleting_at = coalesce(deleting_at, clock_timestamp())
    WHERE id = p_workspace_id;
  UPDATE public.publications SET revoked_at = now()
    WHERE workspace_id = p_workspace_id AND revoked_at IS NULL;
  DELETE FROM public.workspace_invitations WHERE workspace_id = p_workspace_id;
  PERFORM public.notesapp_remove_workspace_members(p_workspace_id);
  -- Open import uploads stop now, not when the erase removes the workspace row.
  INSERT INTO public.archive_multipart_scans (scope) VALUES (p_workspace_id::text)
    ON CONFLICT DO NOTHING;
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
  IF NOT EXISTS (SELECT 1 FROM public.memberships WHERE account_id = caller AND workspace_id <> p_workspace_id) THEN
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
		FOR held IN
			SELECT m.workspace_id, m.role FROM public.memberships m
			WHERE m.account_id = p_account_id ORDER BY m.workspace_id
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
-- One batch deletes at most p_limit rows of the first table that still holds
-- rows of the workspace, children before parents. Each call is its own short
-- transaction, so a failure or a stop between calls loses nothing: the next
-- call goes on. Once only the small rows of the workspace itself are left, the
-- batch removes them and answers true. The queue row stays until the object
-- cleanup of the workspace is done, so the age signal covers it too.
CREATE FUNCTION public.notesapp_erase_workspace_batch(p_workspace_id uuid, p_limit integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public
-- The history tables refuse a delete outside a purge.
SET notesapp.purge = 'on' AS $$
DECLARE
  step text;
  removed bigint;
  batch integer := greatest(1, least(p_limit, 10000));
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::text)::bigint);
  IF NOT EXISTS (SELECT 1 FROM public.workspace_erasures
      WHERE workspace_id = p_workspace_id AND rows_erased_at IS NULL) THEN
    RAISE EXCEPTION 'notesapp: the workspace is not queued for erasure' USING ERRCODE = '42501';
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
      step, step) USING p_workspace_id, batch;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed > 0 THEN RETURN false; END IF;
  END LOOP;
  UPDATE public.files SET head_revision_id = NULL
    WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.files
      WHERE workspace_id = p_workspace_id AND head_revision_id IS NOT NULL LIMIT batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed > 0 THEN RETURN false; END IF;
  UPDATE public.revisions SET restored_from = NULL
    WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.revisions
      WHERE workspace_id = p_workspace_id AND restored_from IS NOT NULL LIMIT batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed > 0 THEN RETURN false; END IF;
  FOREACH step IN ARRAY ARRAY[
    'revision_parents', 'revisions', 'mutation_receipts', 'changesets',
    'contents', 'note_documents', 'files'
  ] LOOP
    EXECUTE format(
      'DELETE FROM public.%I WHERE ctid = ANY (ARRAY(SELECT ctid FROM public.%I WHERE workspace_id = $1 LIMIT $2))',
      step, step) USING p_workspace_id, batch;
    GET DIAGNOSTICS removed = ROW_COUNT;
    IF removed > 0 THEN RETURN false; END IF;
  END LOOP;
  WITH doomed AS (
    SELECT ao.ctid AS row_id, ao.workspace_id, ao.id, ao.digest, ao.reclaimed_at
    FROM public.attachment_objects ao WHERE ao.workspace_id = p_workspace_id
    LIMIT batch FOR UPDATE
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
      WHERE workspace_id = p_workspace_id LIMIT batch));
  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed > 0 THEN RETURN false; END IF;
  -- Only one row of each table is left. The workspace row goes last, so its
  -- delete triggers queue the archive cleanup as before.
  DELETE FROM public.memberships WHERE workspace_id = p_workspace_id;
  DELETE FROM public.workspace_cursors WHERE workspace_id = p_workspace_id;
  DELETE FROM public.workspace_usage WHERE workspace_id = p_workspace_id;
  DELETE FROM public.workspaces WHERE id = p_workspace_id;
  UPDATE public.workspace_erasures SET rows_erased_at = clock_timestamp()
    WHERE workspace_id = p_workspace_id;
  RETURN true;
END $$;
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
      AND NOT EXISTS (SELECT 1 FROM public.archive_import_deletes d WHERE d.workspace_id = e.workspace_id);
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
REVOKE ALL ON FUNCTION public.notesapp_remove_workspace_members(uuid),
  public.notesapp_queue_workspace_erasure(uuid),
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
