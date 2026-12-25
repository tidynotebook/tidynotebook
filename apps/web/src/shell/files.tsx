/**
 * The one file list of the open notes area.
 *
 * Every screen that needs the notes reads this provider. The list operation
 * therefore runs once for the area instead of once for the sidebar and once
 * for the note list, and both surfaces always agree.
 *
 * The list holds notes only. An attachment is a stored file of the same
 * workspace, but it is not a note: it has no editor and no name that a
 * person chose, so it never reaches the tree, the note list, or the command
 * palette.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { WorkspaceFileSummary } from '@tidynotebook/api-client';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import {
  pruneEmptyFolders,
  removeEmptyFolders as removeEmptyFoldersPure,
  rewriteEmptyFolders,
  withEmptyFolder,
} from '../lib/empty-folders.ts';
import { readFolderList, writeFolderList } from '../lib/folder-lists.ts';
import { fileListLimitNotice, type BoundedFiles } from '../lib/file-load.ts';
import { isListShown, namesInUse } from '../lib/note-list.ts';
import { movedEmptyFolders } from '../lib/read-only-folders.ts';
import { tellMove } from '../features/folders/move-signal.ts';
import { useSameItems } from './use-same-items.ts';
import { useFavourites } from './favourites-context.ts';
import {
  type FilesValue,
  FilesContext,
  LocalLinkNotes,
} from './files-context.ts';
import { useListedNotes } from './use-listed-notes.ts';
import { useServerList } from './use-server-list.ts';
import { useWorkspaceFiles } from './use-workspace-files.ts';

/** The list before the first answer of the server, and after a failure. */
const noServerFiles: BoundedFiles<WorkspaceFileSummary> = {
  files: [],
  reachedLimit: false,
};

/** How long work that needs the complete list waits for the server. */
const listWaitMs = 5000;

/** Whether the server answered, or took so long that nothing waits for it. */
function useAnsweredInTime(answered: boolean, workspaceId: string): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (answered) return;
    const timer = window.setTimeout(() => setLate(true), listWaitMs);
    return () => window.clearTimeout(timer);
  }, [answered, workspaceId]);
  return answered || late;
}

/** Publishes the one note list of the open area to every screen below. */
export function FilesProvider({
  workspaceId,
  children,
}: {
  readonly workspaceId: string;
  readonly children: ReactNode;
}): ReactNode {
  const session = useSession();
  const store = useLocalStore();
  const accountId = session.account?.accountId ?? null;
  const {
    listed: serverFiles,
    answered,
    reload,
  } = useServerList(store.store, accountId, workspaceId);
  const local = useWorkspaceFiles(store.store, accountId, workspaceId);

  // A purge removes the local row that could mask an old server list. Read
  // the server list again when the store reports that exact transition. A
  // focus or reconnect is the safety path when another tab missed the event.
  useEffect(() => {
    const activeStore = store.store;
    const unsubscribe = activeStore?.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        change.kind === 'purge'
      )
        reload();
    });
    return unsubscribe;
  }, [store.store, accountId, workspaceId, reload]);

  const listed = serverFiles ?? noServerFiles;
  const { notes, paths, folders, holdsDates } = useListedNotes(
    store.store,
    accountId,
    workspaceId,
    serverFiles,
    local.files,
    local.synced,
  );
  const linkNotes = useSameItems(
    useMemo(
      () =>
        local.files.flatMap((file) =>
          file.kind === 'note' && !file.deleted ? [{ path: file.path }] : [],
        ),
      [local.files],
    ),
    (one, other) => one.path === other.path,
  );

  // The notice counts the server rows only. A note that this device holds and
  // the server does not is in the list whatever the bound is, so it is not a
  // part of the size that the sentence states.
  const limitNotice = useMemo(
    () => fileListLimitNotice(listed.files.length, listed.reachedLimit),
    [listed],
  );

  const empty = useEmptyFolders(accountId, workspaceId, paths);

  const shown = isListShown({
    answered,
    holdsWorkspace: local.synced,
    holdsDates,
    notes: notes.length,
  });
  const deviceIsRead = local.isRead || store.error !== null;
  const complete = useAnsweredInTime(answered, workspaceId) && deviceIsRead;
  const listUnavailable = answered && serverFiles === null;

  const value = useMemo<FilesValue>(() => {
    // Only a new name asks for the names, and every save makes a new value.
    let names: FilesValue['namesInUse'] | null = null;
    return {
      notes,
      get namesInUse() {
        return (names ??= namesInUse(notes, local.heldPaths));
      },
      paths,
      loading: !answered,
      shown,
      complete,
      listUnavailable,
      folders,
      ...empty,
      limitNotice,
      reload,
    };
  }, [
    notes,
    local.heldPaths,
    paths,
    folders,
    answered,
    shown,
    complete,
    listUnavailable,
    empty,
    limitNotice,
    reload,
  ]);

  return (
    <FilesContext.Provider value={value}>
      <LocalLinkNotes.Provider value={linkNotes}>
        {children}
      </LocalLinkNotes.Provider>
    </FilesContext.Provider>
  );
}

/**
 * Keeps the folders that hold no note across refreshes and reloads.
 *
 * The set lives next to the open folders of the tree, because both are
 * choices of this person on this device. A remembered folder stays in the
 * set while a note lives in it. It is hidden from `emptyFolders` until its
 * last note leaves, then it becomes visible without a timing-dependent write.
 */
function useEmptyFolders(
  accountId: string | null,
  workspaceId: string,
  notePaths: readonly string[],
): {
  readonly emptyFolders: readonly string[];
  readonly addEmptyFolder: (folder: string) => void;
  readonly moveEmptyFolders: (fromFolder: string, toFolder: string) => void;
  readonly removeEmptyFolders: (folder: string) => void;
} {
  const { followFolder } = useFavourites();
  const [remembered, setRemembered] = useState<readonly string[]>(() =>
    readFolderList('empty-folders', accountId, workspaceId),
  );

  useEffect(() => {
    setRemembered(readFolderList('empty-folders', accountId, workspaceId));
  }, [accountId, workspaceId]);

  /** Stores the set so a reload keeps the shape of the tree. */
  const remember = useCallback(
    (next: readonly string[]): void => {
      writeFolderList('empty-folders', accountId, workspaceId, next);
    },
    [accountId, workspaceId],
  );

  const emptyFolders = useMemo(
    () => pruneEmptyFolders(remembered, notePaths),
    [remembered, notePaths],
  );

  const addEmptyFolder = useCallback(
    (folder: string): void => {
      setRemembered((current) => {
        const next = withEmptyFolder(current, folder);
        remember(next);
        return next;
      });
    },
    [remember],
  );

  const moveEmptyFolders = useCallback(
    (fromFolder: string, toFolder: string): void => {
      setRemembered((current) => {
        const next = rewriteEmptyFolders(current, fromFolder, toFolder);
        remember(next);
        return next;
      });
      followFolder(fromFolder, toFolder);
      const folders = movedEmptyFolders(emptyFolders, notePaths, {
        from: fromFolder,
        to: toFolder,
      });
      if (folders.length > 0)
        tellMove({ kind: 'empty-folders', workspaceId, folders });
    },
    [remember, followFolder, emptyFolders, notePaths, workspaceId],
  );

  const removeEmptyFolders = useCallback(
    (folder: string): void => {
      setRemembered((current) => {
        const next = removeEmptyFoldersPure(current, folder);
        remember(next);
        return next;
      });
    },
    [remember],
  );

  return {
    emptyFolders,
    addEmptyFolder,
    moveEmptyFolders,
    removeEmptyFolders,
  };
}
