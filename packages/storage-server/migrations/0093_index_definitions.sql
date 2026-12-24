-- CREATE INDEX IF NOT EXISTS of 0076 and 0078 kept any relation that an
-- operator made with the name of one of these indexes. This compares each with
-- its full definition. It builds only an index that is not there, because
-- CREATE INDEX locks the table also when it finds the name.
DO $$
DECLARE
  definition text;
  index_name text;
BEGIN
  -- With this setting on, pg_get_indexdef quotes each name.
  PERFORM set_config('quote_all_identifiers', 'off', true);
  FOREACH definition IN ARRAY ARRAY[
    'CREATE INDEX files_head_revision_idx ON public.files USING btree (workspace_id, head_revision_id) WHERE (head_revision_id IS NOT NULL)',
    'CREATE INDEX tasks_assignee_idx ON public.tasks USING btree (workspace_id, assignee_id) WHERE (assignee_id IS NOT NULL)',
    'CREATE INDEX archive_import_uploads_workspace_open ON public.archive_import_uploads USING btree (workspace_id, account_id, import_id) WHERE (NOT closed)'
  ] LOOP
    index_name := split_part(definition, ' ', 3);
    IF to_regclass('public.' || index_name) IS NULL THEN
      EXECUTE definition;
    END IF;
    -- Storage parameters, such as a fill factor, are the choice of the operator.
    IF NOT EXISTS (SELECT 1 FROM pg_index i
        WHERE i.indexrelid = to_regclass('public.' || index_name)
          AND i.indisvalid AND i.indisready
          AND regexp_replace(pg_get_indexdef(i.indexrelid), ' WITH \([^)]*\)', '') = definition) THEN
      RAISE EXCEPTION 'notesapp: drop the relation %, which is invalid or has another definition, and build it again: %', index_name,
        replace(definition, 'CREATE INDEX', 'CREATE INDEX CONCURRENTLY');
    END IF;
  END LOOP;
END
$$;
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 94; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
