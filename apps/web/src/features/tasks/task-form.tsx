import {
  Fragment,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import type { Task } from '@tidynotebook/core';
import {
  Button,
  Card,
  Inline,
  PanelLeftIcon,
  taskControlClassName,
  taskDetailIconClassName,
  taskFormClassNames,
  taskRowActionsClassName,
  taskRowEndClassName,
} from '@tidynotebook/ui';
import { DescriptionField } from './description-field.tsx';
import { TaskCheck, TaskPanelMarks } from './task-facts.tsx';
import type { TaskPanelField } from './task-panel-field.ts';

/** The task whose row the form replaces. */
type Edited = {
  readonly task: Task;
  readonly complete: (() => void) | undefined;
  /** Shows a field of the task, or the whole side panel, to the person. */
  readonly openPanel?:
    | ((field: TaskPanelField | undefined, opener: HTMLElement) => void)
    | undefined;
  /** Whether the form offers More details: the panel is hidden or a sheet. */
  readonly moreDetails?: boolean | undefined;
  /** The name of the workspace, when the row shows it. */
  readonly workspace?: string | undefined;
};

/** The details of a task that the form can change. */
export type TaskControls = {
  readonly date: ReactNode;
  readonly priority: ReactNode;
  readonly person: ReactNode;
  readonly workspace?: ReactNode;
};

/**
 * The details of the row in their order, and after them the ones that the row
 * does not show. The order stays while the form is open, so a choice moves no
 * other detail.
 */
function Details({
  controls: { date, priority, person, workspace },
  edited,
}: {
  controls: TaskControls;
  edited: Edited | undefined;
}) {
  const [start] = useState(edited?.task);
  if (!edited)
    return (
      <>
        {date}
        {priority}
        {person}
        {workspace}
      </>
    );
  const shown = [
    start?.priority === 4 ? null : priority,
    start?.due ? date : null,
  ];
  const added = [
    start?.due ? null : date,
    start?.priority === 4 ? priority : null,
    <div key="person" className={taskFormClassNames.lastFact}>
      {person}
    </div>,
  ];
  return (
    <>
      {shown.map((control, index) => (
        <Fragment key={index}>{control}</Fragment>
      ))}
      {edited.openPanel && (
        <TaskPanelMarks task={edited.task} open={edited.openPanel} inForm />
      )}
      {edited.workspace && (
        <span className="min-w-0 truncate">{edited.workspace}</span>
      )}
      {added.map((control, index) => (
        <Fragment key={index}>{control}</Fragment>
      ))}
    </>
  );
}

/**
 * The form of a new task and of a saved one. The name and the description
 * have the place, the size and the width of the ones in a row, so the start
 * and the end of an edit move no text.
 */
export function TaskForm({
  edited,
  accountId,
  name,
  description,
  messages,
  messagesRef,
  controls,
  isStill = false,
  canSave,
  close,
  ...form
}: Omit<ComponentPropsWithRef<'form'>, 'children' | 'className' | 'name'> & {
  edited: Edited | undefined;
  accountId: string;
  name: ReactNode;
  description: {
    field: RefObject<HTMLTextAreaElement | null>;
    value: string;
    readOnly?: boolean;
    change: (value: string) => void;
  };
  messages?: ReactNode;
  messagesRef?: RefObject<HTMLDivElement | null>;
  controls: TaskControls;
  /** Whether the options take no input now. */
  isStill?: boolean;
  canSave: boolean;
  close: () => void;
}) {
  const task = edited?.task;
  const [showsDescription, showDescription] = useState(
    !task || description.value !== '',
  );
  // An emptied field stays, so the caret and the rows below keep their place.
  if (!showsDescription && description.value !== '') showDescription(true);
  const styles = taskFormClassNames;
  const openPanel = edited?.openPanel;
  const isOfOther = !!task?.assigneeId && task.assigneeId !== accountId;
  return (
    <Card
      as="form"
      id={task ? undefined : 'task-line'}
      aria-label={task ? 'Edit task' : 'New task'}
      {...form}
      className={`${styles.card} ${task ? styles.edit : styles.add}`}
      onFocus={({ currentTarget, target }) => {
        if (
          target instanceof HTMLTextAreaElement &&
          currentTarget.contains(target)
        )
          currentTarget.setAttribute('data-text-focus', '');
      }}
      onBlur={({ currentTarget, target }) => {
        if (target instanceof HTMLTextAreaElement)
          currentTarget.removeAttribute('data-text-focus');
      }}
    >
      <div className={`${styles.words} ${task ? styles.editWords : ''}`}>
        <span className={styles.check}>
          {task ? (
            <TaskCheck
              task={task}
              completed={false}
              disabled={!edited.complete}
              change={() => edited.complete?.()}
            />
          ) : (
            <span aria-hidden="true" className={styles.newBox} />
          )}
        </span>
        <div className={styles.fields}>
          {name}
          {showsDescription && (
            <div className={styles.description}>
              <DescriptionField {...description} />
            </div>
          )}
        </div>
        {/* The controls at the end of a row, so a name wraps the same. */}
        {isOfOther && (
          <span className={`${styles.rowEnd} ${taskRowEndClassName()}`}>
            <span className="size-5" />
          </span>
        )}
        <span className={`${styles.rowEnd} ${taskRowActionsClassName()}`}>
          <span className="size-compact-control coarse:size-touch-target" />
        </span>
      </div>
      <div ref={messagesRef} className={styles.messages}>
        {messages}
      </div>
      <div className={styles.foot}>
        <div inert={isStill} className={styles.facts}>
          <div
            role="group"
            aria-label="Task options"
            className={`${styles.factList} ${isOfOther ? styles.factListOfOther : ''}`}
          >
            <Details controls={controls} edited={edited} />
          </div>
        </div>
        <div className={styles.rest}>
          <div className={styles.more}>
            {!showsDescription && (
              <Button
                variant="ghost"
                size="property"
                className={`${taskControlClassName} text-strong!`}
                onClick={() => {
                  flushSync(() => showDescription(true));
                  description.field.current?.focus();
                }}
              >
                Description
              </Button>
            )}
            {openPanel && edited.moreDetails && (
              <Button
                variant="ghost"
                size="property"
                className={`${taskControlClassName} text-strong!`}
                icon={
                  <PanelLeftIcon
                    className={taskDetailIconClassName + ' rotate-180'}
                  />
                }
                onClick={(event) => openPanel(undefined, event.currentTarget)}
              >
                More details
              </Button>
            )}
          </div>
          <Inline gap={2} justify="end" className={styles.buttons}>
            <Button variant="ghost" className={styles.button} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" className={styles.button} disabled={!canSave}>
              {task ? 'Save' : 'Add task'}
            </Button>
          </Inline>
        </div>
      </div>
    </Card>
  );
}
