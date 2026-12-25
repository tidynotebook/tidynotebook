import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { listFiles, type WorkspaceFileSummary } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import { problemMessage } from '../app/problem-message.ts';
import { NoticesContext } from '../app/sync-context.ts';
import { useWorkspace } from '../app/workspace.ts';
import {
  fileListPageSize,
  loadNoteList,
  type BoundedFiles,
  type FilePageResult,
} from '../lib/file-load.ts';
import {
  fullListAgeMs,
  isListExpired,
  msUntilRevalidate,
} from '../lib/revalidate.ts';
import type { ListedArea } from './use-listed-notes.ts';

type ServerList = BoundedFiles<WorkspaceFileSummary> &
  ListedArea & {
    /** The position of the feed that the list includes, or `null`. */
    readonly cursor: string | null;
    /** When the full list is read again, whatever the feed says. */
    readonly expiresAt: number;
  };

/** The server gives this workspace to the account no more. */
class NoAccess extends Error {}

/**
 * How long one page of the list can take. A return to the page waits for the
 * read that runs, so a request that a lost network left open must end.
 */
const pageWaitMs = 30_000;

/** Reads one page of the live files of a workspace. */
async function readPage(
  workspaceId: string,
  query: {
    readonly sort: 'path' | 'updated';
    readonly limit: number;
    readonly cursor?: string;
  },
): Promise<FilePageResult<WorkspaceFileSummary>> {
  const result = await listFiles({
    path: { workspaceId },
    query,
    signal: AbortSignal.timeout(pageWaitMs),
  });
  if (result.response?.status === 403 || result.response?.status === 404)
    throw new NoAccess(problemMessage(result.error));
  if (result.error !== undefined || result.data === undefined)
    throw new Error(problemMessage(result.error));
  return { files: result.data.files, nextCursor: result.data.nextCursor };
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
 * of their rows. `loadNoteList` holds the one bound, which only stops a server
 * that never ends its pages.
 */
async function loadFullList(workspaceId: string): Promise<ServerList> {
  const loaded = await loadNoteList<WorkspaceFileSummary>((cursor) =>
    readPage(workspaceId, {
      ...(cursor === null ? {} : { cursor }),
      limit: fileListPageSize,
      sort: 'path',
    }),
  );
  return {
    ...loaded,
    workspaceId,
    cursor: null,
    expiresAt: Date.now() + fullListAgeMs(Math.random()),
  };
}

/** One read of the list. `since` is the return to the page that asked. */
type ListRead = { readonly since: number | null };

/**
 * The list that the server gives for the open area.
 *
 * A return to the page refreshes it from the feed when that is enough, and
 * reads the full list in every other case.
 */
export function useServerList(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): {
  readonly listed: ServerList | null;
  /** The list of this area has been read at least once. */
  readonly answered: boolean;
  /** Reads the full list again. */
  readonly reload: () => void;
} {
  const notices = useContext(NoticesContext);
  const { reload: reloadWorkspaces } = useWorkspace();
  const [listed, setListed] = useState<ServerList | null>(null);
  // Only the first read shows a placeholder; every later read is a background
  // refresh that keeps the rows a person is looking at.
  const [answered, setAnswered] = useState(false);
  const [read, setRead] = useState<ListRead>({ since: null });
  const lastReadAt = useRef<number | null>(null);
  const isReading = useRef(false);
  // The last return to the page that no read answers yet, or `null`.
  const returnedAt = useRef<number | null>(null);
  // The timer of a read that the quiet period holds, or `null` when none.
  const heldRead = useRef<number | null>(null);
  const latest = useRef({ store, accountId, notices, listed });
  latest.current = { store, accountId, notices, listed };

  const reload = useCallback(() => setRead({ since: null }), []);

  /**
   * Refreshes the list for the last return, at most once per quiet period.
   *
   * A window focus and a reconnect both arrive as often as a person switches
   * windows, so the rule in `lib/revalidate.ts` bounds them. A read that the
   * period holds is not lost: it runs when the period ends, because the
   * person switched to this window once and no second event is coming.
   *
   * A return never stops a read that runs. A slow list would otherwise start
   * again at each return and never arrive.
   */
  const answerReturn = useCallback(() => {
    const since = returnedAt.current;
    if (since === null || isReading.current || heldRead.current !== null)
      return;
    const wait = msUntilRevalidate(lastReadAt.current, Date.now());
    if (wait === 0) {
      returnedAt.current = null;
      setRead({ since });
      return;
    }
    heldRead.current = window.setTimeout(() => {
      heldRead.current = null;
      answerReturn();
    }, wait);
  }, []);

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
    setListed(null);
    lastReadAt.current = null;
    returnedAt.current = null;
  }, [workspaceId]);

  useEffect(() => {
    const revalidate = (): void => {
      returnedAt.current = Date.now();
      answerReturn();
    };
    // A tab that becomes visible again reads the list, because a browser
    // gives that tab the visibility event and not always a window focus.
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') revalidate();
    };
    window.addEventListener('focus', revalidate);
    window.addEventListener('online', revalidate);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', revalidate);
      window.removeEventListener('online', revalidate);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [answerReturn]);

  // The read itself. It never empties the list first and it never puts the
  // placeholder back, so a person who returns to the window keeps reading the
  // tree while the refresh runs behind it. A failed refresh keeps the rows
  // this device already had, because an empty tree is not what a lost
  // connection means.
  useEffect(() => {
    let cancelled = false;
    isReading.current = true;
    void refreshed(workspaceId, read, latest.current)
      .catch(() => null)
      .then((list) => {
        if (list !== null || cancelled) return list;
        // The full list answers each return before it.
        returnedAt.current = null;
        return loadFullList(workspaceId);
      })
      .then((list) => {
        if (!cancelled && list !== null) setListed(list);
      })
      .catch((error: unknown) => {
        // Keep the last successful list and the local rows. A workspace that
        // the person lost leaves the screen with the list of workspaces, and
        // its next interval can be half a minute away.
        if (!cancelled && error instanceof NoAccess) reloadWorkspaces();
      })
      .finally(() => {
        if (cancelled) return;
        isReading.current = false;
        lastReadAt.current = Date.now();
        setAnswered(true);
        answerReturn();
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, read, reloadWorkspaces, answerReturn]);

  return { listed, answered, reload };
}

/** The list after a refresh from the feed, or `null` for a full read. */
async function refreshed(
  workspaceId: string,
  { since }: ListRead,
  {
    store,
    accountId,
    notices,
    listed,
  }: {
    readonly store: LocalStore | null;
    readonly accountId: string | null;
    readonly notices: {
      readonly requestPull: (workspaceId: string) => void;
    } | null;
    readonly listed: ServerList | null;
  },
): Promise<ServerList | null> {
  if (since === null || store === null || accountId === null) return null;
  if (listed === null || listed.workspaceId !== workspaceId) return null;
  if (listed.reachedLimit || isListExpired(listed.expiresAt, Date.now()))
    return null;
  const { refreshList } = await import('../lib/list-refresh.ts');
  const list = await refreshList(listed, since, {
    readCurrentAt: () => store.readCurrentAt(accountId, workspaceId),
    readCursor: () => store.readCursor(accountId, workspaceId),
    readDevice: () => store.readWorkspaceFiles(accountId, workspaceId),
    readNewest: (limit) => readPage(workspaceId, { limit, sort: 'updated' }),
    now: Date.now,
    requestPull: () => notices?.requestPull(workspaceId),
    wait: (ms) =>
      new Promise((resolve) => {
        window.setTimeout(resolve, ms);
      }),
  });
  return list === null
    ? null
    : list === listed
      ? listed
      : { ...listed, ...list };
}
