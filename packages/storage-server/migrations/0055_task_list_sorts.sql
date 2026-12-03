ALTER TABLE "account_preferences" ADD COLUMN "task_list_sorts" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_task_value(t public.tasks) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $$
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
$$;--> statement-breakpoint
-- Existing mirrors need the creation dates even when the tasks do not change.
DO $$
DECLARE
  space uuid;
BEGIN
  FOR space IN SELECT DISTINCT workspace_id FROM public.tasks ORDER BY workspace_id LOOP
    PERFORM pg_advisory_xact_lock(hashtext(space::text)::bigint);
    WITH items AS MATERIALIZED (
      SELECT t.id, (row_number() OVER (ORDER BY t.id)-1)/100+1 AS page,
        jsonb_build_object('kind','task','task',public.notesapp_task_value(t)) AS payload
      FROM public.notesapp_snapshot_tasks(space, now()-interval '90 days') t
    ), allocated AS (
      UPDATE public.workspace_cursors SET last_cursor=last_cursor+batch.pages
      FROM (SELECT max(page) AS pages FROM items) batch
      WHERE workspace_id=space AND batch.pages IS NOT NULL
      RETURNING last_cursor-batch.pages AS base
    )
    INSERT INTO public.sync_changes(workspace_id,cursor,entity_kind,entity_id,visible_to_version_one,payload)
    SELECT space,allocated.base+items.page,'task',items.id,false,items.payload
    FROM items CROSS JOIN allocated;
  END LOOP;
END $$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.notesapp_schema_version() RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$ SELECT 56; $$;
