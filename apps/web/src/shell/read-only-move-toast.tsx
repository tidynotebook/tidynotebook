import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import {
  listReadOnlyFolders,
  removeReadOnlyFolder,
} from '@tidynotebook/api-client';
import { baseNameOf } from '../lib/note-name.ts';
import { folderWithCopiedMark } from '../lib/read-only-folders.ts';

const noticeMs = 8000;

/**
 * Removes the mark that the server copied to a folder, and answers whether none
 * is left. A person can set the mark of this folder in the meantime, and that
 * mark stays.
 */
async function removeCopiedMark(
  workspaceId: string,
  folder: string,
): Promise<boolean> {
  const path = { workspaceId };
  const { data } = await listReadOnlyFolders({ path });
  if (data === undefined) return false;
  const mark = data.folders.find((one) => one.path === folder);
  if (mark === undefined || mark.movedFrom === null) return true;
  const removed = await removeReadOnlyFolder({
    path,
    query: { path: folder },
  });
  return removed.data !== undefined;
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
  const [failed, setFailed] = useState(false);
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
  }, [folder, held, busy, failed]);

  if (folder === null) return null;
  const undo = async (): Promise<void> => {
    setBusy(true);
    const removed = await removeCopiedMark(workspaceId, folder).catch(
      () => false,
    );
    setBusy(false);
    if (removed) onDone();
    else setFailed(true);
  };
  const name = baseNameOf(folder);
  return (
    <Toast
      message={
        failed
          ? `The folder ${name} is still read-only for AI apps. Try again.`
          : `The new folder ${name} is read-only for AI apps too.`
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
        onClick={() => void undo()}
      >
        Undo
      </Button>
    </Toast>
  );
}
