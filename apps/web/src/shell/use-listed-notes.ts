import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorkspaceFileSummary } from '@tidynotebook/api-client';
import type {
  ListedDates,
  LocalFileSummary,
  LocalStore,
} from '@tidynotebook/sync';
import {
  describesNotes,
  listFromDevice,
  mergeNotes,
  type NoteSummary,
} from '../lib/note-list.ts';
import { folderPaths } from '../lib/note-name.ts';
import { useSameItems } from './use-same-items.ts';
import { whenIdle } from '../lib/when-idle.ts';

/** The list of the server, with the area that it describes. */
export type ListedArea = {
  readonly workspaceId: string;
  readonly files: readonly WorkspaceFileSummary[];
};

/** Whether two lists give every note the same dates. */
function sameDates(
  one: readonly ListedDates[],
  other: readonly ListedDates[],
): boolean {
  return (
    one.length === other.length &&
    one.every((date, index) => {
      const next = other[index];
      return (
        date.fileId === next?.fileId &&
        date.headRevisionId === next.headRevisionId &&
        date.updatedAt === next.updatedAt
      );
    })
  );
}

/**
 * The dates that the last list of the server gave, from this device, or `null`
 * when it holds none. Each new list replaces them on the device.
 */
function useListedDates(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  listed: ListedArea | null,
  synced: boolean,
): readonly ListedDates[] | null {
  const [read, setRead] = useState<{
    readonly store: LocalStore;
    readonly workspaceId: string;
    readonly dates: readonly ListedDates[] | null;
  } | null>(null);
  const held = useRef<readonly ListedDates[] | null>(null);

  useEffect(() => {
    held.current = null;
    if (store === null || accountId === null) return;
    let cancelled = false;
    store.readListedDates(accountId, workspaceId).then(
      (dates) => {
        if (cancelled) return;
        held.current ??= dates;
        setRead({ store, workspaceId, dates });
      },
      () => {
        // The list then waits for the server.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [store, accountId, workspaceId]);

  useEffect(() => {
    if (store === null || accountId === null || !synced) return;
    if (listed === null || listed.workspaceId !== workspaceId) return;
    return whenIdle(() => {
      const { files } = listed;
      if (held.current !== null && sameDates(held.current, files)) return;
      held.current = files;
      store.keepListedDates(accountId, workspaceId, files).catch(() => {
        // The next list tries again.
        held.current = null;
      });
    });
  }, [store, accountId, workspaceId, listed, synced]);

  return read !== null &&
    read.store === store &&
    read.workspaceId === workspaceId
    ? read.dates
    : null;
}

/**
 * The notes of the area. The list of the server gives them, and before its
 * first answer the dates that this device keeps from the last one.
 */
export function useListedNotes(
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  listed: ListedArea | null,
  local: readonly LocalFileSummary[],
  synced: boolean,
): {
  readonly notes: readonly NoteSummary[];
  readonly paths: readonly string[];
  readonly folders: readonly string[];
  readonly holdsDates: boolean;
} {
  const dates = useListedDates(store, accountId, workspaceId, listed, synced);
  const notes = useMemo(
    () => mergeNotes(listed?.files ?? listFromDevice(dates, local), local),
    [listed, dates, local],
  );
  const paths = useSameItems(
    useMemo(() => notes.map((note) => note.path), [notes]),
    Object.is,
  );
  const folders = useMemo(() => folderPaths(paths), [paths]);
  const holdsDates = useMemo(
    () => describesNotes(dates, local),
    [dates, local],
  );
  return { notes, paths, folders, holdsDates };
}
