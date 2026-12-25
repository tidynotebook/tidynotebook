import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import {
  addReadOnlyFolder,
  listReadOnlyFolders,
} from '@tidynotebook/api-client';
import { baseNameOf } from '../lib/note-name.ts';
import { marksToMove, type FolderMove } from '../lib/read-only-folders.ts';

/** The time to the next try without a connection. */
const retryMs = 30_000;

/**
 * Takes the marks of a moved folder from its old name to its new one.
 *
 * The server leaves the old mark when a file is still there, also in Trash.
 */
export function FolderMarkMove({
  workspaceId,
  folder,
  empty,
  accepted,
  onDone,
}: {
  readonly workspaceId: string;
  readonly folder: FolderMove;
  readonly empty: readonly FolderMove[];
  /** Whether the server has the notes of the folder at their new paths. */
  readonly accepted: boolean;
  readonly onDone: () => void;
}): ReactNode {
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const done = useRef(onDone);
  const wanted = useRef({ folder, empty });
  useEffect(() => {
    done.current = onDone;
    wanted.current = { folder, empty };
  });

  useEffect(() => {
    if (!accepted) return;
    let cancelled = false;
    const path = { workspaceId };
    /** Gives the folder that failed, or `undefined` when no answer came. */
    async function follow(): Promise<string | null | undefined> {
      const { data } = await listReadOnlyFolders({ path });
      if (data === undefined) return undefined;
      const marked = new Set(data.folders.map((mark) => mark.path));
      const { folder: moved, empty: free } = wanted.current;
      for (const { from, to } of marksToMove(data.folders, moved, free)) {
        const answer = await addReadOnlyFolder({
          path,
          body: { path: to, movedFrom: from },
        }).catch(() => null);
        if (answer?.data === undefined && !marked.has(to)) return to;
      }
      return null;
    }
    let timer: number | undefined;
    void follow()
      .catch(() => undefined)
      .then((result) => {
        if (cancelled) return;
        if (result === undefined)
          timer = window.setTimeout(() => setTries(tries + 1), retryMs);
        else if (result === null) done.current();
        else setFailed(result);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [workspaceId, accepted, tries]);

  if (failed === null) return null;
  return (
    <Toast
      message={`The folder ${baseNameOf(failed)} is not read-only for AI apps under its new name.`}
      onDismiss={onDone}
    >
      <Button
        variant="secondary"
        size="compact"
        onClick={() => {
          setFailed(null);
          setTries(tries + 1);
        }}
      >
        Try again
      </Button>
    </Toast>
  );
}
