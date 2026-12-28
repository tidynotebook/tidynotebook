import { PersonIcon, taskDetailIconClassName } from '@tidynotebook/ui';
import { assigneeWords, type Assignee } from './assignee-words.ts';
import { TaskAvatar } from './task-avatar.tsx';

/** The picture of the person who gets a task. */
export function AssigneePicture(person: Assignee) {
  const { name, slot } = assigneeWords(person);
  return name ? (
    <TaskAvatar name={name} slot={slot} compact />
  ) : (
    <PersonIcon className={taskDetailIconClassName} />
  );
}
