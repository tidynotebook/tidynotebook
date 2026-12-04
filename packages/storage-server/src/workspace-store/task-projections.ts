/** The public task and completion shapes for reads and write outcomes. */
export const taskProjection = `(public.notesapp_task_value(t) || jsonb_strip_nulls(
  jsonb_build_object('deadlineEditedOccurrenceId', coalesce(
    t.field_revisions->'deadlineEditedOccurrenceId',
    (select to_jsonb(t.occurrence_id) from public.task_events e
     where e.workspace_id=t.workspace_id and e.task_id=t.id
     and e.revision=(t.field_revisions->>'due')::int and e.command='edit')
  ))
))`;

export const completionProjection = `jsonb_build_object(
  'id',c.id,'workspaceId',c.workspace_id,'taskId',c.task_id,
  'occurrenceId',c.occurrence_id,'due',case when c.due_date is not null then jsonb_strip_nulls(jsonb_build_object('date',c.due_date,'time',c.due_time)) end,
  'completedAt',c.completed_at,'completedBy',c.completed_by
)`;
