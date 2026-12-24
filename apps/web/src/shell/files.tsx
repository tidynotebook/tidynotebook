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
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { listFiles, type WorkspaceFileSummary } from '@tidynotebook/api-client';
import type { LocalStore, LocalWorkspaceFiles } from '@tidynotebook/sync';
import { problemMessage } from '../app/problem-message.ts';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { useLocalQuery, type LocalQueryState } from '../local-state.ts';
import type { NoteChoice } from '@tidynotebook/editor';
import {
  pruneEmptyFolders,
  removeEmptyFolders as removeEmptyFoldersPure,
  rewriteEmptyFolders,
  withEmptyFolder,
} from '../lib/empty-folders.ts';
import {
  fileListLimitNotice,
  fileListPageSize,
  loadNoteList,
  type BoundedFiles,
} from '../lib/file-load.ts';
import { msUntilRevalidate } from '../lib/revalidate.ts';
import { isListShown, namesInUse } from '../lib/note-list.ts';
import { folderPaths } from '../lib/note-name.ts';
import { useFavourites } from './favourites-context.ts';
import {
  type FilesValue,
  FilesContext,
  LocalLinkNotes,
} from './files-context.ts';
import { useListedNotes, type ListedArea } from './use-listed-notes.ts';

/**
 * The live notes of the area, in the order of the folder tree, up to the
 * bound.
 *
 * The server sorts and pages the listing, so each page continues the
 * previous one through its cursor instead of scanning from the front. The
 * sidebar shows a folder tree, so it asks for the path order.
 *
 * The loop reads every page, because the tree and All notes render a window
 * of their rows. `loadNoteList` holds the one bound, which only stops a server
 * that never ends its pages.
 */
function loadFiles(
  workspaceId: string,
): Promise<BoundedFiles<WorkspaceFileSummary>> {
  return loadNoteList<WorkspaceFileSummary>(async (cursor) => {
    const page: { readonly cursor?: string } =
      cursor === null ? {} : { cursor };
    const result = await listFiles({
      path: { workspaceId },
      query: { ...page, limit: fileListPageSize, sort: 'path' },
    });
    if (result.error !== undefined || result.data === undefined)
      throw new Error(problemMessage(result.error));
    return { files: result.data.files, nextCursor: result.data.nextCursor };
  });
}

/** The list before the first answer of the server, and after a failure. */
const noServerFiles: BoundedFiles<WorkspaceFileSummary> = {
  files: [],
  reachedLimit: false,
};

/** The files of this device, with the store and the area that they came from. */
type LocalFiles = LocalWorkspaceFiles & {
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly workspaceId: string;
};

const noLocalFiles: LocalFiles = {
  store: null,
  accountId: null,
  workspaceId: '',
  files: [],
  heldPaths: [],
  synced: false,
};
const noLinkNotes: readonly NoteChoice[] = [];

/** Whether the notes of this device are of this area or not readable, and the notes that a link takes. */
function useLocalRead(
  { value, status }: LocalQueryState<LocalFiles>,
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
) {
  const isLocalCurrent =
    value.accountId === accountId &&
    value.workspaceId === workspaceId &&
    value.store === store;
  const linkNotes = useMemo(
    () =>
      isLocalCurrent
        ? value.files.flatMap((file) =>
            file.kind === 'note' && !file.deleted ? [{ path: file.path }] : [],
          )
        : noLinkNotes,
    [value.files, isLocalCurrent],
  );
  return {
    isLocalCurrent,
    localRead: isLocalCurrent || status === 'error',
    linkNotes,
  };
}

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
  const [serverFiles, setServerFiles] = useState<
    (BoundedFiles<WorkspaceFileSummary> & ListedArea) | null
  >(null);
  // The list of this area has been read at least once. Only the first read
  // shows a placeholder; every later read is a background refresh that keeps
  // the rows a person is looking at.
  const [answered, setAnswered] = useState(false);
  const [generation, setGeneration] = useState(0);
  const lastReadAt = useRef<number | null>(null);
  // The timer of a read that the quiet period holds, or `null` when none.
  const heldRead = useRef<number | null>(null);
  const localFiles = useLocalQuery(
    store.store,
    accountId,
    workspaceId,
    async (
      activeStore: LocalStore,
      accountId: string,
      activeWorkspace: string,
    ): Promise<LocalFiles> => ({
      ...(await activeStore.readWorkspaceFiles(accountId, activeWorkspace)),
      store: activeStore,
      accountId,
      workspaceId: activeWorkspace,
    }),
    noLocalFiles,
    (change) =>
      change.kind === 'draft' ||
      change.kind === 'queue' ||
      change.kind === 'file' ||
      change.kind === 'conflict' ||
      change.kind === 'purge' ||
      change.kind === 'reset',
  );

  /** Reads the accepted server list again. */
  const reload = useCallback(() => {
    setGeneration((current) => current + 1);
  }, []);

  /**
   * Reads the server list again, at most once per quiet period.
   *
   * A window focus and a reconnect both arrive as often as a person switches
   * windows, so the rule in `lib/revalidate.ts` bounds them. A read that the
   * period holds is not lost: it runs when the period ends, because the
   * person switched to this window once and no second event is coming.
   */
  const revalidate = useCallback(() => {
    const wait = msUntilRevalidate(lastReadAt.current, Date.now());
    if (wait === 0) {
      reload();
      return;
    }
    if (heldRead.current !== null) return;
    heldRead.current = window.setTimeout(() => {
      heldRead.current = null;
      reload();
    }, wait);
  }, [reload]);

  // One held read at a time, and none after this screen goes away.
  useEffect(
    () => () => {
      if (heldRead.current !== null) window.clearTimeout(heldRead.current);
      heldRead.current = null;
    },
    [],
  );

  // The area changed, so nothing that is on screen describes it. This is the
  // one moment the list is emptied and the placeholder comes back.
  useEffect(() => {
    setAnswered(false);
    setServerFiles(null);
    lastReadAt.current = null;
  }, [workspaceId]);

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
    // A tab that becomes visible again reads the list, because a browser
    // gives that tab the visibility event and not always a window focus.
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') revalidate();
    };
    window.addEventListener('focus', revalidate);
    window.addEventListener('online', revalidate);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe?.();
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('online', revalidate);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [store.store, accountId, workspaceId, reload, revalidate]);

  // The read itself. It never empties the list first and it never puts the
  // placeholder back, so a person who returns to the window keeps reading the
  // tree while the refresh runs behind it. A failed refresh keeps the rows
  // this device already had, because an empty tree is not what a lost
  // connection means.
  useEffect(() => {
    let cancelled = false;
    lastReadAt.current = Date.now();
    void loadFiles(workspaceId)
      .then((loaded) => {
        if (!cancelled) setServerFiles({ ...loaded, workspaceId });
      })
      .catch(() => {
        // Keep the last successful list and the local rows.
      })
      .finally(() => {
        if (!cancelled) {
          lastReadAt.current = Date.now();
          setAnswered(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, generation]);

  const listed = serverFiles ?? noServerFiles;
  const local = localFiles.value;
  const { isLocalCurrent, localRead, linkNotes } = useLocalRead(
    localFiles,
    store.store,
    accountId,
    workspaceId,
  );
  const { notes, holdsDates } = useListedNotes(
    store.store,
    accountId,
    workspaceId,
    serverFiles,
    local.files,
    isLocalCurrent && local.synced,
  );
  const names = useMemo(
    () => namesInUse(notes, local.heldPaths),
    [notes, local.heldPaths],
  );

  // The notice counts the server rows only. A note that this device holds and
  // the server does not is in the list whatever the bound is, so it is not a
  // part of the size that the sentence states.
  const limitNotice = useMemo(
    () => fileListLimitNotice(listed.files.length, listed.reachedLimit),
    [listed],
  );

  const empty = useEmptyFolders(
    workspaceId,
    useMemo(() => notes.map((note) => note.path), [notes]),
  );

  const loading = !answered;
  const shown = isListShown({
    answered,
    holdsWorkspace: isLocalCurrent && local.synced,
    holdsDates,
    notes: notes.length,
  });
  const complete = useAnsweredInTime(answered, workspaceId) && localRead;
  const listUnavailable = answered && serverFiles === null;

  const value = useMemo<FilesValue>(
    () => ({
      notes,
      namesInUse: names,
      loading,
      shown,
      complete,
      listUnavailable,
      folders: folderPaths(notes.map((note) => note.path)),
      emptyFolders: empty.emptyFolders,
      addEmptyFolder: empty.addEmptyFolder,
      moveEmptyFolders: empty.moveEmptyFolders,
      removeEmptyFolders: empty.removeEmptyFolders,
      limitNotice,
      reload,
    }),
    [
      notes,
      names,
      loading,
      shown,
      complete,
      listUnavailable,
      empty,
      limitNotice,
      reload,
    ],
  );

  return (
    <FilesContext.Provider value={value}>
      <LocalLinkNotes.Provider value={linkNotes}>
        {children}
      </LocalLinkNotes.Provider>
    </FilesContext.Provider>
  );
}

const emptyFoldersKey = 'notesapp.empty-folders:';

/** Reads the remembered empty folders, without trusting the stored shape. */
function readEmptyFolders(workspaceId: string): readonly string[] {
  try {
    const stored = window.localStorage.getItem(
      `${emptyFoldersKey}${workspaceId}`,
    );
    if (stored === null) return [];
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) return [];
    return value.filter((entry) => typeof entry === 'string');
  } catch {
    return [];
  }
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
    readEmptyFolders(workspaceId),
  );

  useEffect(() => {
    setRemembered(readEmptyFolders(workspaceId));
  }, [workspaceId]);

  /** Stores the set so a reload keeps the shape of the tree. */
  const remember = useCallback(
    (next: readonly string[]): void => {
      try {
        window.localStorage.setItem(
          `${emptyFoldersKey}${workspaceId}`,
          JSON.stringify(next),
        );
      } catch {
        // The tree still works when browser preference storage fails.
      }
    },
    [workspaceId],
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
    },
    [remember, followFolder],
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
