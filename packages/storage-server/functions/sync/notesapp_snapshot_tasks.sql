CREATE OR REPLACE FUNCTION public.notesapp_snapshot_tasks(p_workspace uuid, p_cutoff timestamp with time zone)
 RETURNS SETOF public.tasks
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT t.* FROM public.tasks t WHERE t.workspace_id = p_workspace AND
    (t.state = 'open' OR t.trashed_at IS NOT NULL OR EXISTS (
      SELECT 1 FROM public.task_completions c WHERE c.workspace_id = t.workspace_id
        AND c.task_id = t.id AND c.completed_at >= p_cutoff))
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_snapshot_tasks(uuid, timestamp with time zone) TO notesapp_app;
