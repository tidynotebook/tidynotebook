CREATE OR REPLACE FUNCTION public.notesapp_finish_archive_multipart(p_key text, p_session text, p_workspace uuid, p_account uuid, p_import uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_finish_archive_multipart(text, text, uuid, uuid, uuid) TO notesapp_app;
