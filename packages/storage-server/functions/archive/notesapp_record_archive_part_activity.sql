CREATE OR REPLACE FUNCTION public.notesapp_record_archive_part_activity(p_workspace uuid, p_import uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  INSERT INTO public.archive_import_activity_retries AS activity (object_key, attempts, attempted_at, last_part_at)
    VALUES ('staging/imports/' || public.notesapp_current_account() || '/' || p_workspace || '/' || p_import || '.zip',
            0, clock_timestamp(), clock_timestamp())
    ON CONFLICT (object_key) DO UPDATE SET
      attempts = 0,
      attempted_at = greatest(activity.attempted_at, excluded.attempted_at),
      last_part_at = greatest(activity.last_part_at, excluded.last_part_at)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_record_archive_part_activity(uuid, uuid) TO notesapp_app;
