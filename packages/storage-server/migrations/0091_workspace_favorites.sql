CREATE TABLE "workspace_favorites" (
	"workspace_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"items" jsonb NOT NULL,
	"batches" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_favorites_workspace_id_account_id_pk" PRIMARY KEY("workspace_id","account_id"),
	CONSTRAINT "workspace_favorites_items_check" CHECK (jsonb_typeof("workspace_favorites"."items") = 'array' and jsonb_array_length("workspace_favorites"."items") <= 200),
	CONSTRAINT "workspace_favorites_batches_check" CHECK (jsonb_typeof("workspace_favorites"."batches") = 'array' and jsonb_array_length("workspace_favorites"."batches") <= 50)
);
--> statement-breakpoint
ALTER TABLE "workspace_favorites" ADD CONSTRAINT "workspace_favorites_membership_fk" FOREIGN KEY ("workspace_id","account_id") REFERENCES "public"."memberships"("workspace_id","account_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- A row belongs to the account that wrote it. The policy binds each statement
-- of the runtime role to that account and to a workspace of that account. A
-- viewer has favourites too, because they change no note. The reference to the
-- membership removes the row when the member or the workspace goes.
ALTER TABLE public.workspace_favorites ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.workspace_favorites FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
DO $$
BEGIN
	EXECUTE format(
		'CREATE POLICY workspace_favorites_owner_policy ON public.workspace_favorites '
		'FOR ALL TO %I USING (true) WITH CHECK (true)', current_user
	);
END
$$;
--> statement-breakpoint
CREATE POLICY workspace_favorites_member_policy ON public.workspace_favorites
	FOR ALL TO notesapp_app
	USING (public.notesapp_is_member(workspace_id)
		AND account_id = public.notesapp_current_account())
	WITH CHECK (public.notesapp_is_member(workspace_id)
		AND account_id = public.notesapp_current_account());
--> statement-breakpoint
GRANT SELECT, INSERT ON public.workspace_favorites TO notesapp_app;
--> statement-breakpoint
GRANT UPDATE (items, batches, updated_at) ON public.workspace_favorites TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER workspace_favorites_locked_guard
	BEFORE INSERT OR UPDATE OR DELETE ON public.workspace_favorites
	FOR EACH ROW EXECUTE FUNCTION public.notesapp_guard_locked_write('workspace_id', 'workspace');
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 92; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
