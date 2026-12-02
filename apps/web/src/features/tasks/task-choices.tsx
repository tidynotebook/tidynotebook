import {
  workspacePresenceColor,
  type Priority,
  type TaskMember,
} from '@notesapp/core';
import type { TaskDirectoryMember } from '@notesapp/sync';
import {
  PriorityMark,
  Inline,
  Menu,
  PersonIcon,
  Button,
  Stack,
  Divider,
  PresenceAvatar,
  TextField,
  ChoiceRow,
  Picker,
} from '@notesapp/ui';
import { useId, useRef, useState, type ReactNode } from 'react';
import { initialOf } from '../../lib/initial.ts';
import { taskMemberName } from '../../lib/task-member-name.ts';

export function TaskFieldRow({
  label,
  children,
}: {
  label?: string | undefined;
  children: ReactNode;
}) {
  return (
    <Inline
      gap={1}
      padY={1}
      className="border-b border-edge-subtle last:border-b-0"
    >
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
  members: readonly (TaskMember & Pick<TaskDirectoryMember, 'colorSlot'>)[];
  accountId: string;
  row?: boolean;
  setPriority: (value: Priority) => void;
  setAssignee: (value: string) => void;
}) {
  const priorityMenu = (
    <Menu
      label={row || priority === 4 ? 'Priority' : 'Priority, P' + priority}
      icon={<PriorityMark priority={priority} />}
      trigger={row ? 'field' : 'property'}
      align="start"
      sheetTitle="Priority"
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
  const assigneeMenu = (
    <AssigneePicker
      assignee={assignee}
      members={members}
      accountId={accountId}
      row={row}
      setAssignee={setAssignee}
    />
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

function AssigneePicker({
  assignee,
  members,
  accountId,
  row,
  setAssignee,
}: {
  assignee: string | null;
  members: readonly (TaskMember & Pick<TaskDirectoryMember, 'colorSlot'>)[];
  accountId: string;
  row: boolean | undefined;
  setAssignee: (value: string) => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const current = members.find((member) => member.accountId === assignee);
  const name = current && taskMemberName(current.name);
  const value =
    assignee === accountId
      ? 'Me'
      : (name ?? (assignee ? 'Assigned member' : 'Unassigned'));
  const query = search.trim().toLowerCase();
  const matches = members.filter((member) =>
    member.name.toLowerCase().includes(query),
  );
  function close() {
    setOpen(false);
    anchor.current?.focus();
  }
  function option(memberId: string, label: string, icon: ReactNode) {
    const selected = memberId === (assignee ?? '');
    return (
      <ChoiceRow
        key={memberId}
        item={{
          id: memberId,
          label,
          icon,
          selected,
          onSelect: () => {
            setAssignee(memberId);
            close();
          },
        }}
      />
    );
  }
  return (
    <>
      <Button
        ref={anchor}
        size={row ? 'field' : 'property'}
        variant="ghost"
        truncateLabel
        label={'Assignee, ' + value}
        title={row ? value : undefined}
        icon={
          name ? (
            <TaskAvatar name={name} slot={current?.colorSlot} compact />
          ) : (
            <PersonIcon className="text-muted" />
          )
        }
        ariaHasPopup="dialog"
        ariaControls={id}
        ariaExpanded={open}
        onClick={() => {
          setSearch('');
          setOpen(true);
        }}
      >
        <span className={assignee ? undefined : 'text-muted'}>{value}</span>
      </Button>
      {open && (
        <Picker anchor={anchor} id={id} label="Assignee" onClose={close}>
          <Stack
            gap={1}
            pad={1}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
              const rows = Array.from(
                event.currentTarget.querySelectorAll('button'),
              );
              if (!rows.length) return;
              event.preventDefault();
              const index = rows.findIndex((item) => item === event.target);
              const next =
                event.key === 'ArrowDown'
                  ? index + 1
                  : (index < 0 ? 0 : index) - 1;
              rows[(next + rows.length) % rows.length]?.focus();
            }}
          >
            <TextField
              id={id + '-search'}
              label="Search members"
              placeholder="Search members"
              hideLabel
              inputType="search"
              value={search}
              onChange={setSearch}
            />
            <Stack role="menu" aria-label="Members" gap={0}>
              {matches.map((member) => {
                const label = taskMemberName(member.name);
                return option(
                  member.accountId,
                  member.accountId === accountId ? label + ' (you)' : label,
                  <TaskAvatar name={label} slot={member.colorSlot} />,
                );
              })}
              {'unassigned'.includes(query) && (
                <>
                  {matches.length > 0 && <Divider />}
                  {option(
                    '',
                    'Unassigned',
                    <PersonIcon className="text-muted" />,
                  )}
                </>
              )}
            </Stack>
          </Stack>
        </Picker>
      )}
    </>
  );
}

export function TaskAvatar({
  name,
  slot = 0,
  compact = false,
}: {
  readonly name: string;
  readonly slot?: number | undefined;
  readonly compact?: boolean;
}) {
  return (
    <PresenceAvatar
      slot={slot}
      color={workspacePresenceColor(slot)}
      compact={compact}
    >
      {initialOf(name)}
    </PresenceAvatar>
  );
}
