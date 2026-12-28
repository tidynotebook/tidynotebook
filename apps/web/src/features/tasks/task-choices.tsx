import type { Priority, TaskMember } from '@tidynotebook/core';
import type { TaskDirectoryMember } from '@tidynotebook/sync';
import {
  PriorityLabel,
  PriorityMark,
  Inline,
  Menu,
  PersonIcon,
  Button,
  Stack,
  Divider,
  TextField,
  ChoiceRow,
  Picker,
  taskControlClassName,
} from '@tidynotebook/ui';
import { useId, useRef, useState, type ReactNode } from 'react';
import { TaskAvatar } from './task-avatar.tsx';
import { assigneeWords, type Assignee } from './assignee-words.ts';
import { AssigneePicture } from './assignee-picture.tsx';
import { taskMemberName } from '../../lib/task-member-name.ts';
import { moveTaskChoiceFocus } from './task-choice-focus.ts';

export function AssigneeMemberRow({
  member,
  accountId,
  selected,
  choose,
}: {
  member: TaskMember & Pick<TaskDirectoryMember, 'colorSlot'>;
  accountId: string;
  selected: boolean;
  choose: (id: string) => void;
}) {
  const label = taskMemberName(member.name);
  return (
    <ChoiceRow
      item={{
        id: member.accountId,
        label: member.accountId === accountId ? label + ' (you)' : label,
        icon: <TaskAvatar name={label} slot={member.colorSlot} />,
        selected,
        onSelect: () => choose(member.accountId),
      }}
    />
  );
}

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

export function PriorityPicker({
  priority,
  choose,
}: {
  priority: Priority;
  choose: (value: Priority) => void;
}) {
  const [first] = useState(priority);
  const [isChanged, setChanged] = useState(false);
  if (!isChanged && priority !== first) setChanged(true);
  return (
    <Menu
      label={'Priority, P' + priority}
      tooltip="Priority"
      trigger="property"
      // The short name is narrower than a finger, so its target is on top.
      triggerClassName={taskControlClassName + ' z-10'}
      sheetTitle="Priority"
      items={([1, 2, 3, 4] as const).map((p) => ({
        id: String(p),
        label: 'P' + p,
        icon: <PriorityMark priority={p} />,
        selected: p === priority,
        onSelect: () => choose(p),
      }))}
    >
      <PriorityLabel priority={priority} builds={isChanged} />
    </Menu>
  );
}

export function AssigneePicker({
  setAssignee,
  ...person
}: Assignee & { setAssignee: (value: string) => void }) {
  const { assignee, members, accountId } = person;
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { value } = assigneeWords(person);
  const query = search.trim().toLowerCase();
  const matches = members.filter((member) =>
    member.name.toLowerCase().includes(query),
  );
  function close() {
    setOpen(false);
    anchor.current?.focus();
  }
  function choose(id: string) {
    setAssignee(id);
    close();
  }
  return (
    <>
      <Button
        ref={anchor}
        size="property"
        variant="ghost"
        className={taskControlClassName + ' text-strong!'}
        label={'Assignee, ' + value}
        icon={<AssigneePicture {...person} />}
        hideTextOnPhone
        ariaHasPopup="dialog"
        ariaControls={id}
        ariaExpanded={open}
        onClick={() => {
          setSearch('');
          setOpen(true);
        }}
      >
        {value}
      </Button>
      {open && (
        <Picker anchor={anchor} id={id} label="Assignee" onClose={close}>
          <Stack
            gap={1}
            pad={{ fine: 1, coarse: 0 }}
            onKeyDown={(event) =>
              moveTaskChoiceFocus(event, event.currentTarget)
            }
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
              {matches.map((member) => (
                <AssigneeMemberRow
                  key={member.accountId}
                  member={member}
                  accountId={accountId}
                  selected={member.accountId === assignee}
                  choose={choose}
                />
              ))}
              {'unassigned'.includes(query) && (
                <>
                  {matches.length > 0 && <Divider />}
                  <ChoiceRow
                    item={{
                      id: '',
                      label: 'Unassigned',
                      icon: <PersonIcon className="text-muted" />,
                      selected: !assignee,
                      onSelect: () => choose(''),
                    }}
                  />
                </>
              )}
            </Stack>
          </Stack>
        </Picker>
      )}
    </>
  );
}
