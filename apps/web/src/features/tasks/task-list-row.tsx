import { memo, useEffect, useRef, type RefObject } from 'react';
import type { Task, TaskCompletion } from '@notesapp/core';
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
  ): Promise<boolean>;
  open(task: Task, opener: HTMLButtonElement): void;
  /** Whether the details open as a sheet over the list. */
  opensSheet(): boolean;
  edit(task: Task): void;
  copy(task: Task, opener: Element | null): Promise<void>;
  trash(task: Task, opener: Element | null): Promise<void>;
};

const doubleClickDelay = 300;

export const TaskListRow = memo(function TaskListRow({
  task,
  completion,
  actions,
  list,
  accountId,
  assignee,
  selected,
  canComplete,
  checking,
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
  checking: boolean;
  readOnly: boolean;
  now: number;
  zone: string;
  displayZone: string;
  overdueGroup: boolean;
  workspace: string | undefined;
  reportLink: (message: string) => void;
}) {
  const assigneeName = taskMemberName(assignee?.name ?? 'Assigned member');
  const editable = !readOnly && !completion && task.state === 'open';
  const pendingOpen = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(pendingOpen.current), []);
  function change(trigger: HTMLButtonElement) {
    if (canComplete) void actions.current.complete(task, completion, trigger);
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
        checking={checking}
        disabled={!canComplete}
        change={(event) => change(event.currentTarget)}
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
            change(event.currentTarget);
          } else if (event.key === 'F2' && editable) {
            event.preventDefault();
            actions.current.edit(task);
          }
        }}
        onClick={(event) => {
          const opener = event.currentTarget;
          window.clearTimeout(pendingOpen.current);
          if (event.detail > 1) return;
          // A sheet covers the row, so wait until a double click is ruled out.
          if (editable && event.detail === 1 && actions.current.opensSheet())
            pendingOpen.current = window.setTimeout(
              () => actions.current.open(task, opener),
              doubleClickDelay,
            );
          else actions.current.open(task, opener);
        }}
        onDoubleClick={() => {
          window.clearTimeout(pendingOpen.current);
          if (editable) actions.current.edit(task);
        }}
      >
        <Stack gap={0.5} className="min-w-0">
          <span className="overflow-hidden text-ellipsis text-body text-strong">
            {task.title}
          </span>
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
        <span role="img" aria-label={assigneeName} data-tooltip={assigneeName}>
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
        edit={editable ? () => actions.current.edit(task) : undefined}
        reportLink={reportLink}
      />
    </Inline>
  );
});
