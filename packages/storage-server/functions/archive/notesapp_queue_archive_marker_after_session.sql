CREATE OR REPLACE FUNCTION public.notesapp_queue_archive_marker_after_session()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  INSERT INTO public.archive_import_deletes AS queued
    (workspace_id, account_id, object_key, action, due_at)
  SELECT OLD.workspace_id, OLD.account_id, OLD.object_key, 'marker', least(OLD.due_at, d.due_at)
    FROM public.archive_import_deletes d
    WHERE d.object_key = OLD.object_key AND d.action = 'object' AND d.due_at <= clock_timestamp()
  ON CONFLICT (object_key, action) DO UPDATE SET due_at = least(excluded.due_at, queued.due_at);
  RETURN OLD;
END
$function$;
