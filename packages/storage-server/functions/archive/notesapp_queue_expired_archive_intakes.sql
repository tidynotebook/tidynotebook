CREATE OR REPLACE FUNCTION public.notesapp_queue_expired_archive_intakes(p_intakes jsonb, p_now timestamp with time zone, p_inactive_before timestamp with time zone, p_write_roles text[], p_allow_writable_expiry boolean)
 RETURNS SETOF text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_queue_expired_archive_intakes(jsonb, timestamp with time zone, timestamp with time zone, text[], boolean) TO notesapp_app;
