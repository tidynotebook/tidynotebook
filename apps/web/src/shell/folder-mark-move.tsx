import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import {
  addReadOnlyFolder,
  listReadOnlyFolders,
} from '@tidynotebook/api-client';
import { baseNameOf } from '../lib/note-name.ts';
import type { FolderMove } from '../lib/read-only-folders.ts';

/** The time to the next try without a connection. */
const retryMs = 30_000;

/** Takes the marks of folders without a note to their new names. */
export function EmptyFolderMove({
  workspaceId,
  folders,
  onDone,
}: {
  readonly workspaceId: string;
  readonly folders: readonly FolderMove[];
  readonly onDone: () => void;
}): ReactNode {
  const [failed, setFailed] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  const done = useRef(onDone);
  const wanted = useRef(folders);
  useEffect(() => {
    done.current = onDone;
    wanted.current = folders;
  });

  useEffect(() => {
    let cancelled = false;
    const path = { workspaceId };
    /** Gives the folder that failed, or `undefined` when no answer came. */
    async function follow(): Promise<string | null | undefined> {
      const { data } = await listReadOnlyFolders({ path });
      if (data === undefined) return undefined;
      const marked = new Set(data.folders.map((mark) => mark.path));
      for (const { from, to } of wanted.current) {
        if (!marked.has(from)) continue;
        const answer = await addReadOnlyFolder({
          path,
          body: { path: to, movedFrom: from },
        }).catch(() => null);
        if (answer?.data === undefined) return to;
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
  }, [workspaceId, tries]);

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
