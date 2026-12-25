CREATE INDEX "account_audit_events_deleted_workspace_idx" ON "account_audit_events" USING btree ("target_id") WHERE "account_audit_events"."action" = 'workspace.delete';--> statement-breakpoint
CREATE INDEX "account_events_workspace_idx" ON "account_events" USING btree ("workspace_id","member_account_id","cursor") WHERE "account_events"."workspace_id" is not null;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_create_workspace(p_workspace_id uuid, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
		-- The removal of the account can end while this call waits for the lock.
		IF EXISTS (SELECT 1 FROM public.accounts WHERE id = creator AND removed_at IS NOT NULL) THEN
			RAISE EXCEPTION 'notesapp: the account is removed'
				USING ERRCODE = 'NA004';
		END IF;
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
	$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_create_workspace(uuid, text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_create_workspace(uuid, text) TO notesapp_app;
--> statement-breakpoint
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
  IF public.notesapp_reserved_workspace_id(p_workspace_id) THEN RETURN 'taken'; END IF;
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
AS $function$ SELECT 100; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
