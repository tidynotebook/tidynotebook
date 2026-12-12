import { memo, useRef, type RefObject } from 'react';
import type { Task, TaskCompletion } from '@notesapp/core';
import type { TaskDirectoryMember } from '@notesapp/sync';
import {
  Inline,
  Stack,
  rowClassName,
  taskRowActionsClassName,
  taskRowEndClassName,
  taskRowGap,
} from '@notesapp/ui';
import { taskMemberName } from '../../lib/task-member-name.ts';
import { TaskActionMenu } from './action-menu.tsx';
import { TaskAvatar } from './task-avatar.tsx';
import { TaskCheck, TaskFacts, type TaskPanelField } from './task-facts.tsx';
import {
  rowClickEdits,
  rowDoubleClickEdits,
  rowPressOpens,
} from './row-press.ts';

export type RowActions = {
  focusTarget(row: HTMLElement, direction: number): HTMLElement | null;
  complete(
    task: Task,
    completion: TaskCompletion | undefined,
    trigger: HTMLElement,
  ): Promise<boolean>;
  /** Selects the task. */
  select(task: Task, row: HTMLElement): void;
  /**
   * Selects the task and opens its editor in the row. With `focusTitle`
   * false, the editor opens with no on-screen keyboard.
   */
  edit(task: Task, focusTitle?: boolean): void;
  /** Selects the task and shows one of its fields in the side panel. */
  panel(task: Task, field: TaskPanelField, opener: HTMLElement): void;
  /** Keeps the tab stop of the list on the row that last had the focus. */
  focused(key: string): void;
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
  tabStop,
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
  /** Whether the row is the one tab stop of the list. */
  tabStop: boolean;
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
  const key = task.workspaceId + task.id;
  const touch = useRef(false);
  const lastTap = useRef(-Infinity);
  function change(trigger: HTMLElement) {
    if (canComplete) void actions.current.complete(task, completion, trigger);
  }

  return (
    <Inline
      role="listitem"
      data-task-row={key}
      data-task-list-row=""
      id={completion && `task-completion-${completion.id}`}
      aria-current={selected || undefined}
      tabIndex={tabStop ? 0 : -1}
      gap={taskRowGap}
      className={
        'group/item cursor-default touch-manipulation focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus ' +
        rowClassName({
          density: 'task',
          contentEdge: true,
          divider: true,
          current: selected,
        })
      }
      onFocus={(event) => {
        if (event.target === event.currentTarget)
          actions.current.focused(completion?.id ?? key);
      }}
      onPointerDown={(event) => {
        touch.current = event.pointerType === 'touch';
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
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
        } else if ((event.key === 'F2' || event.key === 'Enter') && editable) {
          event.preventDefault();
          actions.current.edit(task);
        } else if (event.key === 'Enter') {
          event.preventDefault();
          actions.current.select(task, event.currentTarget);
        }
      }}
      onClick={(event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!rowPressOpens<Element>(target, event.currentTarget)) return;
        const edits = rowClickEdits(
          touch.current,
          event.timeStamp - lastTap.current,
          editable,
        );
        lastTap.current = touch.current && !edits ? event.timeStamp : -Infinity;
        if (edits) actions.current.edit(task, false);
        else actions.current.select(task, event.currentTarget);
      }}
      onDoubleClick={(event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!rowPressOpens<Element>(target, event.currentTarget)) return;
        if (rowDoubleClickEdits(touch.current, editable))
          actions.current.edit(task);
      }}
    >
      <TaskCheck
        task={task}
        completed={!!completion}
        checking={checking}
        disabled={!canComplete}
        change={(event) => change(event.currentTarget)}
      />
      <Stack gap={0.5} className="min-w-0 flex-1">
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
          openPanel={
            completion
              ? undefined
              : (field, opener) => actions.current.panel(task, field, opener)
          }
        />
      </Stack>
      {task.assigneeId && task.assigneeId !== accountId && (
        <span
          role="img"
          aria-label={assigneeName}
          data-tooltip={assigneeName}
          className={taskRowEndClassName()}
        >
          <TaskAvatar name={assigneeName} slot={assignee?.colorSlot} />
        </span>
      )}
      <span className={taskRowActionsClassName()}>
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
      </span>
    </Inline>
  );
});
