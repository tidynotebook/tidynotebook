CREATE OR REPLACE FUNCTION public.notesapp_confirm_archive_upload(p_workspace uuid, p_import uuid, p_generation uuid, p_session text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  WITH confirmed AS (
    UPDATE public.archive_import_deletes d
      SET session_id = p_session, due_at = clock_timestamp() + interval '24 hours',
          intake_confirmed = true
      WHERE d.object_key = 'staging/imports/' || public.notesapp_current_account() || '/' || p_workspace || '/' || p_import || '.zip'
        AND d.action = 'session' AND d.generation = p_generation
        AND EXISTS (SELECT 1 FROM public.memberships m
                    WHERE m.workspace_id = p_workspace AND m.account_id = d.account_id)
      RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM confirmed)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_confirm_archive_upload(uuid, uuid, uuid, text) TO notesapp_app;
