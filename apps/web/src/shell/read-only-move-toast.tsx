import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import {
  listReadOnlyFolders,
  removeReadOnlyFolder,
} from '@tidynotebook/api-client';
import { baseNameOf } from '../lib/note-name.ts';
import { folderWithCopiedMark } from '../lib/read-only-folders.ts';

const noticeMs = 8000;

/** `kept` for a mark that a person set in the meantime, which stays. */
type Undone = 'removed' | 'kept' | 'failed';

/** Removes the mark that the server copied to a folder. */
async function removeCopiedMark(
  workspaceId: string,
  folder: string,
): Promise<Undone> {
  const path = { workspaceId };
  const { data } = await listReadOnlyFolders({ path });
  if (data === undefined) return 'failed';
  const mark = data.folders.find((one) => one.path === folder);
  if (mark === undefined) return 'removed';
  if (mark.movedFrom === null) return 'kept';
  const removed = await removeReadOnlyFolder({
    path,
    query: { path: folder },
  });
  return removed.data === undefined ? 'failed' : 'removed';
}

/** Says that a new folder took the mark of a read-only folder. */
export function ReadOnlyMoveToast({
  workspaceId,
  newFolders,
  accepted,
  onDone,
}: {
  readonly workspaceId: string;
  readonly newFolders: readonly string[];
  readonly accepted: boolean;
  readonly onDone: () => void;
}): ReactNode {
  const [folder, setFolder] = useState<string | null>(null);
  const [undone, setUndone] = useState<Undone | null>(null);
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  const sought = useRef(newFolders);
  useEffect(() => {
    done.current = onDone;
    sought.current = newFolders;
  });

  useEffect(() => {
    if (!accepted) return;
    let cancelled = false;
    void listReadOnlyFolders({ path: { workspaceId } })
      .then(({ data }) =>
        folderWithCopiedMark(data?.folders ?? [], sought.current),
      )
      // Settings lists the mark too, so a lost message hides nothing.
      .catch(() => null)
      .then((found) => {
        if (cancelled) return;
        if (found === null) done.current();
        else setFolder(found);
      });
    return () => {
      cancelled = true;
    };
  }, [accepted, workspaceId]);

  useEffect(() => {
    if (folder === null || held || busy) return;
    const timer = window.setTimeout(() => done.current(), noticeMs);
    return () => window.clearTimeout(timer);
  }, [folder, held, busy, undone]);

  if (folder === null) return null;
  const undo = async (): Promise<void> => {
    setBusy(true);
    const answer = await removeCopiedMark(workspaceId, folder).catch(
      (): Undone => 'failed',
    );
    setBusy(false);
    if (answer === 'removed') onDone();
    else setUndone(answer);
  };
  const name = baseNameOf(folder);
  return (
    <Toast
      message={
        undone === null
          ? `The new folder ${name} is read-only for AI apps too.`
          : undone === 'kept'
            ? `A person made the folder ${name} read-only for AI apps, so it stays read-only.`
            : `The folder ${name} is still read-only for AI apps. Try again.`
      }
      onDismiss={onDone}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onPointerEnter={(event) => setHeld(event.pointerType !== 'touch')}
      onPointerLeave={() => setHeld(false)}
    >
      <Button
        variant="secondary"
        size="compact"
        disabled={busy}
        onClick={() => (undone === 'kept' ? onDone() : void undo())}
      >
        {undone === 'kept' ? 'Done' : 'Undo'}
      </Button>
    </Toast>
  );
}
