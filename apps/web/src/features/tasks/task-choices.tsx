import type { Priority, TaskMember } from '@notesapp/core';
import {
  fieldValueClassName,
  PriorityMark,
  Inline,
  Menu,
  PersonIcon,
  Button,
  Stack,
  TextField,
  CheckIcon,
} from '@notesapp/ui';
import { useId, useRef, useState, type ReactNode } from 'react';
import { TaskPicker } from './picker.tsx';

export function TaskFieldRow({
  label,
  children,
  top = false,
}: {
  label: string;
  children: ReactNode;
  top?: boolean;
}) {
  return (
    <Inline gap={2} align={top ? 'start' : 'center'} padY={1}>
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
      icon={<PriorityMark priority={priority} />}
      trigger={row ? 'field' : 'chip'}
      items={([1, 2, 3, 4] as const).map((p) => ({
        id: String(p),
        label: 'P' + p,
        icon: <PriorityMark priority={p} />,
        selected: p === priority,
        onSelect: () => setPriority(p),
      }))}
    >
      {!row && priority === 4 ? (
        <span className="text-muted">Priority</span>
      ) : (
        'P' + priority
      )}
    </Menu>
  );
  const people = [{ accountId: '', name: 'Unassigned' }, ...members];
  const anchor = useRef<HTMLButtonElement>(null),
    id = useId();
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState('');
  function close() {
    setOpen(false);
    anchor.current?.focus();
  }
  const assigneeMenu = (
    <>
      <Button
        ref={anchor}
        size="compact"
        label="Assignee"
        variant={row ? 'ghost' : 'secondary'}
        className={row ? fieldValueClassName : ''}
        icon={<PersonIcon />}
        ariaHasPopup="dialog"
        ariaControls={id}
        ariaExpanded={open}
        onClick={() => {
          setSearch('');
          setOpen(true);
        }}
      >
        {current
          ? person(current.accountId, current.name)
          : assignee
            ? 'Assigned member'
            : 'Unassigned'}
      </Button>
      {open && (
        <TaskPicker anchor={anchor} id={id} label="Assignee" onClose={close}>
          <Stack gap={1} pad={2}>
            <TextField
              id={id + '-search'}
              label="Search members"
              value={search}
              onChange={setSearch}
            />
            {people
              .filter((member) =>
                member.name.toLowerCase().includes(search.trim().toLowerCase()),
              )
              .map((member) => (
                <Button
                  key={member.accountId}
                  size="compact"
                  variant="ghost"
                  className="justify-start!"
                  ariaPressed={member.accountId === (assignee ?? '')}
                  onClick={() => {
                    setAssignee(member.accountId);
                    close();
                  }}
                >
                  {person(member.accountId, member.name)}{' '}
                  {member.accountId === (assignee ?? '') && <CheckIcon />}
                </Button>
              ))}
          </Stack>
        </TaskPicker>
      )}
    </>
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
