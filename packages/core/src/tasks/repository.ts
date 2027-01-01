import type { ObservedTaskTrash } from './complete.ts';
import type { TaskCommand, TaskEditField } from './commands.ts';
import type { CreateTask } from './create.ts';
import type { Priority, Task, TaskCompletion } from './model.ts';
import type { ReturnedTask, TaskReturnResult } from './return.ts';
import type { TaskListSort } from './sort-choice.ts';
import type { Result } from '../files/model.ts';

export type TaskListKind =
  | 'inbox'
  | 'open'
  | 'today'
  | 'upcoming'
  | 'assignedToMe'
  | 'assignedToOthers'
  | 'trash';
export interface TaskListQuery {
  readonly list: TaskListKind;
  readonly all: boolean;
  readonly limit: number;
  readonly cursor: string | null;
  readonly filter?: {
    readonly query: string | null;
    readonly dueFrom: string | null;
    readonly dueThrough: string | null;
    readonly overdue: boolean | null;
    readonly priority: Priority | null;
    readonly assigneeId: string | null;
    readonly sourceKey: string | null;
  };
  readonly sort?: TaskListSort;
}

export type TaskWrite =
  | { readonly kind: 'create'; readonly task: CreateTask }
  | TaskCommand
  | { readonly kind: 'legacyReorder' }
  | {
      readonly kind: 'complete';
      readonly occurrenceId: string;
      readonly completionId: string;
    }
  | { readonly kind: 'reopen'; readonly completionId: string };

export interface TaskWriteRequest {
  readonly taskId: string;
  readonly mutationId: string;
  readonly deviceId: string;
  readonly digest: string;
  readonly grantId: string | null;
  readonly expectedRevision?: number;
  readonly command: TaskWrite;
}
export type TaskWriteResult =
  | {
      readonly kind: 'applied' | 'unchanged';
      readonly task: Task;
      readonly conflicts: readonly TaskEditField[];
    }
  | {
      readonly kind: 'completed';
      readonly task: Task;
      readonly completion: TaskCompletion;
    }
  | {
      readonly kind: 'reopened';
      readonly task: Task;
      readonly completionId: string;
    }
  | { readonly kind: 'purged'; readonly taskId: string }
  | {
      readonly kind: 'refused';
      readonly reason:
        | 'invalid'
        | 'trashed'
        | 'not_in_trash'
        | 'later_completion'
        | 'stale_revision'
        | 'source_key_owner'
        | 'source_key_conflict'
        | 'reminder_not_found';
    };

export interface TaskRepository {
  emptyTrash(
    mutationId: string,
    digest: string,
    entries: readonly ObservedTaskTrash[],
  ): Promise<Result<{ taskIds: readonly string[] }>>;
  get(id: string): Promise<Result<Task>>;
  list(
    query: TaskListQuery,
  ): Promise<Result<{ tasks: readonly Task[]; nextCursor: string | null }>>;
  completions(query: TaskListQuery): Promise<
    Result<{
      items: readonly { task: Task; completion: TaskCompletion }[];
      nextCursor: string | null;
    }>
  >;
  count(all: boolean): Promise<Result<number>>;
  write(request: TaskWriteRequest): Promise<Result<TaskWriteResult>>;
  /** Takes the to-dos whose newer state this server lost. */
  takeBack(
    deviceId: string,
    returned: readonly ReturnedTask[],
  ): Promise<Result<readonly TaskReturnResult[]>>;
}
