CREATE OR REPLACE FUNCTION public.notesapp_accelerate_closed_archive_upload()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.closed THEN
    UPDATE public.archive_import_deletes SET retirement_observed_at = NULL, retirement_had_upload = false
      WHERE object_key = 'staging/imports/' || NEW.account_id || '/' || NEW.workspace_id || '/' || NEW.import_id || '.zip'
        AND retirement_observed_at IS NOT NULL;
  END IF;
  UPDATE public.archive_import_deletes
    SET due_at = least(due_at, clock_timestamp() + interval '1 hour'),
      session_id = coalesce(NEW.session_id, session_id)
    WHERE object_key = 'staging/imports/' || NEW.account_id || '/' || NEW.workspace_id || '/' || NEW.import_id || '.zip'
      AND action = 'session';
  RETURN NEW;
END
$function$;
