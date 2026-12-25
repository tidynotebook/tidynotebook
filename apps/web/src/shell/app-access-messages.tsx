import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast } from '@tidynotebook/ui';
import {
  listReadOnlyFolders,
  removeReadOnlyFolder,
} from '@tidynotebook/api-client';
import { appAccessNotices, type AppAccessNotice } from '../lib/app-access.ts';
import {
  appAccessKey,
  keepAppAccess,
  loadAppAccess,
} from '../lib/app-access-kept.ts';
import { settingsAnswer } from '../lib/member-settings.ts';
import { baseNameOf, displayNoteName } from '../lib/note-name.ts';
import type { OpenedFile } from '@tidynotebook/sync';
import { folderMovesKey, loadFolderMoves } from './folder-moves-kept.ts';

const noticeMs = 8000;
const shortWaitMs = 1000;
const retryMs = 30_000;
const answerLimitMs = 20_000;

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
function CopiedMarkToast({
  workspaceId,
  folder,
  onDone,
}: {
  readonly workspaceId: string;
  readonly folder: string;
  readonly onDone: () => void;
}): ReactNode {
  const [undone, setUndone] = useState<Undone | null>(null);
  const [busy, setBusy] = useState(false);
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    if (held || busy) return;
    const timer = window.setTimeout(() => done.current(), noticeMs);
    return () => window.clearTimeout(timer);
  }, [held, busy, undone]);

  const undo = async (): Promise<void> => {
    // A disabled button loses the focus, which then cannot go back.
    if (busy) return;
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
        onClick={() => (undone === 'kept' ? onDone() : void undo())}
      >
        {undone === 'kept' ? 'Done' : 'Undo'}
      </Button>
    </Toast>
  );
}

/** What a person reads when files left a read-only folder. */
function openedText(files: readonly OpenedFile[]): string {
  const [first] = files;
  return files.length === 1 && first !== undefined
    ? `AI apps can change ${displayNoteName(baseNameOf(first.path))} now. It is not in a read-only folder any more.`
    : `AI apps can change ${String(files.length)} notes now. They are not in a read-only folder any more.`;
}

/** Shows what files that left a read-only folder permit to apps now. */
export function AppAccessMessages({
  accountId,
  workspaceId,
  added,
}: {
  readonly accountId: string;
  readonly workspaceId: string;
  /** Grows with each answer of the server that has news. */
  readonly added: number;
}): ReactNode {
  const [notices, setNotices] = useState<readonly AppAccessNotice[]>([]);

  useEffect(() => {
    const key = appAccessKey(accountId, workspaceId);
    let closed = false;
    let running = false;
    let timer: number | undefined;
    async function look(): Promise<void> {
      // The mark of a renamed folder still goes to its new name, and the tab
      // that sends the changes is possibly not the one that the person reads.
      const folders = loadFolderMoves(folderMovesKey(accountId, workspaceId));
      if (folders.moves.length + folders.marks.length > 0 || document.hidden) {
        timer = window.setTimeout(start, shortWaitMs);
        return;
      }
      const kept = loadAppAccess(key);
      if (kept.opened.length + kept.markedFolders.length === 0) return;
      const answer = settingsAnswer(
        await listReadOnlyFolders({
          path: { workspaceId },
          signal: AbortSignal.timeout(answerLimitMs),
        }),
        ({ folders }) => folders,
      );
      if (closed) return;
      if (
        answer.kind === 'refused' &&
        answer.status !== 403 &&
        answer.status !== 404
      ) {
        timer = window.setTimeout(start, retryMs);
        return;
      }
      // News that came during the request waits for the next look.
      const now = loadAppAccess(key);
      const later = {
        opened: now.opened.filter(
          ({ fileId, path }) =>
            !kept.opened.some(
              (one) => one.fileId === fileId && one.path === path,
            ),
        ),
        markedFolders: now.markedFolders.filter(
          (folder) => !kept.markedFolders.includes(folder),
        ),
      };
      keepAppAccess(key, later);
      const found = appAccessNotices(
        answer.kind === 'stored' ? answer.settings : [],
        kept,
      );
      setNotices((current) => [...current, ...found]);
      if (later.opened.length + later.markedFolders.length > 0)
        timer = window.setTimeout(start, 0);
    }
    function start(): void {
      if (closed || running) return;
      running = true;
      window.clearTimeout(timer);
      look()
        .catch(() => {
          timer = window.setTimeout(start, retryMs);
        })
        .finally(() => {
          running = false;
        });
    }
    start();
    window.addEventListener('online', start);
    document.addEventListener('visibilitychange', start);
    return () => {
      closed = true;
      window.clearTimeout(timer);
      window.removeEventListener('online', start);
      document.removeEventListener('visibilitychange', start);
    };
  }, [accountId, workspaceId, added]);

  const [first] = notices;
  if (first === undefined) return null;
  const next = (): void => setNotices((current) => current.slice(1));
  return first.kind === 'copied' ? (
    <CopiedMarkToast
      key={first.folder}
      workspaceId={workspaceId}
      folder={first.folder}
      onDone={next}
    />
  ) : (
    <Toast message={openedText(first.files)} onDismiss={next} />
  );
}
