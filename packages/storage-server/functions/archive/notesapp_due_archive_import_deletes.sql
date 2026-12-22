-- An archive job of a member does not hold the uploads of a workspace that waits for its erase.
CREATE OR REPLACE FUNCTION public.notesapp_due_archive_import_deletes(p_now timestamp with time zone)
 RETURNS TABLE(object_key text, action text, session_id text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT d.object_key, d.action, d.session_id
  FROM public.notesapp_due_archive_import_deletes(p_now, NULL::uuid, false) d
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_due_archive_import_deletes(timestamp with time zone) TO notesapp_app;
CREATE OR REPLACE FUNCTION public.notesapp_due_archive_import_deletes(p_now timestamp with time zone, p_workspace uuid, p_verify_activity boolean DEFAULT true)
 RETURNS TABLE(object_key text, action text, session_id text, retirement_observed_at timestamp with time zone, retirement_delete_started boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_due_archive_import_deletes(timestamp with time zone, uuid, boolean) TO notesapp_app;
