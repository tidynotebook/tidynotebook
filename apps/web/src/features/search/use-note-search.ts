/** The notes that answer the search page, from this device and the server. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ListedNote, NoteSort } from '@tidynotebook/sync';
import { maxSearchLimit } from '@tidynotebook/core';
import { useSession } from '../../app/session.ts';
import { useLocalStore } from '../../app/store.ts';
import type { NoteSummary } from '../../lib/note-list.ts';
import { rankNotes, type PaletteHit } from '../../lib/palette-items.ts';
import type { DeviceState } from '../../lib/palette-messages.ts';
import type { DeviceList } from '../../shell/device-search.ts';
import {
  deviceNotesOf,
  loadDeviceSearch,
} from '../../shell/device-search-loader.ts';
import {
  askServer,
  deviceStateOf,
  sourcesOf,
  useDeviceNotes,
} from '../../shell/use-palette-search.ts';

export type NoteSearch = {
  /** False when the query holds no word and no complete filter. */
  readonly asked: boolean;
  readonly notes: readonly ListedNote[];
  readonly total: number;
  /** True until the answer to this query is complete. */
  readonly pending: boolean;
  readonly device: DeviceState;
  /** True when the server answered for the notes that this device lacks. */
  readonly server: boolean;
  /** True when the server can have more notes than it gave. */
  readonly more: boolean;
  readonly retry: () => void;
};

type Question = {
  readonly query: string;
  readonly sort: NoteSort;
  readonly limit: number;
};

/** The answer of this device, asked again when a note changes. */
function useDeviceList(
  { query, sort, limit }: Question,
  workspaceId: string,
  asked: boolean,
) {
  const { store, error } = useLocalStore();
  const accountId = useSession().account?.accountId ?? null;
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const [answer, setAnswer] = useState<{
    readonly query: string;
    readonly sort: NoteSort;
    /** `null` when the search of this device failed. */
    readonly list: DeviceList | null;
  } | null>(null);

  useEffect(() => {
    if (!asked || store === null || accountId === null) return;
    let ended = false;
    let turn = 0;
    let unsubscribe = (): void => {};
    const fail = (): void => {
      if (!ended) setAnswer({ query, sort, list: null });
    };
    void loadDeviceSearch().then((search) => {
      if (ended) return;
      const source = deviceNotesOf(store, accountId, workspaceId);
      const ask = async (): Promise<void> => {
        const mine = (turn += 1);
        await search.prepareDeviceSearch(source);
        // A key that came during the wait asks for itself.
        if (ended) return;
        const list = await search.listDevice(query, sort, limit);
        if (!ended && mine === turn) setAnswer({ query, sort, list });
      };
      unsubscribe = search.onDeviceSearchStale(() => void ask().catch(fail));
      ask().catch(fail);
    }, fail);
    return () => {
      ended = true;
      unsubscribe();
    };
  }, [asked, store, accountId, workspaceId, query, sort, limit, attempt]);

  const current = answer?.query === query && answer.sort === sort;
  return {
    list: answer?.list ?? null,
    current,
    failed: error !== null || (current && answer.list === null),
    retry,
  };
}

const noHits: readonly PaletteHit[] = [];

/** The hits of the server, once `words` is not `null`. */
function useServerHits(workspaceId: string, words: string | null) {
  const [answer, setAnswer] = useState<{
    readonly words: string;
    readonly hits: readonly PaletteHit[] | null;
  } | null>(null);
  useEffect(() => {
    if (words === null) return;
    const controller = new AbortController();
    const settle = (hits: readonly PaletteHit[] | null): void => {
      if (!controller.signal.aborted) setAnswer({ words, hits });
    };
    askServer(workspaceId, words, maxSearchLimit, controller.signal).then(
      settle,
      () => settle(null),
    );
    return () => controller.abort();
  }, [workspaceId, words]);
  const current = words !== null && answer?.words === words ? answer : null;
  return {
    hits: current?.hits ?? noHits,
    answered: current !== null && current.hits !== null,
    pending: words !== null && current === null,
  };
}

export function useNoteSearch(
  question: Question,
  workspaceId: string,
  notes: readonly NoteSummary[],
): NoteSearch {
  const { query } = question;
  const { store } = useLocalStore();
  const accountId = useSession().account?.accountId ?? null;
  useDeviceNotes(notes, store, accountId, workspaceId);
  const { asked, words, forServer } = useMemo(() => sourcesOf(query), [query]);
  const { list, current, failed, retry } = useDeviceList(
    question,
    workspaceId,
    asked,
  );
  const device = failed ? 'failed' : deviceStateOf(list?.holds, notes);
  const reading = !failed && (!current || list?.complete !== true);
  const server = useServerHits(
    workspaceId,
    asked && !reading && device !== 'ready' && forServer && navigator.onLine
      ? words
      : null,
  );
  const others = useMemo((): readonly ListedNote[] => {
    if (!asked || device === 'ready') return [];
    const holds = list?.holds;
    return rankNotes(
      query,
      notes.filter(({ fileId }) => holds?.has(fileId) !== true),
      server.hits.filter(({ fileId }) => holds?.has(fileId) !== true),
      maxSearchLimit,
    ).map(({ fileId, path, excerpt }) => ({
      fileId,
      path,
      excerpts: excerpt === null ? [] : [excerpt],
      more: false,
    }));
  }, [asked, device, list, notes, query, server.hits]);
  return {
    asked,
    notes: useMemo(
      () => (asked ? [...(list?.notes ?? []), ...others] : []),
      [asked, list, others],
    ),
    total: asked ? (list?.total ?? 0) + others.length : 0,
    pending: asked && (reading || server.pending),
    device,
    server: server.answered,
    more: server.hits.length >= maxSearchLimit,
    retry,
  };
}
