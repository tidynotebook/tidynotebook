import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  PresenceAvatar,
  PresenceAvatarStack,
  ListRow,
  Notice,
  Popover,
  noteNoticeColumn,
  noticeStack,
  Inset,
  Stack,
} from '@tidynotebook/ui';
import { workspacePresenceColor } from '@tidynotebook/core';
import { initialOf } from '../../lib/initial.ts';

import type { Person } from './use-live-note.ts';

export function NotePresence({
  people,
}: {
  readonly people: readonly Person[];
}): ReactNode {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const [desktop, setDesktop] = useState(
    () => window.matchMedia('(min-width: 64rem)').matches,
  );
  useEffect(() => {
    const media = window.matchMedia('(min-width: 64rem)');
    const change = (): void => setDesktop(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  if (people.length === 0) return null;
  const label = people.map((person) => person.name).join(', ');
  const close = (): void => {
    setOpen(false);
    anchor.current?.focus();
  };
  const list = (
    <Stack role="list">
      {people.map((person) => {
        const mode = person.mode === 'viewing' ? 'Viewing' : 'Editing';
        return (
          <ListRow
            key={person.accountId}
            density="menu"
            label={person.name}
            help={person.idle ? `${mode} · Idle` : mode}
            leading={
              <PresenceAvatar
                slot={person.slot}
                idle={person.idle}
                color={workspacePresenceColor(person.slot)}
              >
                {initialOf(person.name)}
              </PresenceAvatar>
            }
          />
        );
      })}
    </Stack>
  );
  return (
    <>
      <Button
        variant="ghost"
        size="compact"
        compact
        iconSize="stack"
        buttonRef={anchor}
        ariaHasPopup="dialog"
        ariaExpanded={open}
        label={`People in this note: ${label}`}
        tooltip="People in this note"
        onClick={() => setOpen(!open)}
        icon={
          <PresenceAvatarStack
            people={people.map((person) => ({
              id: person.accountId,
              initial: initialOf(person.name),
              slot: person.slot,
              color: workspacePresenceColor(person.slot),
              idle: person.idle,
            }))}
          />
        }
      />
      {open && desktop ? (
        <Popover
          id="note-presence"
          anchor={anchor}
          align="end"
          label="People in this note"
          onClose={close}
        >
          {list}
        </Popover>
      ) : (
        <Dialog
          open={open}
          onClose={close}
          titleId="note-presence"
          title="People in this note"
        >
          <DialogBody>{list}</DialogBody>
        </Dialog>
      )}
    </>
  );
}

export function ViewerNotice(): ReactNode {
  return (
    <Inset
      padY={{ fine: 0, coarse: 2 }}
      className={`shrink-0 ${noteNoticeColumn}`}
      data-viewer-notice=""
    >
      <div className={noticeStack}>
        <Notice message="View only. You can read this note and its history." />
      </div>
    </Inset>
  );
}

/**
 * The notice takes the place of the format toolbar while a check runs. The
 * short words of a phone stay on one line, so both rows have one height and
 * the text below does not move.
 */
export function UpdatingNotice(): ReactNode {
  return (
    <Inset
      padY={{ fine: 0, coarse: 1 }}
      className={`shrink-0 ${noteNoticeColumn}`}
      data-updating-notice=""
    >
      <div className={noticeStack}>
        <Notice
          message={
            <>
              <span className="max-md:hidden">
                Updating from the server. You can edit when this note is
                current.
              </span>
              <span className="md:hidden">You can edit after the update.</span>
            </>
          }
        />
      </div>
    </Inset>
  );
}
