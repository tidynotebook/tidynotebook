/** The table of the completed occurrences of the tasks. */
import {
  date,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { accounts, tasks } from './schema.ts';

export const taskCompletions = pgTable(
  'task_completions',
  {
    workspaceId: uuid('workspace_id').notNull(),
    taskId: uuid('task_id').notNull(),
    id: uuid('id').notNull(),
    occurrenceId: uuid('occurrence_id').notNull(),
    dueDate: date('due_date'),
    dueTime: text('due_time'),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull(),
    completedBy: uuid('completed_by')
      .notNull()
      .references(() => accounts.id),
    /** The numbers of the steps that lost their check with this completion. */
    checkedSteps: integer('checked_steps').array(),
  },
  (t) => [
    primaryKey({ columns: [t.workspaceId, t.id] }),
    foreignKey({
      columns: [t.workspaceId, t.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }).onDelete('cascade'),
    unique('task_completions_occurrence_key').on(
      t.workspaceId,
      t.taskId,
      t.occurrenceId,
    ),
    index('task_completions_time_idx').on(t.workspaceId, t.completedAt, t.id),
  ],
);
