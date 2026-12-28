import type { Priority, TaskDue } from '@tidynotebook/core';
import {
  Button,
  CalendarIcon,
  PersonIcon,
  PriorityLabel,
  taskChipClassName,
  WorkspaceIcon,
} from '@tidynotebook/ui';
import { assigneeWords, type Assignee } from './assignee-words.ts';
import { deadlineLabel } from './date-labels.ts';
import { TaskAvatar } from './task-avatar.tsx';

/** The picture of the person who gets a task. */
export function AssigneePicture(person: Assignee) {
  const { name, slot } = assigneeWords(person);
  return name ? (
    <TaskAvatar name={name} slot={slot} compact />
  ) : (
    <PersonIcon className="text-muted" />
  );
}

/** The options of a new task or of a saved one, while the editor loads. */
export type StillOptions = Assignee & {
  readonly due: TaskDue | null;
  readonly now: number;
  readonly zone: string;
  readonly displayZone: string;
  readonly priority: Priority;
  readonly workspaceName?: string | undefined;
};

/** The options with no work, in the place that the full editor gives them. */
export function StillChips({
  due,
  now,
  zone,
  displayZone,
  priority,
  workspaceName,
  ...person
}: StillOptions) {
  const { value } = assigneeWords(person);
  const chip = {
    variant: 'ghost',
    size: 'property',
    className: taskChipClassName,
  } as const;
  return (
    <>
      <Button
        {...chip}
        icon={<CalendarIcon />}
        className={taskChipClassName + (due ? '' : ' text-muted!')}
      >
        {due ? deadlineLabel(due, now, zone, displayZone, true) : 'Deadline'}
      </Button>
      <Button {...chip}>
        <PriorityLabel priority={priority} />
      </Button>
      <Button
        {...chip}
        label={value}
        icon={<AssigneePicture {...person} />}
        hideTextOnPhone
      >
        {value}
      </Button>
      {workspaceName && (
        <Button {...chip} icon={<WorkspaceIcon />}>
          {workspaceName}
        </Button>
      )}
    </>
  );
}
