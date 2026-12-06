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
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_expired_archive_intakes(p_intakes jsonb, p_now timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  intake record;
  intake_key text;
  session_id text;
  scope_exists boolean;
BEGIN
  -- An intake cannot be retired between the reservation and the start of a job.
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  FOR intake IN
    SELECT * FROM jsonb_to_recordset(p_intakes) AS candidate(
      "accountId" uuid, "workspaceId" uuid, "importId" uuid, "observedAt" timestamptz
    ) LIMIT 100
  LOOP
    intake_key := 'staging/imports/' || intake."accountId" || '/' || intake."workspaceId" || '/' || intake."importId" || '.zip';
    IF EXISTS (SELECT 1 FROM public.archive_jobs j WHERE j.account_id = intake."accountId") OR
       EXISTS (SELECT 1 FROM public.archive_import_deletes d
               WHERE d.object_key = intake_key AND d.action = 'object') THEN
      CONTINUE;
    END IF;
    scope_exists := EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = intake."workspaceId")
      AND EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = intake."accountId" AND a.removed_at IS NULL);

    IF scope_exists THEN
      -- Old metadata alone cannot extend the storage lifetime of an upload.
      IF intake."observedAt" > p_now - interval '24 hours' OR
         EXISTS (SELECT 1 FROM public.archive_import_deletes d
                 WHERE d.object_key = intake_key AND d.action = 'session' AND d.due_at > p_now) THEN
        CONTINUE;
      END IF;
      INSERT INTO public.archive_import_uploads AS upload (workspace_id, account_id, import_id, closed)
        VALUES (intake."workspaceId", intake."accountId", intake."importId", true)
        ON CONFLICT (workspace_id, account_id, import_id) DO UPDATE
          SET closed = true, parts = NULL, previous_parts = '[]', generation = NULL
        RETURNING upload.session_id INTO session_id;
    ELSE
      SELECT u.session_id INTO session_id FROM public.archive_import_uploads u
        WHERE u.workspace_id = intake."workspaceId" AND u.account_id = intake."accountId"
          AND u.import_id = intake."importId";
    END IF;
    PERFORM public.notesapp_queue_archive_intake_removal(
      intake."workspaceId", intake."accountId", intake_key, session_id, NULL);
    UPDATE public.archive_import_deletes d SET due_at = least(d.due_at, p_now)
      WHERE d.object_key = intake_key AND d.action IN ('session', 'object');
  END LOOP;
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_archive_marker_after_session()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.archive_import_deletes d
             WHERE d.object_key = OLD.object_key AND d.action = 'object'
               AND d.due_at <= clock_timestamp()) THEN
    INSERT INTO public.archive_import_deletes AS queued
      (workspace_id, account_id, object_key, action, due_at)
      VALUES (OLD.workspace_id, OLD.account_id, OLD.object_key, 'marker', OLD.due_at)
      ON CONFLICT (object_key, action) DO UPDATE SET due_at = least(excluded.due_at, queued.due_at);
  END IF;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER archive_marker_after_session_delete AFTER DELETE ON public.archive_import_deletes
  FOR EACH ROW WHEN (OLD.action = 'session') EXECUTE FUNCTION public.notesapp_queue_archive_marker_after_session();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_archive_marker_after_session() FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_expired_archive_intakes(jsonb, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_queue_expired_archive_intakes(jsonb, timestamptz) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 73; $$;
