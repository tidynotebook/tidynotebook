import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import {
  Button,
  EmptyState,
  FileTextIcon,
  Inline,
  Notice,
} from '@tidynotebook/ui';
import { useWorkspace } from '../../app/workspace.ts';
import { hasOnlyWelcomeNote } from '../../lib/first-note.ts';
import { useFiles } from '../../shell/files-context.ts';
import { useCreateNote } from './new-note.tsx';

export function FirstNoteInvitation({
  workspaceId,
  accountId,
  store,
  onDismiss,
  children,
}: {
  readonly workspaceId: string;
  readonly accountId: string;
  readonly store: LocalStore;
  readonly onDismiss: () => void;
  readonly children: ReactNode;
}): ReactNode {
  const { state } = useWorkspace();
  const files = useFiles();
  const key = `notesapp.first-note-dismissed:${accountId}:${workspaceId}`;
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(key) !== null;
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (dismissed) return;
    const onStorage = (event: StorageEvent): void => {
      if (event.key === key && event.newValue !== null) setDismissed(true);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key, dismissed]);
  const dismiss = useCallback((): void => {
    setDismissed(true);
    try {
      localStorage.setItem(key, 'true');
    } catch {
      // The invitation stays dismissed while this page is open.
    }
  }, [key]);
  const creationFinished = useCallback(
    (message: string | null): void => {
      if (message === null) dismiss();
    },
    [dismiss],
  );
  const note = useCreateNote(store, accountId, workspaceId, creationFinished);
  const personal =
    state.status === 'ready' &&
    state.workspaces.some(
      (workspace) =>
        workspace.workspaceId === workspaceId && workspace.personal,
    );
  if (
    dismissed ||
    !personal ||
    files.loading ||
    files.listUnavailable ||
    files.limitNotice !== null ||
    !hasOnlyWelcomeNote(files.notes)
  )
    return children;

  return (
    <EmptyState
      icon={<FileTextIcon size={20} />}
      title="Write your first note"
      action={
        <>
          <Inline gap={2} align="center" justify="center" wrap>
            <Button onClick={() => note.create()}>New note</Button>
            <Button
              variant="ghost"
              onClick={() => {
                dismiss();
                onDismiss();
              }}
            >
              Dismiss
            </Button>
          </Inline>
          {note.error === null ? null : (
            <Notice tone="problem" message={note.error} />
          )}
        </>
      }
    />
  );
}
