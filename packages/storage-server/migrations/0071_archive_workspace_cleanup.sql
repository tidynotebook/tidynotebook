ALTER TABLE public.archive_import_deletes ADD COLUMN intake_confirmed boolean NOT NULL DEFAULT false,
  ADD COLUMN retirement_observed_at timestamptz,
  ADD COLUMN retirement_had_upload boolean NOT NULL DEFAULT false,
  ADD COLUMN retirement_delete_started boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_hold_task_archive_job(p_id uuid, p_account_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- A held cursor and its work can outlive the transaction and the client socket.
  IF NOT pg_try_advisory_lock_shared(hashtextextended('notesapp:task-archive:' || p_id::text, 0)) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.archive_jobs
             WHERE id = p_id AND account_id = p_account_id AND expires_at > clock_timestamp()) THEN
    RETURN true;
  END IF;
  PERFORM pg_advisory_unlock_shared(hashtextextended('notesapp:task-archive:' || p_id::text, 0));
  RETURN false;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_hold_task_archive_job(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_hold_task_archive_job(uuid, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_unlock_task_archive_job(p_id uuid)
RETURNS boolean LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
  SELECT pg_advisory_unlock_shared(hashtextextended('notesapp:task-archive:' || p_id::text, 0))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_unlock_task_archive_job(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_unlock_task_archive_job(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_expired_archive_readers()
RETURNS TABLE (id uuid, pid integer)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT j.id, l.pid FROM public.archive_jobs j
  JOIN pg_locks l ON l.locktype = 'advisory' AND l.mode = 'ShareLock' AND l.granted
    AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
    AND l.objsubid = 1
    AND (l.classid::bigint << 32 | l.objid::bigint) = hashtextextended('notesapp:task-archive:' || j.id::text, 0)
  WHERE j.expires_at <= clock_timestamp()
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_expired_archive_readers() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_expired_archive_readers() TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_prune_archive_jobs()
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
  DELETE FROM public.archive_jobs AS jobs USING (
    SELECT id FROM public.archive_jobs
      WHERE expires_at <= clock_timestamp() FOR UPDATE SKIP LOCKED
  ) AS expired
  WHERE jobs.id = expired.id
    AND pg_try_advisory_xact_lock(hashtextextended('notesapp:task-archive:' || expired.id::text, 0))
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_prune_archive_jobs() FROM PUBLIC;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_reserve_archive_job(
  p_id uuid, p_account_id uuid, p_ttl_ms integer, p_account_limit integer,
  p_installation_limit integer, p_disk_bytes bigint)
RETURNS TABLE (state text, other_disk_bytes bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  PERFORM public.notesapp_prune_archive_jobs();
  IF (SELECT count(*) FROM public.archive_jobs
      WHERE account_id = p_account_id) >= p_account_limit THEN
    RETURN QUERY SELECT 'account'::text, 0::bigint;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.archive_jobs) >= p_installation_limit THEN
    RETURN QUERY SELECT 'installation'::text, 0::bigint;
    RETURN;
  END IF;
  RETURN QUERY SELECT 'reserved'::text, coalesce(sum(jobs.disk_bytes), 0)::bigint
    FROM public.archive_jobs AS jobs;
  INSERT INTO public.archive_jobs (id, account_id, expires_at, disk_bytes)
    VALUES (p_id, p_account_id, clock_timestamp() + p_ttl_ms * interval '1 millisecond', p_disk_bytes);
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_release_archive_job(p_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  DELETE FROM public.archive_jobs WHERE id = p_id
    AND pg_try_advisory_xact_lock(hashtextextended('notesapp:task-archive:' || p_id::text, 0))
$$;
--> statement-breakpoint
CREATE INDEX archive_import_deletes_workspace_sessions ON public.archive_import_deletes (workspace_id)
  WHERE action = 'session';
--> statement-breakpoint
CREATE INDEX archive_import_deletes_account_sessions ON public.archive_import_deletes (account_id)
  WHERE action = 'session';
--> statement-breakpoint
CREATE INDEX archive_import_uploads_account_open ON public.archive_import_uploads (account_id)
  WHERE NOT closed;
--> statement-breakpoint
CREATE TABLE public.archive_delete_claims (
  object_key text PRIMARY KEY,
  owner uuid NOT NULL,
  expires_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX archive_delete_claims_expiry ON public.archive_delete_claims (expires_at);
--> statement-breakpoint
CREATE FUNCTION public.notesapp_acquire_archive_delete_claim(p_key text, p_owner uuid, p_ttl integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH claimed AS (
    INSERT INTO public.archive_delete_claims AS current_claim (object_key, owner, expires_at)
    VALUES (p_key, p_owner, clock_timestamp() + p_ttl * interval '1 millisecond')
    ON CONFLICT (object_key) DO UPDATE SET
      owner = excluded.owner, expires_at = clock_timestamp() + p_ttl * interval '1 millisecond'
    WHERE current_claim.expires_at <= clock_timestamp()
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM claimed)
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_renew_archive_delete_claim(p_key text, p_owner uuid, p_ttl integer)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH claimed AS (
    UPDATE public.archive_delete_claims SET expires_at = clock_timestamp() + p_ttl * interval '1 millisecond'
    WHERE object_key = p_key AND owner = p_owner AND expires_at > clock_timestamp()
    RETURNING 1
  ) SELECT EXISTS (SELECT 1 FROM claimed)
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_hold_archive_delete_claim(p_key text, p_owner uuid)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.archive_delete_claims
    WHERE object_key = p_key AND owner = p_owner AND expires_at > clock_timestamp() FOR SHARE)
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_release_archive_delete_claim(p_key text, p_owner uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  DELETE FROM public.archive_delete_claims WHERE object_key = p_key AND owner = p_owner
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_archive_delete_session(p_key text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT session_id FROM public.archive_import_deletes WHERE object_key = p_key AND action = 'session'
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_acquire_archive_delete_claim(text, uuid, integer),
  public.notesapp_renew_archive_delete_claim(text, uuid, integer),
  public.notesapp_hold_archive_delete_claim(text, uuid),
  public.notesapp_release_archive_delete_claim(text, uuid),
  public.notesapp_archive_delete_session(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_acquire_archive_delete_claim(text, uuid, integer),
  public.notesapp_renew_archive_delete_claim(text, uuid, integer),
  public.notesapp_hold_archive_delete_claim(text, uuid),
  public.notesapp_release_archive_delete_claim(text, uuid),
  public.notesapp_archive_delete_session(text) TO notesapp_app;
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY archive_import_upload_owner_read ON public.archive_import_uploads FOR SELECT TO %I USING (true)',
    current_user
  );
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_archive_intake_removal(
  p_workspace uuid, p_account uuid, p_key text, p_session text, p_generation uuid,
  p_observed_at timestamptz DEFAULT NULL, p_had_upload boolean DEFAULT false)
RETURNS void LANGUAGE sql SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.archive_import_deletes AS queued
    (workspace_id, account_id, object_key, action, session_id, generation, due_at,
     retirement_observed_at, retirement_had_upload)
  SELECT p_workspace, p_account, p_key, action,
    CASE WHEN action = 'session' THEN p_session END, p_generation, clock_timestamp(),
    p_observed_at, p_had_upload
    FROM unnest(ARRAY['session','object']) AS action
  ON CONFLICT (object_key, action) DO UPDATE SET
    session_id = coalesce(excluded.session_id, queued.session_id),
    generation = coalesce(excluded.generation, queued.generation),
    due_at = CASE WHEN queued.retirement_delete_started AND excluded.retirement_observed_at IS NOT NULL THEN queued.due_at
      ELSE least(excluded.due_at, queued.due_at) END,
    retirement_observed_at = excluded.retirement_observed_at,
    retirement_had_upload = excluded.retirement_had_upload
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_workspace_archive_deletes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
BEGIN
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
CREATE TRIGGER workspace_archive_deletes BEFORE DELETE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.notesapp_queue_workspace_archive_deletes();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_removed_member_archive_deletes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) THEN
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
CREATE TRIGGER removed_member_archive_deletes AFTER DELETE ON public.memberships
  FOR EACH ROW EXECUTE FUNCTION public.notesapp_queue_removed_member_archive_deletes();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_removed_account_archive_deletes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
BEGIN
  FOR intake IN
    SELECT d.workspace_id, d.object_key, d.session_id, d.generation
      FROM public.archive_import_deletes d
      JOIN public.workspaces w ON w.id = d.workspace_id
      WHERE d.account_id = NEW.id AND d.action = 'session'
    UNION ALL
    SELECT u.workspace_id, 'staging/imports/' || NEW.id || '/' || u.workspace_id || '/' || u.import_id || '.zip',
      u.session_id, u.generation
      FROM public.archive_import_uploads u WHERE u.account_id = NEW.id AND NOT u.closed
  LOOP
    PERFORM public.notesapp_queue_archive_intake_removal(
      intake.workspace_id, NEW.id, intake.object_key, intake.session_id, intake.generation);
  END LOOP;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER removed_account_archive_deletes AFTER UPDATE OF removed_at ON public.accounts
  FOR EACH ROW WHEN (OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL)
  EXECUTE FUNCTION public.notesapp_queue_removed_account_archive_deletes();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_erased_archive_marker()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- An unknown multipart session must be found from its marker before that marker is deleted.
  IF NOT EXISTS (SELECT 1 FROM public.workspaces WHERE id = OLD.workspace_id) OR
     NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = OLD.account_id AND removed_at IS NULL) THEN
    INSERT INTO public.archive_import_deletes (workspace_id, account_id, object_key, action, due_at)
      VALUES (OLD.workspace_id, OLD.account_id, OLD.object_key, 'marker', clock_timestamp())
      ON CONFLICT DO NOTHING;
  END IF;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER erased_archive_session_delete AFTER DELETE ON public.archive_import_deletes
  FOR EACH ROW WHEN (OLD.action = 'session') EXECUTE FUNCTION public.notesapp_queue_erased_archive_marker();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_accelerate_closed_archive_upload()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.closed THEN
    UPDATE public.archive_import_deletes SET retirement_observed_at = NULL, retirement_had_upload = false
      WHERE object_key = 'staging/imports/' || NEW.account_id || '/' || NEW.workspace_id || '/' || NEW.import_id || '.zip'
        AND retirement_observed_at IS NOT NULL;
  END IF;
  UPDATE public.archive_import_deletes
    SET due_at = least(due_at, clock_timestamp() + interval '1 hour'),
      session_id = coalesce(NEW.session_id, session_id)
    WHERE object_key = 'staging/imports/' || NEW.account_id || '/' || NEW.workspace_id || '/' || NEW.import_id || '.zip'
      AND action = 'session';
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER closed_archive_upload_delete
  AFTER INSERT OR UPDATE OF closed ON public.archive_import_uploads
  FOR EACH ROW WHEN (NEW.closed) EXECUTE FUNCTION public.notesapp_accelerate_closed_archive_upload();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_confirm_archive_upload(
  p_workspace uuid, p_import uuid, p_generation uuid, p_session text)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH confirmed AS (
    UPDATE public.archive_import_deletes d
      SET session_id = p_session, due_at = clock_timestamp() + interval '24 hours',
          intake_confirmed = true
      WHERE d.object_key = 'staging/imports/' || public.notesapp_current_account() || '/' || p_workspace || '/' || p_import || '.zip'
        AND d.action = 'session' AND d.generation = p_generation
        AND EXISTS (SELECT 1 FROM public.memberships m
                    WHERE m.workspace_id = p_workspace AND m.account_id = d.account_id)
      RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM confirmed)
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_orphaned_archive_intake(
  p_account uuid, p_workspace uuid, p_import uuid, p_generation uuid, p_session text, p_write_roles text[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT public.notesapp_hold_archive_job(p_generation, p_account) THEN
    RETURN false;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace::text)::bigint);
  IF EXISTS (SELECT 1 FROM public.workspaces WHERE id = p_workspace) THEN
    IF EXISTS (SELECT 1 FROM public.memberships m WHERE m.workspace_id = p_workspace AND m.account_id = p_account
               AND m.role::text = ANY (p_write_roles)) THEN
      RETURN false;
    END IF;
    INSERT INTO public.archive_import_uploads (workspace_id, account_id, import_id, closed)
      VALUES (p_workspace, p_account, p_import, true)
      ON CONFLICT (workspace_id, account_id, import_id) DO UPDATE
        SET closed = true, parts = NULL, previous_parts = '[]', generation = NULL;
  END IF;
  PERFORM public.notesapp_queue_archive_intake_removal(
    p_workspace, p_account, 'staging/imports/' || p_account || '/' || p_workspace || '/' || p_import || '.zip',
    p_session, NULL);
  RETURN true;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_archive_intake_removal(uuid, uuid, text, text, uuid, timestamptz, boolean),
  public.notesapp_queue_workspace_archive_deletes(), public.notesapp_queue_removed_account_archive_deletes(),
  public.notesapp_queue_removed_member_archive_deletes(),
  public.notesapp_queue_erased_archive_marker(),
  public.notesapp_accelerate_closed_archive_upload(),
  public.notesapp_confirm_archive_upload(uuid, uuid, uuid, text),
  public.notesapp_queue_orphaned_archive_intake(uuid, uuid, uuid, uuid, text, text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_confirm_archive_upload(uuid, uuid, uuid, text),
  public.notesapp_queue_orphaned_archive_intake(uuid, uuid, uuid, uuid, text, text[]) TO notesapp_app;
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format(
    'CREATE POLICY archive_import_upload_owner_insert ON public.archive_import_uploads FOR INSERT TO %I WITH CHECK (true)',
    current_user
  );
  EXECUTE format(
    'CREATE POLICY archive_import_upload_owner_update ON public.archive_import_uploads FOR UPDATE TO %I USING (true) WITH CHECK (true)',
    current_user
  );
  EXECUTE format(
    'CREATE POLICY archive_import_upload_owner_delete ON public.archive_import_uploads FOR DELETE TO %I USING (true)',
    current_user
  );
END
$$;
--> statement-breakpoint
CREATE TABLE public.archive_import_activity_retries (
  object_key text PRIMARY KEY,
  attempts smallint NOT NULL,
  attempted_at timestamptz NOT NULL,
  last_part_at timestamptz
);
--> statement-breakpoint
CREATE INDEX archive_import_activity_retries_age ON public.archive_import_activity_retries (attempted_at);
--> statement-breakpoint
CREATE FUNCTION public.notesapp_record_archive_part_activity(p_workspace uuid, p_import uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.archive_import_activity_retries AS activity (object_key, attempts, attempted_at, last_part_at)
    VALUES ('staging/imports/' || public.notesapp_current_account() || '/' || p_workspace || '/' || p_import || '.zip',
            0, clock_timestamp(), clock_timestamp())
    ON CONFLICT (object_key) DO UPDATE SET
      attempts = 0,
      attempted_at = greatest(activity.attempted_at, excluded.attempted_at),
      last_part_at = greatest(activity.last_part_at, excluded.last_part_at)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_record_archive_part_activity(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_record_archive_part_activity(uuid, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_expired_archive_intakes(
  p_intakes jsonb, p_now timestamptz, p_inactive_before timestamptz, p_write_roles text[], p_allow_writable_expiry boolean)
RETURNS SETOF text LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
  intake_key text;
  session_id text;
  scope_exists boolean;
  can_write boolean;
  failed_attempts smallint;
  observed_at timestamptz;
  had_upload boolean;
  was_closed boolean;
  activity public.archive_import_activity_retries%ROWTYPE;
BEGIN
  -- An intake cannot be retired between the reservation and the start of a job.
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  DELETE FROM public.archive_import_activity_retries WHERE attempted_at < p_now - interval '7 days';
  FOR intake IN
    SELECT * FROM jsonb_to_recordset(p_intakes) AS candidate(
      "accountId" uuid, "workspaceId" uuid, "importId" uuid, "observedAt" timestamptz,
      "activityReadFailed" boolean, "activityVerified" boolean
    ) LIMIT 100
  LOOP
    intake_key := 'staging/imports/' || intake."accountId" || '/' || intake."workspaceId" || '/' || intake."importId" || '.zip';
    observed_at := NULL;
    had_upload := false;
    IF EXISTS (SELECT 1 FROM public.archive_jobs j WHERE j.account_id = intake."accountId") OR
       EXISTS (SELECT 1 FROM public.archive_import_deletes d
               WHERE d.object_key = intake_key AND d.action = 'object') THEN
      CONTINUE;
    END IF;
    scope_exists := EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = intake."workspaceId")
      AND EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = intake."accountId" AND a.removed_at IS NULL);

    IF scope_exists THEN
      IF NOT pg_try_advisory_xact_lock(hashtext(intake."workspaceId"::text)::bigint) THEN
        CONTINUE;
      END IF;
      can_write := EXISTS (SELECT 1 FROM public.memberships m
                           WHERE m.workspace_id = intake."workspaceId" AND m.account_id = intake."accountId"
                             AND m.role::text = ANY (p_write_roles));
      IF can_write THEN
        IF NOT p_allow_writable_expiry THEN CONTINUE; END IF;
        SELECT * INTO activity FROM public.archive_import_activity_retries WHERE object_key = intake_key;
        IF activity.attempted_at > p_now THEN CONTINUE; END IF;
        IF intake."activityReadFailed" IS TRUE THEN
          INSERT INTO public.archive_import_activity_retries AS retry (object_key, attempts, attempted_at)
            VALUES (intake_key, 1, p_now)
            ON CONFLICT (object_key) DO UPDATE SET
              attempts = least(3, retry.attempts + 1), attempted_at = excluded.attempted_at
              WHERE excluded.attempted_at > retry.attempted_at
            RETURNING attempts INTO failed_attempts;
          IF failed_attempts >= 3 THEN RETURN NEXT intake_key; END IF;
          CONTINUE;
        END IF;
        IF intake."observedAt" > p_inactive_before OR activity.last_part_at > p_inactive_before OR
           EXISTS (SELECT 1 FROM public.archive_import_deletes d
                   WHERE d.object_key = intake_key AND d.action = 'session' AND d.due_at > p_now) THEN
          INSERT INTO public.archive_import_activity_retries (object_key, attempts, attempted_at, last_part_at)
            VALUES (intake_key, 0, p_now, intake."observedAt")
            ON CONFLICT (object_key) DO UPDATE SET
              attempts = 0, attempted_at = excluded.attempted_at,
              last_part_at = greatest(archive_import_activity_retries.last_part_at, excluded.last_part_at);
          CONTINUE;
        END IF;
        -- Older replicas can publish a part without updating the database activity row.
        IF intake."activityVerified" IS DISTINCT FROM true THEN
          RETURN NEXT intake_key;
          CONTINUE;
        END IF;
        SELECT u.closed INTO was_closed FROM public.archive_import_uploads u
          WHERE u.workspace_id = intake."workspaceId" AND u.account_id = intake."accountId" AND u.import_id = intake."importId";
        had_upload := FOUND;
        IF NOT coalesce(was_closed, false) THEN observed_at := intake."observedAt"; END IF;
      END IF;
      INSERT INTO public.archive_import_uploads AS upload (workspace_id, account_id, import_id, closed)
        VALUES (intake."workspaceId", intake."accountId", intake."importId", true)
        ON CONFLICT (workspace_id, account_id, import_id) DO UPDATE
          SET closed = true,
              parts = CASE WHEN observed_at IS NOT NULL THEN upload.parts END,
              previous_parts = CASE WHEN observed_at IS NOT NULL THEN upload.previous_parts ELSE '[]' END,
              generation = CASE WHEN observed_at IS NOT NULL THEN upload.generation END
        RETURNING upload.session_id INTO session_id;
    ELSE
      SELECT u.session_id INTO session_id FROM public.archive_import_uploads u
        WHERE u.workspace_id = intake."workspaceId" AND u.account_id = intake."accountId"
          AND u.import_id = intake."importId";
    END IF;
    PERFORM public.notesapp_queue_archive_intake_removal(
      intake."workspaceId", intake."accountId", intake_key, session_id, NULL, observed_at, had_upload AND observed_at IS NOT NULL);
    DELETE FROM public.archive_import_activity_retries WHERE object_key = intake_key;
    UPDATE public.archive_import_deletes d SET due_at = least(d.due_at, p_now)
      WHERE d.object_key = intake_key AND d.action IN ('session', 'object');
  END LOOP;
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_keep_archive_intake(
  p_workspace uuid, p_account uuid, p_import uuid, p_observed_at timestamptz, p_latest timestamptz, p_write_roles text[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake_key text := 'staging/imports/' || p_account || '/' || p_workspace || '/' || p_import || '.zip';
  queued_session public.archive_import_deletes%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  IF NOT pg_try_advisory_xact_lock(hashtext(p_workspace::text)::bigint) THEN RETURN false; END IF;
  SELECT * INTO queued_session FROM public.archive_import_deletes d
    WHERE d.object_key = intake_key AND d.action = 'session' AND d.retirement_observed_at = p_observed_at
      AND NOT d.retirement_delete_started
    FOR UPDATE;
  IF NOT FOUND OR p_latest <= p_observed_at OR NOT EXISTS (
    SELECT 1 FROM public.memberships m JOIN public.accounts a ON a.id = m.account_id
    WHERE m.workspace_id = p_workspace AND m.account_id = p_account AND a.removed_at IS NULL
      AND m.role::text = ANY (p_write_roles)
  ) THEN RETURN false; END IF;
  IF queued_session.retirement_had_upload THEN
    UPDATE public.archive_import_uploads SET closed = false
      WHERE workspace_id = p_workspace AND account_id = p_account AND import_id = p_import;
  ELSE
    DELETE FROM public.archive_import_uploads
      WHERE workspace_id = p_workspace AND account_id = p_account AND import_id = p_import;
  END IF;
  DELETE FROM public.archive_import_deletes d WHERE d.object_key = intake_key
    AND d.action <> 'session' AND d.retirement_observed_at = p_observed_at;
  UPDATE public.archive_import_deletes d SET retirement_observed_at = NULL, retirement_had_upload = false,
    intake_confirmed = true, due_at = p_latest + interval '24 hours'
    WHERE d.object_key = intake_key AND d.action = 'session';
  INSERT INTO public.archive_import_activity_retries AS activity (object_key, attempts, attempted_at, last_part_at)
    VALUES (intake_key, 0, clock_timestamp(), p_latest)
    ON CONFLICT (object_key) DO UPDATE SET attempts = 0, attempted_at = excluded.attempted_at,
      last_part_at = greatest(activity.last_part_at, excluded.last_part_at);
  RETURN true;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_keep_archive_intake(uuid, uuid, uuid, timestamptz, timestamptz, text[]) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_keep_archive_intake(uuid, uuid, uuid, timestamptz, timestamptz, text[]) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_claim_archive_retirement_delete(p_key text, p_observed_at timestamptz, p_now timestamptz)
RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  -- A claimed retirement cannot be reopened, even if the process loses the delete result.
  WITH claimed AS (
    UPDATE public.archive_import_deletes d
      SET retirement_delete_started = true, due_at = greatest(p_now, clock_timestamp()) + interval '1 hour'
      WHERE d.object_key = p_key AND d.action = 'session' AND d.retirement_observed_at = p_observed_at
        AND d.due_at <= p_now
      RETURNING d.object_key
  ), sealed AS (
    UPDATE public.archive_import_deletes d SET retirement_delete_started = true
      FROM claimed c WHERE d.object_key = c.object_key AND d.action <> 'session'
        AND d.retirement_observed_at = p_observed_at
  )
  SELECT EXISTS (SELECT 1 FROM claimed)
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_claim_archive_retirement_delete(text, timestamptz, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_claim_archive_retirement_delete(text, timestamptz, timestamptz) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_archive_marker_after_session()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.archive_import_deletes AS queued
    (workspace_id, account_id, object_key, action, due_at)
  SELECT OLD.workspace_id, OLD.account_id, OLD.object_key, 'marker', least(OLD.due_at, d.due_at)
    FROM public.archive_import_deletes d
    WHERE d.object_key = OLD.object_key AND d.action = 'object' AND d.due_at <= clock_timestamp()
  ON CONFLICT (object_key, action) DO UPDATE SET due_at = least(excluded.due_at, queued.due_at);
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER archive_marker_after_session_delete AFTER DELETE ON public.archive_import_deletes
  FOR EACH ROW WHEN (OLD.action = 'session') EXECUTE FUNCTION public.notesapp_queue_archive_marker_after_session();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_archive_marker_after_session() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_expired_archive_intakes(jsonb, timestamptz, timestamptz, text[], boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_queue_expired_archive_intakes(jsonb, timestamptz, timestamptz, text[], boolean) TO notesapp_app;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_due_archive_import_deletes(p_now timestamptz, p_workspace uuid, p_verify_activity boolean DEFAULT true)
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
      LEFT JOIN public.workspaces w ON w.id = d.workspace_id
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
REVOKE ALL ON FUNCTION public.notesapp_due_archive_import_deletes(timestamptz, uuid, boolean) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_due_archive_import_deletes(timestamptz, uuid, boolean) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_due_archive_import_deletes(p_now timestamptz)
RETURNS TABLE (object_key text, action text, session_id text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT d.object_key, d.action, d.session_id
  FROM public.notesapp_due_archive_import_deletes(p_now, NULL::uuid, false) d
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 72; $$;
