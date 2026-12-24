-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_notice_access(p_session_id text, p_account_id uuid)
 RETURNS uuid[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
		SELECT CASE WHEN public.notesapp_effective_standing(a) = 'locked' THEN '{}'::uuid[]
		ELSE coalesce(
			(SELECT array_agg(m.workspace_id ORDER BY m.workspace_id)
				FROM public.memberships m
				JOIN public.workspaces w ON w.id = m.workspace_id AND w.deleting_at IS NULL
				WHERE m.account_id = a.id),
			'{}'::uuid[]) END
		FROM public.accounts a
		WHERE a.id = p_account_id
			AND a.state = 'enabled'
			AND a.removed_at IS NULL
			AND EXISTS (
				SELECT 1 FROM public.auth_session s
				JOIN public.account_identities ai ON ai.auth_user_id = s.user_id
				WHERE s.id = p_session_id
					AND s.expires_at > now()
					AND ai.account_id = a.id)
	$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_notice_access(text, uuid) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_notice_access(text, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 90; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
