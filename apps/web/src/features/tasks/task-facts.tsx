import type { MouseEvent, MouseEventHandler, ReactNode } from 'react';
import { Link } from 'react-router';
import {
  BellIcon,
  CalendarIcon,
  CheckIcon,
  FileTextIcon,
  Inline,
  LinkIcon,
  PriorityLabel,
  RepeatIcon,
  taskBoxClassName,
  taskCheckTargetClassName,
  taskControlSurface,
  taskBellIconClassName,
  taskDetailIconClassName,
  taskFactsClassName,
  taskMarkClassName,
  taskPickedDotClassName,
} from '@tidynotebook/ui';
import type { Task, TaskCompletion } from '@tidynotebook/core';
import { stepCountOf } from '../../lib/task-step-count.ts';
import { NoteSourceName } from './note-source-name.tsx';
import { sourceNote } from './note-source.ts';
import { sourceAddress, sourceHost } from './source-link.ts';
import {
  deadlineLabel,
  openDeadline,
  type DeadlinePlace,
} from './date-labels.ts';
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
  inForm = false,
  children,
}: {
  field: TaskPanelField;
  label: string;
  /** Whether the mark shows a surface, beside the controls of the form. */
  inForm?: boolean | undefined;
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
      className={
        taskMarkClassName() +
        (inForm ? ` ${taskControlSurface} text-muted!` : '')
      }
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
  inForm,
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
  inForm?: boolean;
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
          inForm={inForm}
          label={`${steps.done} of ${steps.total} steps done`}
        >
          <CheckIcon className={taskDetailIconClassName} />
          {steps.done}/{steps.total}
        </PanelMark>
      )}
      {!!task.reminders.length && (
        <PanelMark
          field="reminders"
          open={open}
          inForm={inForm}
          label={
            task.reminders.length === 1
              ? '1 reminder'
              : String(task.reminders.length) + ' reminders'
          }
        >
          <BellIcon className={taskBellIconClassName} />
          {task.reminders.length}
        </PanelMark>
      )}
      {task.repeat && (
        <PanelMark
          field="repeat"
          open={open}
          inForm={inForm}
          label={'Repeat, ' + repeatLabel(task.repeat)}
        >
          <RepeatIcon className={taskDetailIconClassName} />
          {repeatLabel(task.repeat)}
        </PanelMark>
      )}
      {note && linkNote && (
        <Link
          to={note.path}
          className={taskMarkClassName() + ' min-w-0'}
          data-tooltip="Open the note"
        >
          <FileTextIcon className={taskDetailIconClassName} />
          <NoteSourceName note={note} />
        </Link>
      )}
      {source && !(note && linkNote) && (
        <PanelMark
          field="source"
          open={open}
          inForm={inForm}
          label={note ? 'Source, a note' : 'Source, ' + sourceHost(source)}
        >
          {note ? (
            <>
              <FileTextIcon className={taskDetailIconClassName} />
              <NoteSourceName note={note} />
            </>
          ) : (
            <>
              <LinkIcon className={taskDetailIconClassName} />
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
  workspace,
  completion,
  openPanel,
  ...place
}: DeadlinePlace & {
  openPanel?:
    ((field: TaskPanelField, opener: HTMLElement) => void) | undefined;
  task: Task;
  workspace?: string | undefined;
  completion?: TaskCompletion | undefined;
}) {
  const due = completion ? completion.due : task.due;
  const deadline =
    due &&
    (completion
      ? {
          words: deadlineLabel(due, place.now, place.zone, place.displayZone),
          tone: undefined,
        }
      : openDeadline(due, place));
  return (
    <Inline gapX={4} gapY={2} wrap className={taskFactsClassName}>
      {task.priority !== 4 && (
        <span>
          <span className="sr-only">Priority </span>
          <PriorityLabel priority={task.priority} isDone={!!completion} />
        </span>
      )}
      {deadline && (
        <Inline as="span" gap={1} className={deadline.tone}>
          <CalendarIcon className={taskDetailIconClassName} />
          {deadline.words}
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
