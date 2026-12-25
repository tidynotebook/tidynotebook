CREATE INDEX "account_audit_events_deleted_workspace_idx" ON "account_audit_events" USING btree ("target_id") WHERE "account_audit_events"."action" = 'workspace.delete';--> statement-breakpoint
CREATE INDEX "account_events_workspace_idx" ON "account_events" USING btree ("workspace_id","member_account_id","cursor") WHERE "account_events"."workspace_id" is not null;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_remake_workspace(p_workspace_id uuid, p_name text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'notesapp: the transaction has no account identity'
      USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_workspace_id::text)::bigint);
  IF public.notesapp_member_role(p_workspace_id) = 'owner' THEN
    RETURN 'yours';
  END IF;
  IF EXISTS (SELECT 1 FROM public.account_audit_events a
      WHERE a.target_id = p_workspace_id AND a.action = 'workspace.delete'
        AND a.account_id = caller) THEN
    RETURN 'deleted';
  END IF;
  IF EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.account_audit_events a
      WHERE a.target_id = p_workspace_id AND a.action = 'workspace.delete')
    OR EXISTS (SELECT 1 FROM public.account_events e WHERE e.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.workspace_erasures e WHERE e.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.attachment_reclaim_queue q WHERE q.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.archive_import_deletes d WHERE d.workspace_id = p_workspace_id)
    OR EXISTS (SELECT 1 FROM public.archive_multipart_scans s WHERE s.scope = p_workspace_id::text)
    OR EXISTS (SELECT 1 FROM public.archive_multipart_retries r WHERE r.workspace_id = p_workspace_id) THEN
    RETURN 'taken';
  END IF;
  PERFORM public.notesapp_create_workspace(p_workspace_id, p_name);
  RETURN 'made';
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_remake_workspace(uuid, text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_remake_workspace(uuid, text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_workspace_access(p_workspace_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  caller uuid := public.notesapp_current_account();
  last_event public.account_event_kind;
BEGIN
  IF caller IS NULL THEN
    RAISE EXCEPTION 'notesapp: the transaction has no account identity'
      USING ERRCODE = '42501';
  END IF;
  IF public.notesapp_is_member(p_workspace_id) THEN RETURN 'member'; END IF;
  -- The membership rows stay until the removal of the workspace ends.
  IF EXISTS (SELECT 1 FROM public.memberships m
      WHERE m.workspace_id = p_workspace_id AND m.account_id = caller)
    OR EXISTS (SELECT 1 FROM public.account_audit_events a
      WHERE a.target_id = p_workspace_id AND a.action = 'workspace.delete'
        AND a.account_id = caller) THEN
    RETURN 'deleted';
  END IF;
  SELECT e.kind INTO last_event FROM public.account_events e
    WHERE e.workspace_id = p_workspace_id AND e.member_account_id = caller
    ORDER BY e.cursor DESC LIMIT 1;
  RETURN CASE WHEN last_event = 'workspace_member_removed' THEN 'removed' ELSE 'unknown' END;
END
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_workspace_access(uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_workspace_access(uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 99; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
