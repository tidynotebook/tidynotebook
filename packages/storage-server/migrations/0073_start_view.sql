ALTER TABLE "account_preferences" ADD COLUMN "start_view" text;--> statement-breakpoint
ALTER TABLE "account_preferences" ADD CONSTRAINT "account_preferences_start_view_check" CHECK ("account_preferences"."start_view" IN ('tasks', 'daily-note', 'notes'));--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 74; $$;
