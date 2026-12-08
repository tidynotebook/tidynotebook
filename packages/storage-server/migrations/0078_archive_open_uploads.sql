-- The open-upload loop of notesapp_stop_workspace_imports reads the open
-- uploads of one workspace in this order. Without this index it reads every
-- closed upload of the workspace through the primary key. An operator can
-- build it CONCURRENTLY before the rollout with the same name and definition.
CREATE INDEX IF NOT EXISTS archive_import_uploads_workspace_open ON public.archive_import_uploads (workspace_id, account_id, import_id)
  WHERE NOT closed;
--> statement-breakpoint
-- IF NOT EXISTS keeps any index of this name, also one that a failed
-- concurrent build left invalid or one with another definition.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_index i
      WHERE i.indexrelid = 'public.archive_import_uploads_workspace_open'::regclass
        AND (NOT (i.indisvalid AND i.indisready)
          OR i.indisunique
          OR i.indrelid <> 'public.archive_import_uploads'::regclass
          OR (SELECT am.amname FROM pg_class c JOIN pg_am am ON am.oid = c.relam
              WHERE c.oid = i.indexrelid) <> 'btree'
          OR i.indnatts <> 3
          OR ARRAY[pg_get_indexdef(i.indexrelid, 1, true), pg_get_indexdef(i.indexrelid, 2, true),
              pg_get_indexdef(i.indexrelid, 3, true)] <> ARRAY['workspace_id', 'account_id', 'import_id']
          OR i.indoption::int2[] <> ARRAY[0, 0, 0]::int2[]
          OR coalesce(pg_get_expr(i.indpred, i.indrelid, true), '') NOT IN ('NOT closed', '(NOT closed)'))) THEN
    RAISE EXCEPTION 'notesapp: drop the index archive_import_uploads_workspace_open, which is invalid or has another definition, and build it again';
  END IF;
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 79; $$;
