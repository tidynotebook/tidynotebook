-- A new row of the history or of a task names the account that writes it.
ALTER POLICY workspace_write ON public.changesets WITH CHECK (
  public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor')
  AND actor_account_id = public.notesapp_current_account()
);
--> statement-breakpoint
ALTER POLICY workspace_write ON public.revisions WITH CHECK (
  public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor')
  AND actor_account_id = public.notesapp_current_account()
);
--> statement-breakpoint
ALTER POLICY snapshots_member_policy ON public.snapshots WITH CHECK (
  public.notesapp_is_member(workspace_id)
  AND account_id = public.notesapp_current_account()
);
--> statement-breakpoint
ALTER POLICY task_insert ON public.tasks WITH CHECK (
  public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor')
  AND created_by = public.notesapp_current_account()
);
--> statement-breakpoint
ALTER POLICY task_insert ON public.task_completions WITH CHECK (
  public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor')
  AND completed_by = public.notesapp_current_account()
);
--> statement-breakpoint
ALTER POLICY task_insert ON public.task_events WITH CHECK (
  public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor')
  AND account_id = public.notesapp_current_account()
);
--> statement-breakpoint
-- The key of a task and the account and grant that made it do not change.
REVOKE UPDATE ON public.tasks FROM notesapp_app;
--> statement-breakpoint
GRANT UPDATE (
  title, description, due_date, due_time, priority, assignee_id, repeat,
  occurrence_id, position, source_url, source_key, source_client_id, state,
  trashed_at, trash_token, revision, field_revisions
) ON public.tasks TO notesapp_app;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 83; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_archive_multipart_sessions(p_key text)
 RETURNS TABLE(object_key text, session_id text, ready boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.object_key, r.session_id, r.not_before <= clock_timestamp()
  FROM public.archive_multipart_retries r
  WHERE r.object_key = p_key
  ORDER BY r.not_before LIMIT 32
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_archive_multipart_sessions(text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_archive_multipart_sessions(text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_due_archive_multiparts(p_workspace uuid)
 RETURNS TABLE(object_key text, session_id text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT r.object_key, r.session_id
  FROM public.archive_multipart_retries r
  WHERE r.not_before <= clock_timestamp()
    AND (p_workspace IS NULL OR r.workspace_id = p_workspace)
  ORDER BY r.last_attempt_at NULLS FIRST, r.not_before, r.object_key, r.session_id LIMIT 32
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_due_archive_multiparts(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_due_archive_multiparts(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_next_archive_multipart_scan(p_scope text)
 RETURNS TABLE(scope text, version bigint, key_marker text, upload_id_marker text, client_order boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT s.scope, s.version, s.key_marker, s.upload_id_marker, s.client_order
  FROM public.archive_multipart_scans s
  WHERE s.ready_at <= clock_timestamp() AND (p_scope IS NULL OR s.scope = p_scope)
  ORDER BY s.ready_at, s.scope LIMIT 1
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_next_archive_multipart_scan(text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_next_archive_multipart_scan(text) TO notesapp_app;
--> statement-breakpoint
DROP FUNCTION public.notesapp_discard_account(text);
