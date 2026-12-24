CREATE TABLE "app_changes" (
	"workspace_id" uuid NOT NULL,
	"changeset_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"grant_id" text NOT NULL,
	"app_name" text,
	"at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	CONSTRAINT "app_changes_workspace_id_changeset_id_pk" PRIMARY KEY("workspace_id","changeset_id")
);
--> statement-breakpoint
ALTER TABLE "app_changes" ADD CONSTRAINT "app_changes_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app_changes" ADD CONSTRAINT "app_changes_changeset_fk" FOREIGN KEY ("workspace_id","changeset_id") REFERENCES "public"."changesets"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_changes_account_idx" ON "app_changes" USING btree ("account_id","at","changeset_id");
--> statement-breakpoint
ALTER TABLE public.app_changes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.app_changes FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
  EXECUTE format('CREATE POLICY app_changes_owner_policy ON public.app_changes FOR ALL TO %I USING (true) WITH CHECK (true)', current_user);
END $$;
--> statement-breakpoint
CREATE POLICY workspace_read ON public.app_changes FOR SELECT TO notesapp_app
  USING (public.notesapp_is_member(workspace_id));
--> statement-breakpoint
-- A new row names the account that writes it, for a changeset of that account.
CREATE POLICY workspace_write ON public.app_changes FOR INSERT TO notesapp_app
  WITH CHECK (
    public.notesapp_member_role(workspace_id) IN ('owner', 'admin', 'editor')
    AND account_id = public.notesapp_current_account()
    AND EXISTS (
      SELECT FROM public.changesets c
      WHERE c.workspace_id = app_changes.workspace_id
        AND c.id = app_changes.changeset_id
        AND c.actor_account_id = app_changes.account_id
    )
  );
--> statement-breakpoint
GRANT SELECT, INSERT ON public.app_changes TO notesapp_app;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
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
