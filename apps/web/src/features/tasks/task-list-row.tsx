import { memo, useState, type RefObject } from 'react';
import { generateUUID, type Task, type TaskCompletion } from '@notesapp/core';
import type { TaskDirectoryMember } from '@notesapp/sync';
import { Inline, Stack, rowClassName } from '@notesapp/ui';
import { taskMemberName } from '../../lib/task-member-name.ts';
import { TaskActionMenu } from './action-menu.tsx';
import { TaskAvatar } from './task-avatar.tsx';
import { TaskCheck, TaskFacts } from './task-facts.tsx';

type RowActions = {
  focusTarget(button: HTMLElement, direction: number): HTMLButtonElement | null;
  complete(
    task: Task,
    completion: TaskCompletion | undefined,
    trigger: HTMLButtonElement,
    mutationId?: string,
  ): Promise<boolean>;
  open(task: Task, opener: HTMLButtonElement): void;
  copy(task: Task, opener: Element | null): Promise<void>;
  trash(task: Task, opener: Element | null): Promise<void>;
};

export const TaskListRow = memo(function TaskListRow({
  task,
  completion,
  actions,
  list,
  accountId,
  assignee,
  selected,
  canComplete,
  unapplied,
  readOnly,
  now,
  zone,
  displayZone,
  overdueGroup,
  workspace,
  reportLink,
}: {
  task: Task;
  completion: TaskCompletion | undefined;
  actions: RefObject<RowActions>;
  list: string;
  accountId: string;
  assignee: TaskDirectoryMember | undefined;
  selected: boolean;
  canComplete: boolean;
  unapplied: ReadonlySet<string> | undefined;
  readOnly: boolean;
  now: number;
  zone: string;
  displayZone: string;
  overdueGroup: boolean;
  workspace: string | undefined;
  reportLink: (message: string) => void;
}) {
  const assigneeName = taskMemberName(assignee?.name ?? 'Assigned member');
  const [attempt, setAttempt] = useState<{
    mutationId: string;
    occurrenceId: string;
  } | null>(null);
  const expired =
    attempt !== null &&
    (attempt.occurrenceId !== task.occurrenceId ||
      unapplied?.has(attempt.mutationId));
  if (expired) setAttempt(null);
  const completing = attempt !== null && !expired;

  async function change(trigger: HTMLButtonElement) {
    if (!canComplete || completing) return;
    if (completion) {
      await actions.current.complete(task, completion, trigger);
      return;
    }
    const mutationId = generateUUID();
    setAttempt({ mutationId, occurrenceId: task.occurrenceId });
    if (!(await actions.current.complete(task, undefined, trigger, mutationId)))
      setAttempt((current) =>
        current?.mutationId === mutationId ? null : current,
      );
  }

  return (
    <Inline
      data-task-row={task.workspaceId + task.id}
      gap={2}
      className={
        'group/item has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-focus ' +
        rowClassName({
          density: 'list',
          contentEdge: true,
          divider: true,
          current: selected,
        })
      }
    >
      <TaskCheck
        task={task}
        completed={!!completion}
        completing={completing}
        disabled={!canComplete}
        change={(event) => void change(event.currentTarget)}
      />
      <button
        type="button"
        id={completion && `task-completion-${completion.id}`}
        data-task-list-row=""
        className="flex min-w-0 flex-1 self-stretch items-center text-left focus-visible:outline-none"
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            actions.current
              .focusTarget(
                event.currentTarget,
                event.key === 'ArrowDown' ? 1 : -1,
              )
              ?.focus();
          } else if (event.key === ' ' && !event.repeat) {
            event.preventDefault();
            void change(event.currentTarget);
          }
        }}
        onClick={(event) => actions.current.open(task, event.currentTarget)}
      >
        <Stack gap={0.5} className="min-w-0">
          <span className="text-body text-strong">{task.title}</span>
          {task.description && (
            <span className="truncate text-secondary text-muted">
              {task.description}
            </span>
          )}
          <TaskFacts
            task={task}
            completion={completion}
            now={now}
            zone={zone}
            displayZone={displayZone}
            overdueGroup={overdueGroup}
            workspace={workspace}
          />
        </Stack>
      </button>
      {task.assigneeId && task.assigneeId !== accountId && (
        <span role="img" aria-label={assigneeName} title={assigneeName}>
          <TaskAvatar name={assigneeName} slot={assignee?.colorSlot} />
        </span>
      )}
      <TaskActionMenu
        row
        task={task}
        list={list}
        readOnly={readOnly}
        copy={() => void actions.current.copy(task, document.activeElement)}
        trash={() => void actions.current.trash(task, document.activeElement)}
        reportLink={reportLink}
      />
    </Inline>
  );
});
