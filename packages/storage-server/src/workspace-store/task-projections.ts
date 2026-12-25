/** The public task and completion shapes for reads and write outcomes. */
export const taskProjection = 'public.notesapp_task_value(t)';

export const completionProjection = `jsonb_build_object(
  'id',c.id,'workspaceId',c.workspace_id,'taskId',c.task_id,
  'occurrenceId',c.occurrence_id,'due',case when c.due_date is not null then jsonb_strip_nulls(jsonb_build_object('date',c.due_date,'time',c.due_time)) end,
  'completedAt',c.completed_at,'completedBy',c.completed_by
) || case when c.checked_steps is null then '{}'::jsonb else jsonb_build_object('checkedSteps',c.checked_steps) end`;
