CREATE OR REPLACE FUNCTION public.notesapp_hold_task_archive_job(p_id uuid, p_account_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  -- A held cursor and its work can outlive the transaction and the client socket.
  IF NOT pg_try_advisory_lock_shared(hashtextextended('notesapp:task-archive:' || p_id::text, 0)) THEN
    RETURN false;
  END IF;
  IF EXISTS (SELECT 1 FROM public.archive_jobs
             WHERE id = p_id AND account_id = p_account_id AND expires_at > clock_timestamp()) THEN
    RETURN true;
  END IF;
  PERFORM pg_advisory_unlock_shared(hashtextextended('notesapp:task-archive:' || p_id::text, 0));
  RETURN false;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_hold_task_archive_job(uuid, uuid) TO notesapp_app;
