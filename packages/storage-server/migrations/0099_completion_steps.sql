ALTER TABLE "task_completions" ADD COLUMN "checked_steps" integer[];
--> statement-breakpoint
-- Written by `pnpm db:functions` from packages/storage-server/functions.
CREATE OR REPLACE FUNCTION public.notesapp_freeze_snapshot_tasks(p_token text, p_cutoff timestamp with time zone)
 RETURNS void
 LANGUAGE sql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  INSERT INTO public.snapshot_items (token_hash,ordinal,workspace_id,kind,payload)
  SELECT s.token_hash,
    (SELECT coalesce(max(i.ordinal)+1,0) FROM public.snapshot_items i WHERE i.token_hash=s.token_hash)
      + row_number() OVER (ORDER BY t.id) - 1,
    s.workspace_id,'task',jsonb_build_object('kind','task','task',public.notesapp_task_value(t),
      'completions',coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id',c.id,'workspaceId',c.workspace_id,'taskId',c.task_id,'occurrenceId',c.occurrence_id,
        'due',CASE WHEN c.due_date IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object('date',c.due_date,'time',c.due_time)) END,
        'completedAt',c.completed_at,'completedBy',c.completed_by)
        || CASE WHEN c.checked_steps IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('checkedSteps',c.checked_steps) END ORDER BY c.completed_at,c.id)
        FROM public.task_completions c WHERE c.workspace_id=t.workspace_id AND c.task_id=t.id
        AND c.completed_at >= p_cutoff),'[]'::jsonb))
  FROM public.snapshots s CROSS JOIN LATERAL public.notesapp_snapshot_tasks(s.workspace_id,p_cutoff) t
  WHERE s.token_hash=p_token AND s.account_id=public.notesapp_current_account()
    AND s.protocol_version=2 AND s.includes_tasks
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_freeze_snapshot_tasks(text, timestamp with time zone) FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_freeze_snapshot_tasks(text, timestamp with time zone) TO notesapp_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version()
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$ SELECT 100; $function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.notesapp_schema_version() FROM PUBLIC, notesapp_app, notesapp_auth, notesapp_worker;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.notesapp_schema_version() TO notesapp_app;
