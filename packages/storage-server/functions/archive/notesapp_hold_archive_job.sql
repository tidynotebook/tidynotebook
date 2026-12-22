CREATE OR REPLACE FUNCTION public.notesapp_hold_archive_job(p_id uuid, p_account_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
BEGIN
  PERFORM 1 FROM public.archive_jobs
    WHERE id = p_id AND account_id = p_account_id FOR SHARE;
  RETURN FOUND;
END
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_hold_archive_job(uuid, uuid) TO notesapp_app;
