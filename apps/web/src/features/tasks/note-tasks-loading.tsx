import type { ReactNode } from 'react';
import { Stack } from '@tidynotebook/ui';
import { makeTaskShortcut } from '../../lib/make-task-key.ts';
import { KeyHint } from '../../shell/key-hint.tsx';

/**
 * What a note with no task of its own says below the field. While the tasks
 * load it holds its place and shows no words.
 */
export function NoteTasksHint({
  loading = false,
}: {
  readonly loading?: boolean;
}): ReactNode {
  return (
    <p
      className={`text-secondary text-muted coarse:hidden ${loading ? 'invisible' : ''}`}
    >
      <KeyHint keys={makeTaskShortcut.keys} /> makes a task from the line with
      the cursor.
    </p>
  );
}

/** What a person who can only read sees in a note with no task. */
export function NoTasks({
  loading = false,
}: {
  readonly loading?: boolean;
}): ReactNode {
  return (
    <p className={`text-secondary text-muted ${loading ? 'invisible' : ''}`}>
      This note has no tasks.
    </p>
  );
}

/** Keeps the place of the content, so nothing below it moves. */
export function NoteTasksLoading({
  readOnly,
}: {
  readonly readOnly: boolean;
}): ReactNode {
  if (readOnly) return <NoTasks loading />;
  return (
    <Stack gap={2}>
      <div
        aria-hidden="true"
        className="h-control rounded-md bg-hover coarse:h-touch-target"
      />
      <NoteTasksHint loading />
    </Stack>
  );
}
