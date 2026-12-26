import type { MouseEvent, MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router';
import {
  BellIcon,
  CalendarIcon,
  CheckIcon,
  FileTextIcon,
  Inline,
  LinkIcon,
  RepeatIcon,
  PriorityMark,
  taskBoxClassName,
  taskCheckTargetClassName,
  taskMarkClassName,
  taskPickedDotClassName,
} from '@tidynotebook/ui';
import {
  taskDueState,
  type Task,
  type TaskCompletion,
} from '@tidynotebook/core';
import { stepCountOf } from '../../lib/task-step-count.ts';
import { NoteSourceName } from './note-source-name.tsx';
import { sourceNote } from './note-source.ts';
import { sourceAddress, sourceHost } from './source-link.ts';
import { deadlineLabel } from './date-labels.ts';
import { taskCheckLabel } from './row-press.ts';
import type { TaskPanelField } from './task-panel-field.ts';
import { repeatLabel } from './repeat-label.ts';

export function TaskCheck({
  task,
  completed,
  checking = false,
  picked,
  disabled,
  change,
}: {
  task: Task;
  completed: boolean;
  checking?: boolean;
  /** Set while a person picks rows: the check then picks its task. */
  picked?: boolean | undefined;
  disabled: boolean;
  change: MouseEventHandler<HTMLButtonElement>;
}) {
  const checked = completed || checking;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={change}
      aria-label={taskCheckLabel(task.title, checked, picked !== undefined)}
      aria-pressed={picked}
      className={taskCheckTargetClassName()}
    >
      <span
        data-task-check-pulse={checking ? '' : undefined}
        className={
          'inline-flex items-center justify-center ' +
          taskBoxClassName(checked, picked)
        }
      >
        {picked && !checked ? (
          <span className={taskPickedDotClassName()} />
        ) : (
          <CheckIcon
            className={
              checked
                ? undefined
                : 'stroke-transparent forced-colors:forced-color-adjust-none'
            }
          />
        )}
      </span>
    </button>
  );
}

/**
 * The mark of a side panel field in a row or in the editor. With `open` it is
 * a button that shows the field in the side panel, else it is text.
 */
function PanelMark({
  field,
  label,
  open,
  children,
}: {
  field: TaskPanelField;
  label: string;
  open: ((field: TaskPanelField, opener: HTMLElement) => void) | undefined;
  children: ReactNode;
}) {
  if (!open)
    return (
      <Inline as="span" gap={1} aria-label={label} className="min-w-0">
        {children}
      </Inline>
    );
  return (
    <button
      type="button"
      aria-label={label + '. Show in the side panel'}
      className={taskMarkClassName()}
      onClick={(event: MouseEvent<HTMLButtonElement>) =>
        open(field, event.currentTarget)
      }
    >
      {children}
    </button>
  );
}

/** The marks of the fields that only the side panel edits. */
export function TaskPanelMarks({
  task,
  completion,
  open,
  linkNote = false,
}: {
  task: Pick<
    Task,
    | 'description'
    | 'occurrenceId'
    | 'reminders'
    | 'repeat'
    | 'source'
    | 'workspaceId'
  >;
  completion?: TaskCompletion | undefined;
  /** Opens the note that the task comes from, in place of the side panel. */
  linkNote?: boolean;
  open?: ((field: TaskPanelField, opener: HTMLElement) => void) | undefined;
}) {
  const steps = stepCountOf(task, completion);
  const source = sourceAddress(task.source?.url);
  const note = sourceNote(task);
  return (
    <>
      {!!steps.total && (
        <PanelMark
          field="steps"
          open={open}
          label={`${steps.done} of ${steps.total} steps done`}
        >
          <CheckIcon className="size-icon-property shrink-0" />
          {steps.done}/{steps.total}
        </PanelMark>
      )}
      {!!task.reminders.length && (
        <PanelMark
          field="reminders"
          open={open}
          label={
            task.reminders.length === 1
              ? '1 reminder'
              : String(task.reminders.length) + ' reminders'
          }
        >
          <BellIcon className="size-icon-property shrink-0" />
          {task.reminders.length}
        </PanelMark>
      )}
      {task.repeat && (
        <PanelMark
          field="repeat"
          open={open}
          label={'Repeat, ' + repeatLabel(task.repeat)}
        >
          <RepeatIcon className="size-icon-property shrink-0" />
          {repeatLabel(task.repeat)}
        </PanelMark>
      )}
      {note && linkNote && (
        <Link
          to={note.path}
          className={taskMarkClassName() + ' min-w-0'}
          data-tooltip="Open the note"
        >
          <FileTextIcon className="size-icon-property shrink-0" />
          <NoteSourceName fileId={note.fileId} />
        </Link>
      )}
      {source && !(note && linkNote) && (
        <PanelMark
          field="source"
          open={open}
          label={note ? 'Source, a note' : 'Source, ' + sourceHost(source)}
        >
          {note ? (
            <>
              <FileTextIcon className="size-icon-property shrink-0" />
              <NoteSourceName fileId={note.fileId} />
            </>
          ) : (
            <>
              <LinkIcon className="size-icon-property shrink-0" />
              <span className="truncate">{sourceHost(source)}</span>
            </>
          )}
        </PanelMark>
      )}
    </>
  );
}

export function TaskFacts({
  task,
  now,
  zone,
  displayZone,
  overdueGroup,
  workspace,
  completion,
  openPanel,
}: {
  openPanel?:
    ((field: TaskPanelField, opener: HTMLElement) => void) | undefined;
  task: Task;
  now: number;
  zone: string;
  displayZone: string;
  overdueGroup: boolean;
  workspace?: string | undefined;
  completion?: TaskCompletion | undefined;
}) {
  const due = completion ? completion.due : task.due;
  const state = completion ? undefined : taskDueState(task, now, zone);
  return (
    <Inline gapX={2} gapY={1} wrap className="text-secondary text-muted">
      {task.priority !== 4 && (
        <Inline as="span" gap={1}>
          <PriorityMark priority={task.priority} />P{task.priority}
        </Inline>
      )}
      {due && (
        <Inline
          as="span"
          gap={1}
          className={
            state === 'overdue'
              ? 'text-danger'
              : state === 'today'
                ? 'text-success'
                : ''
          }
        >
          <CalendarIcon className="size-icon-property shrink-0" />
          <span>
            {state === 'overdue' && !overdueGroup && 'Overdue, '}
            {deadlineLabel(due, now, zone, displayZone)}
          </span>
        </Inline>
      )}
      <TaskPanelMarks
        task={task}
        completion={completion}
        open={openPanel}
        linkNote
      />
      {workspace && <span className="min-w-0 truncate">{workspace}</span>}
    </Inline>
  );
}
