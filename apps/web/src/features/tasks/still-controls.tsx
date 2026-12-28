import type { Priority, TaskDue } from '@tidynotebook/core';
import {
  Button,
  CalendarIcon,
  PriorityLabel,
  taskControlClassName,
  taskControlWordsClassName,
  taskDetailIconClassName,
  WorkspaceIcon,
} from '@tidynotebook/ui';
import { AssigneePicture } from './assignee-picture.tsx';
import { assigneeWords, type Assignee } from './assignee-words.ts';
import { openDeadline, type DeadlinePlace } from './date-labels.ts';

import type { TaskControls } from './task-form.tsx';

/** The options of a new task or of a saved one, while the editor loads. */
export type StillOptions = Assignee &
  DeadlinePlace & {
    readonly due: TaskDue | null;
    readonly priority: Priority;
    readonly workspaceName?: string | undefined;
  };

/** The options with no work, in the place that the full editor gives them. */
export function stillControls({
  due,
  priority,
  workspaceName,
  assignee,
  members,
  accountId,
  ...place
}: StillOptions): TaskControls {
  const person = { assignee, members, accountId };
  const { value } = assigneeWords(person);
  const deadline = due && openDeadline(due, place);
  const still = (tone = 'text-muted!') =>
    ({
      variant: 'ghost',
      size: 'property',
      className: `${taskControlClassName} ${tone}`,
    }) as const;
  return {
    date: (
      <Button
        {...still(deadline?.tone)}
        icon={<CalendarIcon className={taskDetailIconClassName} />}
      >
        <span className={taskControlWordsClassName}>
          {deadline?.words ?? 'Deadline'}
        </span>
      </Button>
    ),
    priority: (
      <Button {...still()}>
        <PriorityLabel priority={priority} />
      </Button>
    ),
    person: (
      <Button
        {...still()}
        label={value}
        icon={<AssigneePicture {...person} />}
        hideTextOnPhone
      >
        {value}
      </Button>
    ),
    workspace: workspaceName && (
      <Button
        {...still()}
        icon={<WorkspaceIcon className={taskDetailIconClassName} />}
      >
        {workspaceName}
      </Button>
    ),
  };
}
