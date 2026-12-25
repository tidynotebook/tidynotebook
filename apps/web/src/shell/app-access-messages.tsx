import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Toast, ToastStack } from '@tidynotebook/ui';
import {
  listReadOnlyFolders,
  removeReadOnlyFolder,
  type ReadOnlyFolder,
} from '@tidynotebook/api-client';
import { openedNow, trueAppAccess } from '../lib/app-access.ts';
import {
  appAccessKey,
  keepAppAccess,
  loadAppAccess,
  withoutAppAccess,
} from '../lib/app-access-kept.ts';
import { settingsAnswer } from '../lib/member-settings.ts';
import { baseNameOf, displayNoteName } from '../lib/note-name.ts';
import type { AppAccessNews, OpenedFile } from '@tidynotebook/sync';
import { useFiles } from './files-context.ts';
import { folderMovesKey, loadFolderMoves } from './folder-moves-kept.ts';

const noticeMs = 8000;
const shortWaitMs = 1000;
const retryMs = 30_000;
/** A folder whose mark cannot go to the server must not hold the messages. */
const folderWaitMs = 30_000;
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
    const timer = window.setInterval(() => {
      if (!document.hidden) done.current();
    }, noticeMs);
    return () => window.clearInterval(timer);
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

/**
 * Shows what files that left a read-only folder permit to apps now.
 *
 * The news stay on the device until the person closes their message, so a
 * reload or another workspace does not lose one.
 */
export function AppAccessMessages({
  accountId,
  workspaceId,
  added,
}: {
  readonly accountId: string;
  readonly workspaceId: string;
  /** Grows with each change of the kept news. */
  readonly added: number;
}): ReactNode {
  const { notes } = useFiles();
  const [shown, setShown] = useState<{
    readonly marks: readonly ReadOnlyFolder[];
    readonly news: AppAccessNews;
  } | null>(null);
  const key = appAccessKey(accountId, workspaceId);

  useEffect(() => {
    let closed = false;
    let running = false;
    let timer: number | undefined;
    const foldersUntil = Date.now() + folderWaitMs;
    async function look(): Promise<void> {
      const kept = loadAppAccess(key);
      if (kept.opened.length + kept.markedFolders.length === 0) {
        setShown(null);
        return;
      }
      // The mark of a renamed folder still goes to its new name, and the tab
      // that sends the changes is possibly not the one that the person reads.
      const folders = loadFolderMoves(folderMovesKey(accountId, workspaceId));
      const waits = folders.moves.length + folders.marks.length > 0;
      if (document.hidden || (waits && Date.now() < foldersUntil)) {
        timer = window.setTimeout(start, shortWaitMs);
        return;
      }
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
      const marks = answer.kind === 'stored' ? answer.settings : [];
      // The person can close the message during the request.
      const news = trueAppAccess(marks, loadAppAccess(key));
      keepAppAccess(key, news);
      setShown({ marks, news });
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
  }, [accountId, workspaceId, key, added]);

  if (shown === null) return null;
  const close = (closed: AppAccessNews): void => {
    keepAppAccess(key, withoutAppAccess(loadAppAccess(key), closed));
    setShown((current) =>
      current === null
        ? null
        : { ...current, news: withoutAppAccess(current.news, closed) },
    );
  };
  const paths = new Map(notes.map(({ fileId, path }) => [fileId, path]));
  const opened = openedNow(shown.marks, shown.news.opened, paths);
  const [folder] = shown.news.markedFolders;
  return (
    <ToastStack>
      {opened.length === 0 ? null : (
        <Toast
          message={openedText(opened)}
          onDismiss={() =>
            close({ opened: shown.news.opened, markedFolders: [] })
          }
        />
      )}
      {folder === undefined ? null : (
        <CopiedMarkToast
          key={folder}
          workspaceId={workspaceId}
          folder={folder}
          onDone={() => close({ opened: [], markedFolders: [folder] })}
        />
      )}
    </ToastStack>
  );
}
