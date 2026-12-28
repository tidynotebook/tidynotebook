import {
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
  CloseIcon,
  IconButton,
  observeHorizontalScrollEdges,
  PanelLeftIcon,
  RowPriority,
  taskChipClassName,
  taskFormClassNames,
  taskRowActionsClassName,
  taskRowEndClassName,
} from '@tidynotebook/ui';
import { descriptionWords } from '../../lib/task-step-count.ts';
import { DescriptionField } from './description-field.tsx';
import { hasTaskFacts } from './has-task-facts.ts';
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
  /** Whether the row shows the workspace of the task. */
  readonly showsWorkspace?: boolean | undefined;
};

/** The place of the controls at the end of a row, so a name wraps the same. */
function RowEndSpace({
  hasPicture,
  hasLines,
}: {
  hasPicture: boolean;
  /** Whether the row has more lines than the name. */
  hasLines: boolean;
}) {
  return (
    <>
      {hasPicture && (
        <span className={taskRowEndClassName()}>
          <span className="size-5" />
        </span>
      )}
      <span className={taskRowActionsClassName()}>
        <span className="size-compact-control coarse:size-touch-target" />
      </span>
      <RowPriority isBelow={hasLines} />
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
  chips,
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
  chips: ReactNode;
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
          {showsDescription && <DescriptionField {...description} />}
        </div>
        <RowEndSpace
          hasPicture={!!task?.assigneeId && task.assigneeId !== accountId}
          hasLines={
            !task ||
            edited.showsWorkspace === true ||
            descriptionWords(task.description) !== '' ||
            hasTaskFacts(task)
          }
        />
      </div>
      <div ref={messagesRef} className={styles.messages}>
        {messages}
      </div>
      <div
        className={`${styles.line} ${showsDescription ? styles.lineBelowDescription : ''}`}
      >
        <div inert={isStill} className={styles.strip}>
          <div
            ref={observeHorizontalScrollEdges}
            role="group"
            aria-label="Task options"
            className={styles.chips}
            onFocus={({ target }) => {
              // A browser leaves a control that is partly in view where it is.
              if (target.matches(':focus-visible'))
                target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }}
          >
            {chips}
            {task && (
              <div className={styles.marks}>
                {!showsDescription && (
                  <Button
                    variant="ghost"
                    size="property"
                    className={taskChipClassName}
                    onClick={() => {
                      flushSync(() => showDescription(true));
                      description.field.current?.focus();
                    }}
                  >
                    Description
                  </Button>
                )}
                {openPanel && <TaskPanelMarks task={task} open={openPanel} />}
                {openPanel && edited.moreDetails && (
                  <Button
                    variant="ghost"
                    size="property"
                    icon={<PanelLeftIcon className="rotate-180" />}
                    onClick={(event) =>
                      openPanel(undefined, event.currentTarget)
                    }
                  >
                    More details
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        <div className={styles.buttons}>
          <IconButton
            glyph={<CloseIcon />}
            label="Cancel"
            tooltip="Cancel (Esc)"
            onClick={close}
          />
          <Button type="submit" className={styles.submit} disabled={!canSave}>
            {task ? 'Save' : 'Add task'}
          </Button>
        </div>
      </div>
    </Card>
  );
}
