-- The open-upload loop of notesapp_stop_workspace_imports reads the open
-- uploads of one workspace in this order. Without this index it reads every
-- closed upload of the workspace through the primary key. An operator can
-- build it CONCURRENTLY before the rollout with the same name and definition.
CREATE INDEX IF NOT EXISTS archive_import_uploads_workspace_open ON public.archive_import_uploads (workspace_id, account_id, import_id)
  WHERE NOT closed;
--> statement-breakpoint
-- IF NOT EXISTS keeps an index that a failed concurrent build left invalid.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_index i
      WHERE i.indexrelid = 'public.archive_import_uploads_workspace_open'::regclass
        AND NOT (i.indisvalid AND i.indisready)) THEN
    RAISE EXCEPTION 'notesapp: drop the invalid index archive_import_uploads_workspace_open and build it again';
  END IF;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 79; $$;
