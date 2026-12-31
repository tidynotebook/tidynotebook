-- One statement holds the lock one time. The scan of the check reads a small table.
ALTER TABLE "workspaces" DROP CONSTRAINT "workspaces_icon_color_check",
  ADD CONSTRAINT "workspaces_icon_color_check" CHECK ("workspaces"."icon_color" IS NULL OR "workspaces"."icon_color" IN ('neutral', 'violet', 'blue', 'amber', 'rose', 'green', 'indigo') OR "workspaces"."icon_color" ~ '^#[0-9a-f]{6}$');
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 107; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
