CREATE OR REPLACE FUNCTION public.notesapp_guard_task_assignment_plan()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NEW.assignee_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.assignee_id IS DISTINCT FROM OLD.assignee_id)
    AND NEW.assignee_id <> public.notesapp_workspace_owner(NEW.workspace_id)
    AND NOT public.notesapp_workspace_live_collaboration(NEW.workspace_id)
  THEN
    RAISE EXCEPTION 'notesapp: workspace assignments are unavailable' USING ERRCODE = 'NA010';
  END IF;
  RETURN NEW;
END $function$;
