CREATE OR REPLACE FUNCTION public.notesapp_note_workspace_erasure_failure(p_workspace_id uuid)
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
  UPDATE public.workspace_erasures
    SET attempts = attempts + 1, last_failed_at = clock_timestamp()
    WHERE workspace_id = p_workspace_id
    RETURNING attempts;
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_note_workspace_erasure_failure(uuid) TO notesapp_app;
