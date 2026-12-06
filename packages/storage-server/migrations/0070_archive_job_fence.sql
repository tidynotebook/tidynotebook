CREATE FUNCTION public.notesapp_hold_archive_job(p_id uuid, p_account_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.archive_jobs
    WHERE id = p_id AND account_id = p_account_id FOR SHARE;
  RETURN FOUND;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_hold_archive_job(uuid, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_hold_archive_job(uuid, uuid) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_reserve_archive_job(
  p_id uuid,
  p_account_id uuid,
  p_ttl_ms integer,
  p_account_limit integer,
  p_installation_limit integer,
  p_disk_bytes bigint)
RETURNS TABLE (state text, other_disk_bytes bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  DELETE FROM public.archive_jobs AS jobs USING (
    SELECT id FROM public.archive_jobs
      WHERE expires_at <= clock_timestamp() FOR UPDATE SKIP LOCKED
  ) AS expired WHERE jobs.id = expired.id;
  IF (SELECT count(*) FROM public.archive_jobs
      WHERE account_id = p_account_id) >= p_account_limit THEN
    RETURN QUERY SELECT 'account'::text, 0::bigint;
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.archive_jobs) >= p_installation_limit THEN
    RETURN QUERY SELECT 'installation'::text, 0::bigint;
    RETURN;
  END IF;
  RETURN QUERY SELECT 'reserved'::text, coalesce(sum(jobs.disk_bytes), 0)::bigint
    FROM public.archive_jobs AS jobs;
  INSERT INTO public.archive_jobs (id, account_id, expires_at, disk_bytes)
    VALUES (p_id, p_account_id, clock_timestamp() + p_ttl_ms * interval '1 millisecond', p_disk_bytes);
END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_renew_archive_job(p_id uuid, p_ttl_ms integer)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  WITH renewed AS (
    UPDATE public.archive_jobs SET expires_at = clock_timestamp() + p_ttl_ms * interval '1 millisecond'
      WHERE id = p_id RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM renewed)
$$;
--> statement-breakpoint
CREATE TABLE public.archive_import_results (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  import_id uuid NOT NULL,
  notes integer NOT NULL CHECK (notes >= 0),
  attachments integer NOT NULL CHECK (attachments >= 0),
  skipped_files integer NOT NULL CHECK (skipped_files >= 0),
  skipped_kinds text[] NOT NULL,
  PRIMARY KEY (workspace_id, account_id, import_id)
);
--> statement-breakpoint
ALTER TABLE public.archive_import_results ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.archive_import_results FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY archive_import_actor ON public.archive_import_results TO notesapp_app
  USING (account_id::text = current_setting('notesapp.account_id', true)
    AND EXISTS (SELECT 1 FROM public.workspaces WHERE id = archive_import_results.workspace_id));
--> statement-breakpoint
GRANT SELECT, INSERT ON public.archive_import_results TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER archive_import_results_locked_guard
  BEFORE INSERT ON public.archive_import_results FOR EACH ROW
  EXECUTE FUNCTION public.notesapp_guard_locked_write('workspace_id', 'workspace');
--> statement-breakpoint
CREATE TABLE public.archive_import_uploads (
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  import_id uuid NOT NULL,
  parts jsonb,
  previous_parts jsonb NOT NULL DEFAULT '[]',
  session_id text,
  generation uuid,
  closed boolean NOT NULL DEFAULT false,
  committed_files integer NOT NULL DEFAULT 0,
  total_files integer,
  archive_digest text CHECK (archive_digest ~ '^[0-9a-f]{64}$'),
  note_ids jsonb NOT NULL DEFAULT '{}',
  CHECK ((total_files IS NULL AND archive_digest IS NULL AND committed_files = 0) OR
    (total_files IS NOT NULL AND archive_digest IS NOT NULL AND committed_files > 0 AND committed_files < total_files)),
  PRIMARY KEY (workspace_id, account_id, import_id)
);
--> statement-breakpoint
ALTER TABLE public.archive_import_uploads ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.archive_import_uploads FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY archive_import_upload_actor ON public.archive_import_uploads TO notesapp_app
  USING (account_id::text = current_setting('notesapp.account_id', true)
    AND EXISTS (SELECT 1 FROM public.workspaces WHERE id = archive_import_uploads.workspace_id));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.archive_import_uploads TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER archive_import_uploads_locked_guard
  BEFORE INSERT OR UPDATE ON public.archive_import_uploads FOR EACH ROW
  EXECUTE FUNCTION public.notesapp_guard_locked_write('workspace_id', 'workspace');
--> statement-breakpoint
CREATE TABLE public.archive_import_deletes (
  workspace_id uuid NOT NULL,
  account_id uuid NOT NULL,
  object_key text NOT NULL,
  action text NOT NULL CHECK (action IN ('session', 'marker', 'object')),
  session_id text,
  generation uuid,
  due_at timestamptz NOT NULL,
  PRIMARY KEY (object_key, action),
  CHECK (object_key LIKE 'staging/imports/' || account_id || '/' || workspace_id || '/%')
);
--> statement-breakpoint
CREATE INDEX archive_import_deletes_due ON public.archive_import_deletes(due_at);
--> statement-breakpoint
ALTER TABLE public.archive_import_deletes ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY archive_import_delete_actor ON public.archive_import_deletes TO notesapp_app
  WITH CHECK (account_id::text = current_setting('notesapp.account_id', true)
    AND EXISTS (SELECT 1 FROM public.workspaces WHERE id = archive_import_deletes.workspace_id));
--> statement-breakpoint
GRANT INSERT ON public.archive_import_deletes TO notesapp_app;
--> statement-breakpoint
CREATE TRIGGER archive_import_deletes_locked_guard
  BEFORE INSERT ON public.archive_import_deletes FOR EACH ROW
  EXECUTE FUNCTION public.notesapp_guard_locked_write('workspace_id', 'workspace');
--> statement-breakpoint
CREATE FUNCTION public.notesapp_due_archive_import_deletes(p_now timestamptz)
RETURNS TABLE (object_key text, action text, session_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('notesapp:archive-jobs')::bigint);
  DELETE FROM public.archive_jobs AS jobs USING (
    SELECT id FROM public.archive_jobs
      WHERE expires_at <= clock_timestamp() FOR UPDATE SKIP LOCKED
  ) AS expired WHERE jobs.id = expired.id;
  RETURN QUERY
    SELECT d.object_key, d.action, d.session_id FROM public.archive_import_deletes d
      WHERE d.due_at <= p_now
        AND NOT EXISTS (SELECT 1 FROM public.archive_jobs j WHERE j.id = d.generation)
        AND (d.action <> 'object' OR NOT EXISTS (
          SELECT 1 FROM public.archive_import_deletes s WHERE s.object_key = d.object_key AND s.action = 'session'
        ))
      ORDER BY d.due_at, d.object_key, d.action LIMIT 100;
END
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_finish_archive_import_delete(p_key text, p_action text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  DELETE FROM public.archive_import_deletes WHERE object_key = p_key AND action = p_action
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_retry_archive_import_delete(p_key text, p_action text, p_now timestamptz)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  UPDATE public.archive_import_deletes SET due_at = p_now + interval '1 hour'
    WHERE object_key = p_key AND action = p_action
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_due_archive_import_deletes(timestamptz),
  public.notesapp_finish_archive_import_delete(text, text),
  public.notesapp_retry_archive_import_delete(text, text, timestamptz) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_due_archive_import_deletes(timestamptz),
  public.notesapp_finish_archive_import_delete(text, text),
  public.notesapp_retry_archive_import_delete(text, text, timestamptz) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 71; $$;
