CREATE OR REPLACE FUNCTION public.notesapp_task_value(t public.tasks)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT jsonb_build_object(
    'workspaceId',t.workspace_id,'id',t.id,'title',t.title,'description',t.description,
    'due',CASE WHEN t.due_date IS NOT NULL THEN jsonb_strip_nulls(jsonb_build_object('date',t.due_date,'time',t.due_time)) END,
    'priority',t.priority,'assigneeId',t.assignee_id,'repeat',t.repeat,
    'occurrenceId',t.occurrence_id,'position',t.position,
    'source',CASE WHEN t.source_url IS NOT NULL OR t.source_key IS NOT NULL THEN
      jsonb_build_object('url',t.source_url,'key',t.source_key,'clientId',t.source_client_id) END,
    'state',t.state,'trashedAt',t.trashed_at,'trashToken',t.trash_token,'revision',t.revision,
    'createdBy',t.created_by,'createdByGrant',t.created_by_grant,
    'reminders',coalesce((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'id',r.id,'kind',r.kind,'date',r.local_date,'time',r.local_time,'minutes',r.minutes,
      'occurrenceId',r.occurrence_id,'spent',CASE WHEN r.kind='absolute' THEN r.spent END
    )) ORDER BY r.id) FROM public.task_reminders r
      WHERE r.workspace_id=t.workspace_id AND r.task_id=t.id),'[]'::jsonb)
  ) || coalesce((SELECT jsonb_build_object('createdAt', e.at) FROM public.task_events e
      WHERE e.workspace_id=t.workspace_id AND e.task_id=t.id AND e.revision=1 AND e.command='create'), '{}'::jsonb)
$function$;
GRANT EXECUTE ON FUNCTION public.notesapp_task_value(public.tasks) TO notesapp_app;
