CREATE OR REPLACE FUNCTION public.notesapp_keep_archive_intake(p_workspace uuid, p_account uuid, p_import uuid, p_observed_at timestamp with time zone, p_latest timestamp with time zone, p_write_roles text[])
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_keep_archive_intake(uuid, uuid, uuid, timestamp with time zone, timestamp with time zone, text[]) TO notesapp_app;
