/** The searches of the palette: the notes of this device and the server. */
import { useEffect, useMemo, useState } from 'react';
import { searchFiles as searchRemote } from '@tidynotebook/api-client';
import {
  filterBeingTyped,
  defaultSearchLimit,
  maxSearchLimit,
  readFilters,
  type NoteSignals,
} from '@tidynotebook/core';
import type { LocalStore, TagNotes } from '@tidynotebook/sync';
import {
  currentContentSearch,
  startContentSearch,
  type ContentSearchAnswer,
} from '../lib/content-search-state.ts';
import { needsDevice } from '../lib/palette-filters.ts';
import { readOpenedNotes } from '../lib/opened-notes.ts';
import {
  noteSignals,
  searchContent,
  serverHits,
  shownHits,
  type PaletteHit,
  type PaletteNote,
} from '../lib/palette-items.ts';
import type { DeviceState } from '../lib/palette-messages.ts';
import { useLocalStore } from '../app/store.ts';
import { useAccountZone } from '../features/daily-notes/account-day.ts';
import type { DeviceAnswer, DeviceTags } from './device-search.ts';
import { deviceNotesOf, loadDeviceSearch } from './device-search-loader.ts';

/**
 * How long the palette waits after a keystroke before it asks the server.
 * The device answers at once; the pause only spares the server a request
 * for each key of a word.
 */
const serverDelayMs = 150;

/** Resolves after `ms`, or rejects when the signal aborts first. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

/** Asks the server after a pause. `null` when it gives no answer. */
export async function askServer(
  workspaceId: string,
  query: string,
  limit: number,
  signal: AbortSignal,
): Promise<readonly PaletteHit[] | null> {
  await pause(serverDelayMs, signal);
  const { data, error } = await searchRemote({
    path: { workspaceId },
    query: { query, limit },
    signal,
  });
  return error !== undefined || data === undefined ? null : data.hits;
}

/** What a query asks of the device and of the server, which knows no filter. */
export function sourcesOf(query: string) {
  const { text, filters, open } = readFilters(query);
  const deviceOnly = needsDevice(filters);
  return {
    asked: text !== '' || filters.length > 0,
    words: filters.length + open.length === 0 ? query.trim() : text,
    deviceOnly,
    forServer: text !== '' && !deviceOnly,
    // The palette takes the notes of other folders out of the answer.
    limit: filters.length > 0 ? maxSearchLimit : defaultSearchLimit,
  };
}

type SearchRequest = {
  readonly query: string;
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly workspaceId: string;
};

/**
 * The last device answer of a request: false in `complete` when it can lack a
 * note, and the count of stale answers before it was asked. A search that
 * failed has no answer.
 */
type LastDeviceAnswer = {
  readonly request: SearchRequest;
  readonly staleBefore: number;
  readonly complete: boolean;
  readonly found: DeviceAnswer | null;
};

/** Asks the device again when its answer to the request goes out of date. */
function useFreshDeviceAnswer(
  request: SearchRequest,
  device: LastDeviceAnswer | null,
  setDevice: (answer: LastDeviceAnswer) => void,
): void {
  // While the palette is open, a change of a note reaches the worker at once,
  // also before the first key.
  const { store, accountId } = request;
  useEffect(() => {
    if (store === null || accountId === null) return;
    let stop: (() => void) | null = null;
    let closed = false;
    void loadDeviceSearch().then((loaded) => {
      if (!closed) stop = loaded.onDeviceSearchStale(() => {});
    });
    return () => {
      closed = true;
      stop?.();
    };
  }, [store, accountId]);

  // When a device answer goes out of date, after the warm up or a change of
  // a note while the palette is open, only the device is asked again: the
  // server answer of the same request stays as it is.
  useEffect(() => {
    if (device?.request !== request) return;
    const controller = new AbortController();
    let stop: (() => void) | null = null;
    void loadDeviceSearch().then((loaded) => {
      if (controller.signal.aborted) return;
      const again = (): void => {
        stop?.();
        stop = null;
        const staleBefore = loaded.deviceSearchStaleCount();
        loaded.searchDevice(request.query.trim(), controller.signal).then(
          (found) =>
            setDevice({
              request,
              staleBefore,
              complete: found.complete,
              found,
            }),
          () => {
            // A search that failed brings no newer answer, so the palette
            // stops waiting for one and listens for the next change.
            if (!controller.signal.aborted)
              setDevice({
                request,
                staleBefore,
                complete: true,
                found: device.found,
              });
          },
        );
      };
      if (loaded.deviceSearchStaleCount() !== device.staleBefore) again();
      else stop = loaded.onDeviceSearchStale(again);
    });
    return () => {
      controller.abort();
      stop?.();
    };
  }, [request, device, setDevice]);
}

/** Reads the content matches of one query from this device and the server. */
export function useContentHits(
  query: string,
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  notes: readonly PaletteNote[],
): {
  readonly hits: readonly PaletteHit[];
  readonly offline: boolean;
  /** True when only the notes of this device can answer the filters. */
  readonly deviceOnly: boolean;
  readonly device: DeviceState;
  /** True when a folder filter read only the first notes of the server. */
  readonly more: boolean;
  readonly pending: boolean;
} {
  const { error: storeError } = useLocalStore();
  const known = useMemo(
    () => new Set(notes.map((note) => note.fileId)),
    [notes],
  );

  const { asked, words, deviceOnly, forServer, limit } = useMemo(
    () => sourcesOf(query),
    [query],
  );
  const request = useMemo<SearchRequest>(
    () => ({ query, store, accountId, workspaceId }),
    [query, store, accountId, workspaceId],
  );
  const [answer, setAnswer] = useState<ContentSearchAnswer | null>(null);
  const [device, setDevice] = useState<LastDeviceAnswer | null>(null);
  /** The server hits of a request. */
  const [remote, setRemote] = useState<{
    readonly request: typeof request;
    readonly hits: readonly PaletteHit[];
  } | null>(null);

  useFreshDeviceAnswer(request, device, setDevice);

  useEffect(() => {
    if (!asked) return;
    const asksServer = forServer && navigator.onLine;
    const controller = new AbortController();
    const search = startContentSearch(
      request,
      (showEarly) =>
        searchContent(
          async () => {
            if (store === null || accountId === null) return [];
            const { searchDevice, deviceSearchStaleCount } =
              await loadDeviceSearch();
            const staleBefore = deviceSearchStaleCount();
            try {
              const found = await searchDevice(query.trim(), controller.signal);
              setDevice({
                request,
                staleBefore,
                complete: found.complete,
                found,
              });
              return found.hits;
            } catch (failure) {
              if (!controller.signal.aborted)
                setDevice({
                  request,
                  staleBefore,
                  complete: true,
                  found: null,
                });
              throw failure;
            }
          },
          asksServer
            ? async () => {
                const hits =
                  (await askServer(
                    workspaceId,
                    words,
                    limit,
                    controller.signal,
                  )) ?? [];
                if (!controller.signal.aborted) setRemote({ request, hits });
                return hits;
              }
            : null,
          showEarly,
        ),
      setAnswer,
    );
    void search.done;
    return () => {
      search.cancel();
      controller.abort();
    };
  }, [
    query,
    asked,
    words,
    forServer,
    limit,
    store,
    accountId,
    workspaceId,
    request,
  ]);

  const current = currentContentSearch(request, answer);
  const hits = useMemo(() => {
    const found = device?.request === request ? device.found : null;
    return shownHits(
      current?.hits ?? [],
      found?.hits ?? null,
      serverHits(remote?.request === request ? remote.hits : [], found),
      known,
    );
  }, [current, device, remote, request, known]);
  const answered = device?.request === request ? device : null;
  return {
    hits,
    device:
      storeError !== null || answered?.found === null
        ? 'failed'
        : deviceStateOf(answered?.found.holds, notes),
    more:
      limit === maxSearchLimit &&
      remote?.request === request &&
      remote.hits.length >= limit,
    offline: (current?.offline ?? false) && (forServer || !navigator.onLine),
    deviceOnly,
    pending:
      asked &&
      ((store === null && storeError === null) ||
        current === null ||
        answer?.pending === true ||
        (device?.request === request && !device.complete)),
  };
}

/** Whether the device search holds each note of the workspace. */
export function deviceStateOf(
  holds: ReadonlyMap<string, string> | undefined,
  notes: readonly PaletteNote[],
): DeviceState {
  return holds === undefined || notes.every(({ fileId }) => holds.has(fileId))
    ? 'ready'
    : 'partial';
}

const noTags: readonly TagNotes[] = [];

export type TagsToType = {
  /** True while a person types a tag filter. */
  readonly wanted: boolean;
  readonly tags: readonly TagNotes[];
  /** True until every note of the device gave its tags. */
  readonly pending: boolean;
  readonly device: DeviceState;
};

/** The tags of the notes on this device, while a person types a tag filter. */
export function useTagsToType(
  query: string,
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
  notes: readonly PaletteNote[],
): TagsToType {
  const { error } = useLocalStore();
  const wanted = filterBeingTyped(query)?.name === 'tag';
  const [found, setFound] = useState<{
    readonly workspaceId: string;
    /** `null` when the device could not read them. */
    readonly answer: DeviceTags | null;
  } | null>(null);
  useEffect(() => {
    if (!wanted || store === null || accountId === null) return;
    let closed = false;
    let stop: (() => void) | null = null;
    void loadDeviceSearch().then((loaded) => {
      if (closed) return;
      const ask = (): void => {
        loaded.deviceTags().then(
          (answer) => {
            if (!closed) setFound({ workspaceId, answer });
          },
          () => {
            if (!closed) setFound({ workspaceId, answer: null });
          },
        );
      };
      stop = loaded.onDeviceSearchStale(ask);
      ask();
    });
    return () => {
      closed = true;
      stop?.();
    };
  }, [wanted, store, accountId, workspaceId]);
  const answer = found?.workspaceId === workspaceId ? found.answer : undefined;
  const failed = error !== null || answer === null;
  return {
    wanted,
    tags: answer?.tags ?? noTags,
    pending: wanted && !failed && answer?.complete !== true,
    device: failed ? 'failed' : deviceStateOf(answer?.holds, notes),
  };
}

/**
 * Gives the notes of the device to its search when the palette opens, and
 * answers what the device knows of the use of each note.
 */
export function useDeviceNotes(
  notes: readonly PaletteNote[],
  store: LocalStore | null,
  accountId: string | null,
  workspaceId: string,
): ReadonlyMap<string, NoteSignals> {
  // The worker takes the notes that the changes of the device touched when
  // the palette opens, so a query copies no note and reads nothing from
  // storage.
  useEffect(() => {
    if (store === null || accountId === null) return;
    void loadDeviceSearch().then(({ prepareDeviceSearch }) =>
      prepareDeviceSearch(deviceNotesOf(store, accountId, workspaceId)).catch(
        () => {},
      ),
    );
  }, [store, accountId, workspaceId]);

  const zone = useAccountZone();
  const signals = useMemo(
    () =>
      noteSignals(
        notes,
        accountId === null
          ? new Map()
          : readOpenedNotes(accountId, workspaceId),
      ),
    [notes, accountId, workspaceId],
  );
  useEffect(() => {
    if (store === null || accountId === null) return;
    void loadDeviceSearch().then(({ rankDeviceSearchBy }) =>
      rankDeviceSearchBy({ signals, zone }),
    );
  }, [store, accountId, signals, zone]);
  return signals;
}
