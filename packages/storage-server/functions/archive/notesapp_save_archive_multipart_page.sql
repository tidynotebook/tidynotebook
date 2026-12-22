-- A workspace that waits for its erase counts as gone for its open uploads.
CREATE OR REPLACE FUNCTION public.notesapp_save_archive_multipart_page(p_scope text, p_version bigint, p_key_marker text, p_upload_id_marker text, p_client_order boolean, p_sessions jsonb, p_delay bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
    AND (NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = s."workspaceId" AND w.deleting_at IS NULL)
      OR NOT EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = s."accountId" AND a.removed_at IS NULL)
      OR EXISTS (SELECT 1 FROM public.archive_import_uploads u
        WHERE u.workspace_id = s."workspaceId" AND u.account_id = s."accountId" AND u.import_id = s."importId" AND u.closed
          AND NOT EXISTS (SELECT 1 FROM public.archive_import_deletes d
            WHERE d.object_key = s.key AND d.action = 'session'
              AND d.retirement_observed_at IS NOT NULL AND NOT d.retirement_delete_started)))
  ON CONFLICT DO NOTHING;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_save_archive_multipart_page(text, bigint, text, text, boolean, jsonb, bigint) TO notesapp_app;
