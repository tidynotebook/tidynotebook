import type { ReactNode } from 'react';
import { Stack } from '@tidynotebook/ui';
import { makeTaskShortcut } from '../../lib/make-task-key.ts';
import { KeyHint } from '../../shell/key-hint.tsx';

/** What a note with no task of its own says below the field. */
export function NoteTasksHint(): ReactNode {
  return (
    <p className="text-secondary text-muted coarse:hidden">
      <KeyHint keys={makeTaskShortcut.keys} /> makes a task from the line with
      the cursor.
    </p>
  );
}

/** Keeps the place of the field and its hint, so nothing below them moves. */
export function NoteTasksLoading(): ReactNode {
  return (
    <Stack gap={2}>
      <div
        aria-hidden="true"
        className="h-control rounded-md bg-hover coarse:h-touch-target"
      />
      <NoteTasksHint />
    </Stack>
  );
}
