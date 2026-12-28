import {
  memo,
  useRef,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import type { Task, TaskCompletion } from '@tidynotebook/core';
import type { TaskDirectoryMember } from '@tidynotebook/sync';
import {
  Inline,
  RowPriority,
  Stack,
  rowClassName,
  taskRowActionsClassName,
  taskRowEndClassName,
} from '@tidynotebook/ui';
import { taskMemberName } from '../../lib/task-member-name.ts';
import { taskRowElement } from '../../lib/task-completion-selection.ts';
import {
  taskRowKeyIntent,
  type TaskPickStep,
  type TaskRowKeyIntent,
} from '../../lib/task-row-keys.ts';
import { descriptionWords } from '../../lib/task-step-count.ts';
import { TaskActionMenu } from './action-menu.tsx';
import { TaskAvatar } from './task-avatar.tsx';
import { hasTaskFacts } from './has-task-facts.ts';
import { TaskCheck, TaskFacts } from './task-facts.tsx';
import { type TaskPanelField } from './task-panel-field.ts';
import {
  rowClickEdits,
  rowClickPicks,
  rowDoubleClickEdits,
  rowPressOpens,
} from './row-press.ts';

export type RowActions = {
  focusTarget(row: HTMLElement, direction: number): HTMLElement | null;
  /** Picks rows for a change of all of them. Answers whether it did. */
  pick(task: Task, how: TaskPickStep, row: HTMLElement): boolean;
  complete(
    task: Task,
    completion: TaskCompletion | undefined,
    trigger: HTMLElement | undefined,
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
  /** Starts a drag of the task, or of the picked rows, to another day. */
  drag(task: Task, transfer: DataTransfer): void;
  /** Asks for the new day of the task, beside its row. */
  reschedule(task: Task, opener: Element | null): void;
  prioritize(task: Task, priority: Task['priority']): Promise<void>;
  trash(task: Task, opener: Element | null): Promise<void>;
};

/** Does what a key asks for. Answers whether the row used the key. */
function pressRow(
  intent: Exclude<TaskRowKeyIntent, 'complete'>,
  row: HTMLElement,
  task: Task,
  run: RowActions,
  { editable, readOnly }: { editable: boolean; readOnly: boolean },
) {
  if (intent === 'next' || intent === 'previous')
    run.focusTarget(row, intent === 'next' ? 1 : -1)?.focus();
  else if (typeof intent === 'object' && 'pick' in intent)
    return run.pick(task, intent.pick, row);
  else if (intent === 'open' && !editable) run.select(task, row);
  else if (intent === 'trash' && !readOnly) void run.trash(task, row);
  else if (!editable || intent === 'trash') return false;
  else if (intent === 'reschedule') run.reschedule(task, row);
  else if (typeof intent === 'object')
    void run.prioritize(task, intent.priority);
  else run.edit(task);
  return true;
}

/** Starts a selection. The menu gives the focus to its button, which hides. */
function pickFromMenu(task: Task, run: RowActions) {
  const row = taskRowElement(task);
  if (!row) return;
  run.pick(task, 'toggle', row);
  requestAnimationFrame(() => row.focus({ preventScroll: true }));
}

/** The room for the header of a selection and the week, which stay on top. */
function rowScrollMargin(list: string, picking: boolean) {
  if (list === 'upcoming') return picking ? 'scroll-mt-48 ' : 'scroll-mt-32 ';
  return picking ? 'scroll-mt-20 ' : '';
}

/** What a click and a tap on the row do, outside its own controls. */
function useRowPresses(
  task: Task,
  actions: RefObject<RowActions>,
  {
    editable,
    picking,
    list,
  }: { editable: boolean; picking: boolean; list: string },
) {
  const touch = useRef(false);
  const lastTap = useRef(-Infinity);
  const opens = (event: MouseEvent<HTMLElement>) =>
    rowPressOpens<Element>(
      event.target instanceof Element ? event.target : null,
      event.currentTarget,
    );
  return {
    draggable: editable && list === 'upcoming',
    onPointerDown(event: PointerEvent<HTMLElement>) {
      touch.current = event.pointerType === 'touch';
    },
    onMouseDown(event: MouseEvent<HTMLElement>) {
      // Shift and a click would mark the text between the two rows.
      if (rowClickPicks(event, picking, editable) === 'range' && opens(event))
        event.preventDefault();
    },
    onClick(event: MouseEvent<HTMLElement>) {
      if (!opens(event)) return;
      const how = rowClickPicks(event, picking, editable);
      if (how) {
        lastTap.current = -Infinity;
        actions.current.pick(task, how, event.currentTarget);
        return;
      }
      const edits = rowClickEdits(
        touch.current,
        event.timeStamp - lastTap.current,
        editable,
      );
      lastTap.current = touch.current && !edits ? event.timeStamp : -Infinity;
      if (edits) actions.current.edit(task, false);
      else actions.current.select(task, event.currentTarget);
    },
    onDragStart(event: DragEvent<HTMLElement>) {
      if (event.target !== event.currentTarget) return;
      // A finger swipes the row and scrolls the list.
      if (touch.current) event.preventDefault();
      else actions.current.drag(task, event.dataTransfer);
    },
    onDoubleClick(event: MouseEvent<HTMLElement>) {
      if (!opens(event) || rowClickPicks(event, picking, editable)) return;
      if (rowDoubleClickEdits(touch.current, editable))
        actions.current.edit(task);
    },
  };
}

/** The check of a row. While a person picks rows, it picks its task. */
function RowCheck({
  task,
  completion,
  actions,
  picked,
  checking,
  canComplete,
}: {
  task: Task;
  completion: TaskCompletion | undefined;
  actions: RefObject<RowActions>;
  picked: boolean | undefined;
  checking: boolean;
  canComplete: boolean;
}) {
  return (
    <TaskCheck
      task={task}
      completed={!!completion}
      checking={checking}
      picked={picked}
      disabled={picked === undefined && !canComplete}
      change={(event) => {
        const row = event.currentTarget.closest<HTMLElement>('[data-task-row]');
        const how = rowClickPicks(event, picked !== undefined, false);
        if (how && row) actions.current.pick(task, how, row);
        else
          void actions.current.complete(task, completion, event.currentTarget);
      }}
    />
  );
}

function RowAssignee({
  assignee,
}: {
  assignee: TaskDirectoryMember | undefined;
}) {
  const name = taskMemberName(assignee?.name ?? 'Assigned member');
  return (
    <span
      role="img"
      aria-label={name}
      data-tooltip={name}
      className={taskRowEndClassName()}
    >
      <TaskAvatar name={name} slot={assignee?.colorSlot} />
    </span>
  );
}

export const TaskListRow = memo(function TaskListRow({
  task,
  completion,
  actions,
  list,
  accountId,
  assignee,
  selected,
  picked,
  picking,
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
  /** Whether the row is in the selection of many rows. */
  picked: boolean;
  picking: boolean;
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
  const editable = !readOnly && !completion && task.state === 'open';
  const key = task.workspaceId + task.id;
  const words = descriptionWords(task.description);
  const hasFacts = workspace !== undefined || hasTaskFacts(task, completion);
  const presses = useRowPresses(task, actions, { editable, picking, list });
  return (
    <Inline
      role="listitem"
      data-task-row={key}
      data-task-list-row=""
      data-task-swipe={editable ? key : undefined}
      id={completion && `task-completion-${completion.id}`}
      aria-current={selected || undefined}
      tabIndex={tabStop ? 0 : -1}
      gap={3}
      className={
        rowScrollMargin(list, picking) +
        'group/item cursor-default touch-pan-y touch-pinch-zoom focus-visible:focus-outline-inset ' +
        rowClassName({
          density: 'task',
          contentEdge: true,
          divider: true,
          current: picking ? picked : selected,
        })
      }
      onFocus={(event) => {
        if (event.target === event.currentTarget)
          actions.current.focused(completion?.id ?? key);
      }}
      {...presses}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        const intent = taskRowKeyIntent(event);
        const row = event.currentTarget;
        if (intent === 'complete') {
          if (canComplete) void actions.current.complete(task, completion, row);
        } else if (
          !intent ||
          !pressRow(intent, row, task, actions.current, { editable, readOnly })
        )
          return;
        event.preventDefault();
      }}
    >
      <RowCheck
        task={task}
        completion={completion}
        actions={actions}
        picked={picking && editable ? picked : undefined}
        checking={checking}
        canComplete={canComplete}
      />
      <Stack gap={0.5} className="min-w-0 flex-1">
        <span className="overflow-hidden text-ellipsis text-body text-strong">
          {task.title}
          {picked && <span className="sr-only">, selected</span>}
        </span>
        {words && (
          <span className="truncate text-secondary text-muted">{words}</span>
        )}
        {hasFacts && (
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
        )}
      </Stack>
      {task.assigneeId && task.assigneeId !== accountId && (
        <RowAssignee assignee={assignee} />
      )}
      <span
        className={taskRowActionsClassName() + (picking ? ' invisible' : '')}
      >
        <TaskActionMenu
          row
          task={task}
          list={list}
          readOnly={readOnly}
          copy={() => void actions.current.copy(task, document.activeElement)}
          trash={() => void actions.current.trash(task, document.activeElement)}
          edit={editable ? () => actions.current.edit(task) : undefined}
          reschedule={
            editable
              ? () => actions.current.reschedule(task, document.activeElement)
              : undefined
          }
          pick={
            editable ? () => pickFromMenu(task, actions.current) : undefined
          }
          reportLink={reportLink}
        />
      </span>
      <RowPriority
        priority={task.priority}
        isBelow={hasFacts || words !== ''}
      />
    </Inline>
  );
});
