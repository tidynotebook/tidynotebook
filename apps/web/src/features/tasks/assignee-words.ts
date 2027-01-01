import type { TaskMember } from '@tidynotebook/core';
import type { TaskDirectoryMember } from '@tidynotebook/sync';
import { taskMemberName } from '../../lib/task-member-name.ts';

export type Assignee = {
  readonly assignee: string | null;
  readonly members: readonly (TaskMember &
    Pick<TaskDirectoryMember, 'colorSlot'>)[];
  readonly accountId: string;
};

/** The words for the person who gets a task, and what their picture needs. */
export function assigneeWords({ assignee, members, accountId }: Assignee) {
  const current = members.find((member) => member.accountId === assignee);
  const name = current && taskMemberName(current.name);
  return {
    value:
      assignee === accountId
        ? 'Me'
        : (name ?? (assignee ? 'Assigned member' : 'Unassigned')),
    name,
    slot: current?.colorSlot,
  };
}
