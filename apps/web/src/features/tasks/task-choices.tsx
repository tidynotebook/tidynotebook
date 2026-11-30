import type { Priority, TaskMember } from '@notesapp/core';
import { FlagIcon, Inline, Menu, PersonIcon } from '@notesapp/ui';
import type { ReactNode } from 'react';

export function TaskFieldRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Inline gap={2} align="start" padY={1}>
      <span className="w-20 shrink-0 text-secondary text-muted">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </Inline>
  );
}

export function TaskChoices({
  priority,
  assignee,
  members,
  accountId,
  row,
  setPriority,
  setAssignee,
}: {
  priority: Priority;
  assignee: string | null;
  members: readonly TaskMember[];
  accountId: string;
  row?: boolean;
  setPriority: (value: Priority) => void;
  setAssignee: (value: string) => void;
}) {
  const person = (id: string, name: string) =>
    id === accountId ? name + ' (you)' : name;
  const current = members.find((member) => member.accountId === assignee);
  const priorityMenu = (
    <Menu
      label="Priority"
      icon={<FlagIcon />}
      trigger="value"
      items={([1, 2, 3, 4] as const).map((p) => ({
        id: String(p),
        label: 'P' + p,
        selected: p === priority,
        onSelect: () => setPriority(p),
      }))}
    >
      P{priority}
    </Menu>
  );
  const people = [{ accountId: '', name: 'Unassigned' }, ...members];
  const assigneeMenu = (
    <Menu
      label="Assignee"
      icon={<PersonIcon />}
      trigger="value"
      items={people.map((member) => ({
        id: member.accountId || 'unassigned',
        label: person(member.accountId, member.name),
        selected: member.accountId === (assignee ?? ''),
        onSelect: () => setAssignee(member.accountId),
      }))}
    >
      {current
        ? person(current.accountId, current.name)
        : assignee
          ? 'Assigned member'
          : 'Unassigned'}
    </Menu>
  );
  return row ? (
    <>
      <TaskFieldRow label="Priority">{priorityMenu}</TaskFieldRow>
      <TaskFieldRow label="Assignee">{assigneeMenu}</TaskFieldRow>
    </>
  ) : (
    <>
      {priorityMenu}
      {assigneeMenu}
    </>
  );
}
