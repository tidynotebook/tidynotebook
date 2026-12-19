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
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { listFiles, type WorkspaceFileSummary } from '@tidynotebook/api-client';
import type { NoteChoice } from '@tidynotebook/editor';
import type {
  HeldPath,
  LocalFileSummary,
  LocalStore,
} from '@tidynotebook/sync';
import { problemMessage } from '../app/problem-message.ts';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { useLocalQuery } from '../local-state.ts';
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
import {
  mergeNotes,
  namesInUse,
  type NameInUse,
  type NoteSummary,
} from '../lib/note-list.ts';
import { folderPaths } from '../lib/note-name.ts';
import {
  noteOrderStorageKey,
  parseNoteOrder,
  type NoteOrder,
} from '../lib/note-order.ts';

/** What every screen reads about the notes of the open area. */
export type FilesValue = {
  readonly notes: readonly NoteSummary[];
  /**
   * Every name that a new or a renamed note avoids: the listed notes and the
   * paths that the server holds or may hold besides (record 0184). Each
   * check of a free name reads this list, never `notes` alone.
   */
  readonly namesInUse: readonly NameInUse[];
  readonly loading: boolean;
  readonly listUnavailable: boolean;
  /** Every folder that the note paths imply, sorted by path. */
  readonly folders: readonly string[];
  /**
   * Folders that a person made and that hold no note yet.
   *
   * A folder is only a part of a note path, so the server cannot describe an
   * empty one. This device remembers a folder until the person deletes it,
   * and no placeholder note is created.
   */
  readonly emptyFolders: readonly string[];
  /** Remembers one more folder on this device. */
  readonly addEmptyFolder: (folder: string) => void;
  /** Follows a folder rename or move with the remembered empty folders. */
  readonly moveEmptyFolders: (fromFolder: string, toFolder: string) => void;
  /** Forgets a folder and everything below it after a folder left the tree. */
  readonly removeEmptyFolders: (folder: string) => void;
  /**
   * What the person reads when the area holds more notes than the list.
   *
   * The value is `null` while the list holds every note. The tree shows the
   * sentence as it is, so a person always knows when the list is shorter than
   * the area, and how to reach a note that is not in it.
   */
  readonly limitNotice: string | null;
  /** Reads the server list again, for example after a restore. */
  readonly reload: () => void;
};

const FilesContext = createContext<FilesValue>({
  notes: [],
  namesInUse: [],
  loading: true,
  listUnavailable: false,
  folders: [],
  emptyFolders: [],
  addEmptyFolder: () => {},
  moveEmptyFolders: () => {},
  removeEmptyFolders: () => {},
  limitNotice: null,
  reload: () => {},
});
const LocalLinkNotes = createContext<readonly NoteChoice[]>([]);

export function useLocalLinkNotes(): readonly NoteChoice[] {
  return useContext(LocalLinkNotes);
}

/** Reads the notes of the open area. */
export function useFiles(): FilesValue {
  return useContext(FilesContext);
}

/**
 * The live notes of the area, in the order of the folder tree, up to the
 * bound.
 *
 * The server sorts and pages the listing, so each page continues the
 * previous one through its cursor instead of scanning from the front. The
 * sidebar shows a folder tree, so it asks for the path order.
 *
 * The loop reads every page, because the tree and All notes render a window
 * of their rows (record 0165). `loadNoteList` holds the one bound, which only
 * stops a server that never ends its pages.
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
  const [serverFiles, setServerFiles] =
    useState<BoundedFiles<WorkspaceFileSummary> | null>(null);
  // The list of this area has been read at least once. Only the first read
  // shows a placeholder; every later read is a background refresh that keeps
  // the rows a person is looking at.
  const [answered, setAnswered] = useState(false);
  const [generation, setGeneration] = useState(0);
  const lastReadAt = useRef<number | null>(null);
  // The timer of a read that the quiet period holds, or `null` when none.
  const heldRead = useRef<number | null>(null);
  const emptyLocalFiles = useMemo<{
    store: LocalStore | null;
    accountId: string | null;
    workspaceId: string;
    files: readonly LocalFileSummary[];
  }>(() => ({ store: null, accountId: null, workspaceId: '', files: [] }), []);
  const localFiles = useLocalQuery(
    store.store,
    accountId,
    workspaceId,
    async (
      activeStore: LocalStore,
      accountId: string,
      activeWorkspace: string,
    ) => ({
      store: activeStore,
      accountId,
      workspaceId: activeWorkspace,
      files: await activeStore.listLocalFiles(accountId, activeWorkspace),
    }),
    emptyLocalFiles,
    (change) =>
      change.kind === 'draft' ||
      change.kind === 'queue' ||
      change.kind === 'file' ||
      change.kind === 'purge' ||
      change.kind === 'reset',
  );

  const emptyHeldPaths = useMemo<readonly HeldPath[]>(() => [], []);
  const heldPaths = useLocalQuery(
    store.store,
    accountId,
    workspaceId,
    (activeStore: LocalStore, accountId: string, activeWorkspace: string) =>
      activeStore.listHeldPaths(accountId, activeWorkspace),
    emptyHeldPaths,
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
        if (!cancelled) setServerFiles(loaded);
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
  const notes = useMemo(
    () => mergeNotes(listed.files, localFiles.value.files),
    [listed.files, localFiles.value.files],
  );
  const names = useMemo(
    () => namesInUse(notes, heldPaths.value),
    [notes, heldPaths.value],
  );
  const linkNotes = useMemo(() => {
    const local = localFiles.value;
    if (
      local.accountId !== accountId ||
      local.workspaceId !== workspaceId ||
      local.store !== store.store
    )
      return [];
    return local.files.flatMap((file) =>
      file.kind === 'note' && !file.deleted ? [{ path: file.path }] : [],
    );
  }, [localFiles.value, accountId, workspaceId, store.store]);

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
  const listUnavailable = answered && serverFiles === null;

  const value = useMemo<FilesValue>(
    () => ({
      notes,
      namesInUse: names,
      loading,
      listUnavailable,
      folders: folderPaths(notes.map((note) => note.path)),
      emptyFolders: empty.emptyFolders,
      addEmptyFolder: empty.addEmptyFolder,
      moveEmptyFolders: empty.moveEmptyFolders,
      removeEmptyFolders: empty.removeEmptyFolders,
      limitNotice,
      reload,
    }),
    [notes, names, loading, listUnavailable, empty, limitNotice, reload],
  );

  return (
    <FilesContext.Provider value={value}>
      <LocalLinkNotes.Provider value={linkNotes}>
        {children}
      </LocalLinkNotes.Provider>
    </FilesContext.Provider>
  );
}

const openFoldersKey = 'notesapp.open-folders:';

/** Reads the folders a person left open, without trusting the stored shape. */
function readOpenFolders(workspaceId: string): ReadonlySet<string> {
  try {
    const stored = window.localStorage.getItem(
      `${openFoldersKey}${workspaceId}`,
    );
    if (stored === null) return new Set();
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) return new Set();
    return new Set(value.filter((entry) => typeof entry === 'string'));
  } catch {
    return new Set();
  }
}

/**
 * Which folders of the tree are open, and how to change that.
 *
 * The frame holds one of these and gives it to the sidebar, because an action
 * outside the tree, such as the New folder dialog, must be able to show what
 * it made.
 */
export type OpenFoldersControl = {
  readonly openFolders: ReadonlySet<string>;
  readonly toggleFolder: (path: string) => void;
  readonly openFolder: (path: string) => void;
  /** Puts the whole open set in place, for Expand or Collapse all folders. */
  readonly setOpenFolders: (next: ReadonlySet<string>) => void;
};

/**
 * Keeps the open folders of the tree across refreshes and reloads.
 *
 * The state is a person choice, so a file list change never rewrites it. A
 * folder that the person collapsed stays collapsed when a keystroke changes
 * a local file summary, and it is still collapsed after a page reload.
 */
export function useOpenFolders(workspaceId: string): OpenFoldersControl {
  const [openFolders, setOpenFolders] = useState<ReadonlySet<string>>(() =>
    readOpenFolders(workspaceId),
  );

  useEffect(() => {
    setOpenFolders(readOpenFolders(workspaceId));
  }, [workspaceId]);

  /** Stores the open set so a reload keeps the shape of the tree. */
  const remember = useCallback(
    (next: ReadonlySet<string>): void => {
      try {
        window.localStorage.setItem(
          `${openFoldersKey}${workspaceId}`,
          JSON.stringify([...next]),
        );
      } catch {
        // The tree still works when browser preference storage fails.
      }
    },
    [workspaceId],
  );

  const toggleFolder = useCallback(
    (path: string): void => {
      setOpenFolders((current) => {
        const next = new Set(current);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        remember(next);
        return next;
      });
    },
    [remember],
  );

  const openFolder = useCallback(
    (path: string): void => {
      if (path === '') return;
      setOpenFolders((current) => {
        if (current.has(path)) return current;
        const next = new Set(current);
        next.add(path);
        remember(next);
        return next;
      });
    },
    [remember],
  );

  const replaceOpenFolders = useCallback(
    (next: ReadonlySet<string>): void => {
      remember(next);
      setOpenFolders(next);
    },
    [remember],
  );

  return {
    openFolders,
    toggleFolder,
    openFolder,
    setOpenFolders: replaceOpenFolders,
  };
}

/** Reads the order a person chose, without trusting the stored value. */
function readNoteOrder(): NoteOrder {
  try {
    return parseNoteOrder(window.localStorage.getItem(noteOrderStorageKey));
  } catch {
    return parseNoteOrder(null);
  }
}

/** The order of the notes in the tree, and how to change it. */
export type NoteOrderControl = {
  readonly order: NoteOrder;
  readonly setOrder: (order: NoteOrder) => void;
};

/**
 * Keeps the order of the notes in the tree across reloads (decision 0093).
 *
 * The order is a choice of this person on this device, like the open folders
 * and the width of the sidebar, so it lives in browser settings and never
 * reaches the account. It is one choice for every workspace.
 */
export function useNoteOrder(): NoteOrderControl {
  const [order, setOrderState] = useState<NoteOrder>(readNoteOrder);

  const setOrder = useCallback((next: NoteOrder): void => {
    setOrderState(next);
    try {
      window.localStorage.setItem(noteOrderStorageKey, next);
    } catch {
      // The tree still sorts when browser preference storage fails.
    }
  }, []);

  return { order, setOrder };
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
    },
    [remember],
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
