CREATE TABLE public.archive_multipart_retries (
  object_key text NOT NULL,
  session_id text NOT NULL,
  workspace_id uuid NOT NULL,
  not_before timestamptz NOT NULL,
  last_attempt_at timestamptz,
  PRIMARY KEY (object_key, session_id)
);
--> statement-breakpoint
CREATE INDEX archive_multipart_retries_due ON public.archive_multipart_retries
  (last_attempt_at NULLS FIRST, not_before, object_key, session_id);
--> statement-breakpoint
CREATE TABLE public.archive_multipart_scans (
  scope text PRIMARY KEY,
  version bigint NOT NULL DEFAULT 0,
  key_marker text,
  upload_id_marker text,
  client_order boolean NOT NULL DEFAULT false,
  ready_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
--> statement-breakpoint
INSERT INTO public.archive_multipart_scans (scope) VALUES ('all');
--> statement-breakpoint
CREATE FUNCTION public.notesapp_queue_workspace_multipart_scan()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO public.archive_multipart_scans (scope) VALUES (OLD.id::text) ON CONFLICT DO NOTHING;
  RETURN OLD;
END
$$;
--> statement-breakpoint
CREATE TRIGGER workspace_multipart_scan AFTER DELETE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.notesapp_queue_workspace_multipart_scan();
--> statement-breakpoint
CREATE FUNCTION public.notesapp_defer_archive_multipart(p_key text, p_session text, p_workspace uuid, p_delay bigint)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.archive_multipart_retries (object_key, session_id, workspace_id, not_before)
  VALUES (p_key, p_session, p_workspace, clock_timestamp() + p_delay * interval '1 millisecond')
  ON CONFLICT DO NOTHING
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_attempt_archive_multipart(p_key text, p_session text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  UPDATE public.archive_multipart_retries SET last_attempt_at = clock_timestamp()
    WHERE object_key = p_key AND session_id = p_session
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_finish_archive_multipart(
  p_key text, p_session text, p_workspace uuid, p_account uuid, p_import uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH finished AS (
    DELETE FROM public.archive_multipart_retries WHERE object_key = p_key AND session_id = p_session
    RETURNING object_key
  ), cleared_upload AS (
    UPDATE public.archive_import_uploads SET session_id = NULL
    WHERE workspace_id = p_workspace AND account_id = p_account AND import_id = p_import
      AND closed AND session_id = p_session AND EXISTS (SELECT 1 FROM finished)
  )
  UPDATE public.archive_import_deletes SET session_id = NULL
    WHERE object_key = p_key AND action = 'session' AND session_id = p_session
      AND EXISTS (SELECT 1 FROM finished)
$$;
--> statement-breakpoint
CREATE FUNCTION public.notesapp_save_archive_multipart_page(
  p_scope text, p_version bigint, p_key_marker text, p_upload_id_marker text,
  p_client_order boolean, p_sessions jsonb, p_delay bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF p_scope <> 'all' AND p_key_marker IS NULL THEN
    DELETE FROM public.archive_multipart_scans WHERE scope = p_scope AND version = p_version;
  ELSE
    UPDATE public.archive_multipart_scans SET version = version + 1,
      key_marker = p_key_marker, upload_id_marker = p_upload_id_marker,
      client_order = p_client_order,
      ready_at = clock_timestamp() + CASE WHEN p_key_marker IS NULL THEN interval '1 hour' ELSE interval '0' END
    WHERE scope = p_scope AND version = p_version;
  END IF;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.archive_multipart_retries (object_key, session_id, workspace_id, not_before)
  SELECT s.key, s."sessionId", s."workspaceId", clock_timestamp() + p_delay * interval '1 millisecond'
  FROM jsonb_to_recordset(p_sessions) AS s(key text, "sessionId" text, "accountId" uuid, "workspaceId" uuid, "importId" uuid)
  WHERE (p_scope = 'all' OR p_scope = s."workspaceId"::text)
    AND (NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = s."workspaceId")
      OR NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = s."accountId" AND a.removed_at IS NULL)
      OR EXISTS (SELECT 1 FROM public.archive_import_uploads u
        WHERE u.workspace_id = s."workspaceId" AND u.account_id = s."accountId" AND u.import_id = s."importId" AND u.closed
          AND NOT EXISTS (SELECT 1 FROM public.archive_import_deletes d
            WHERE d.object_key = s.key AND d.action = 'session'
              AND d.retirement_observed_at IS NOT NULL AND NOT d.retirement_delete_started)))
  ON CONFLICT DO NOTHING;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_queue_workspace_multipart_scan(),
  public.notesapp_defer_archive_multipart(text, text, uuid, bigint),
  public.notesapp_attempt_archive_multipart(text, text),
  public.notesapp_finish_archive_multipart(text, text, uuid, uuid, uuid),
  public.notesapp_save_archive_multipart_page(text, bigint, text, text, boolean, jsonb, bigint) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_defer_archive_multipart(text, text, uuid, bigint),
  public.notesapp_attempt_archive_multipart(text, text),
  public.notesapp_finish_archive_multipart(text, text, uuid, uuid, uuid),
  public.notesapp_save_archive_multipart_page(text, bigint, text, text, boolean, jsonb, bigint) TO notesapp_app;
--> statement-breakpoint
GRANT SELECT ON public.archive_multipart_retries, public.archive_multipart_scans TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 73; $$;
