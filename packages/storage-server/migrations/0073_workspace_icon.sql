ALTER TABLE public.workspaces ADD COLUMN icon_text text,
  ADD COLUMN icon_color text;
--> statement-breakpoint
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_icon_text_check
  CHECK (icon_text IS NULL OR char_length(icon_text) BETWEEN 1 AND 16);
--> statement-breakpoint
ALTER TABLE public.workspaces ADD CONSTRAINT workspaces_icon_color_check
  CHECK (icon_color IS NULL OR icon_color IN ('neutral', 'violet', 'blue', 'amber', 'rose', 'green', 'indigo'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 74; $$;
