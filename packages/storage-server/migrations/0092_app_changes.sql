CREATE TABLE "app_changes" (
	"workspace_id" uuid NOT NULL,
	"changeset_id" uuid NOT NULL,
	"source_id" uuid,
	"at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "app_changes_workspace_id_changeset_id_pk" PRIMARY KEY("workspace_id","changeset_id")
);
--> statement-breakpoint
CREATE TABLE "app_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grant_id" text NOT NULL,
	CONSTRAINT "app_sources_grant_id_unique" UNIQUE("grant_id")
);
--> statement-breakpoint
ALTER TABLE "app_changes" ADD CONSTRAINT "app_changes_changeset_fk" FOREIGN KEY ("workspace_id","changeset_id") REFERENCES "public"."changesets"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_sources" ADD CONSTRAINT "app_sources_grant_id_auth_oauth_consent_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."auth_oauth_consent"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_changes_source_idx" ON "app_changes" USING btree ("source_id","at","changeset_id");
--> statement-breakpoint
ALTER TABLE public.app_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.app_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.app_sources ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.app_sources FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format('CREATE POLICY app_changes_owner_policy ON public.app_changes FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
  EXECUTE format('CREATE POLICY app_sources_owner_policy ON public.app_sources FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
END $$;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_mark_app_change(p_workspace uuid, p_changeset uuid, p_grant text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE account uuid := public.notesapp_current_account(); source uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.changesets
    WHERE workspace_id = p_workspace AND id = p_changeset AND actor_account_id = account) THEN
    RAISE EXCEPTION 'The change belongs to another account' USING ERRCODE = '42501';
  END IF;
  SELECT s.id INTO source FROM public.app_sources s
    JOIN public.auth_oauth_consent c ON c.id = s.grant_id
    JOIN public.account_identities ai ON ai.auth_user_id = c.user_id
    WHERE s.grant_id = p_grant AND ai.account_id = account;
  -- A save waits for no other save and for no end of a grant. It has no source then.
  IF source IS NULL AND pg_try_advisory_xact_lock(hashtextextended('notesapp:app-source:' || p_grant, 0)) THEN
    PERFORM 1 FROM public.auth_oauth_consent c
      JOIN public.account_identities ai ON ai.auth_user_id = c.user_id
      WHERE c.id = p_grant AND ai.account_id = account
      FOR KEY SHARE OF c SKIP LOCKED;
    IF FOUND THEN
      INSERT INTO public.app_sources (grant_id) VALUES (p_grant) ON CONFLICT (grant_id) DO NOTHING;
      SELECT id INTO source FROM public.app_sources WHERE grant_id = p_grant;
    END IF;
  END IF;
  INSERT INTO public.app_changes (workspace_id, changeset_id, source_id) VALUES (p_workspace, p_changeset, source);
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_mark_app_change(uuid, uuid, text) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_mark_app_change(uuid, uuid, text) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_revision_apps(p_workspace uuid, p_revisions uuid[])
 RETURNS TABLE(revision_id uuid, app_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NOT public.notesapp_is_member(p_workspace) THEN
    RAISE EXCEPTION 'Workspace access is required' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT r.id, own.name
    FROM public.revisions r
    JOIN public.changesets ch ON ch.workspace_id = r.workspace_id AND ch.id = r.changeset_id
      AND ch.actor_account_id = public.notesapp_current_account()
    JOIN public.app_changes a ON a.workspace_id = ch.workspace_id AND a.changeset_id = ch.id
    LEFT JOIN LATERAL (
      SELECT nullif(left(btrim(cl.name), 256), '') AS name
      FROM public.app_sources s
      JOIN public.auth_oauth_consent c ON c.id = s.grant_id
      JOIN public.auth_oauth_client cl ON cl.client_id = c.client_id
      JOIN public.account_identities ai ON ai.auth_user_id = c.user_id
      WHERE s.id = a.source_id AND ai.account_id = ch.actor_account_id
    ) own ON true
    WHERE r.workspace_id = p_workspace AND r.id = ANY(p_revisions);
END $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_revision_apps(uuid, uuid[]) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_revision_apps(uuid, uuid[]) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 93; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
