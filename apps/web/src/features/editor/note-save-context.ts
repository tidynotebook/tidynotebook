import {
  type FactStore,
  createFactStore,
  sameMembers,
} from '../../lib/fact-store.ts';
import type { NoteSaveReport } from '../../lib/save-state.ts';
import {
  createContext,
  useContext,
  useSyncExternalStore,
  useEffect,
  useState,
  useLayoutEffect,
} from 'react';
import { createScreenWriter } from '../../lib/screen-writer.ts';

export type LiveStatus = 'Live' | 'Reconnecting' | 'Offline';

export type NoteSaveChannel = {
  readonly report: FactStore<NoteSaveReport | null>;
  readonly connection: FactStore<LiveStatus | null>;
  readonly flushDraft: () => Promise<void>;
  readonly flushDraftForHandoff: () => Promise<void>;
  readonly registerDraftFlush: (
    flush: () => Promise<void>,
    handoff: () => Promise<void>,
  ) => () => void;
};

/** The channel outside a scope: no note, and nothing to flush. */
const noChannel: NoteSaveChannel = {
  report: createFactStore<NoteSaveReport | null>(null, sameMembers),
  connection: createFactStore<LiveStatus | null>(null, Object.is),
  flushDraft: () => Promise.resolve(),
  flushDraftForHandoff: () => Promise.resolve(),
  registerDraftFlush: () => () => {},
};

export const NoteSaveContext = createContext<NoteSaveChannel>(noChannel);

export function useLiveConnection(): LiveStatus | null {
  const { connection } = useContext(NoteSaveContext);
  return useSyncExternalStore(connection.subscribe, connection.get);
}

export function useReportLiveConnection(status: LiveStatus | null): void {
  const { connection } = useContext(NoteSaveContext);
  useEffect(() => {
    connection.set(status);
    return () => connection.set(null);
  }, [connection, status]);
}

/**
 * Reads one fact of the open note, or of no note on another screen.
 *
 * `select` must answer a value that compares with `Object.is`, such as a
 * boolean or a string, so a reader renders only when that value changes.
 */
export function useNoteSaveFact<T>(
  select: (report: NoteSaveReport | null) => T,
): T {
  const { report } = useContext(NoteSaveContext);
  return useSyncExternalStore(report.subscribe, () => select(report.get()));
}

/** Writes the open editor buffer to the local draft store. */
export function useFlushNoteDraft(): () => Promise<void> {
  return useContext(NoteSaveContext).flushDraft;
}

/** Saves the draft and cancels handoff if its editor changes while waiting. */
export function useFlushNoteDraftForHandoff(): () => Promise<void> {
  return useContext(NoteSaveContext).flushDraftForHandoff;
}

/** Registers the local write and the guarded protocol handoff write. */
export function useRegisterNoteDraftFlush({
  flushDraft,
  flushDraftForHandoff,
}: {
  readonly flushDraft: () => Promise<void>;
  readonly flushDraftForHandoff: () => Promise<void>;
}): void {
  const { registerDraftFlush } = useContext(NoteSaveContext);
  useEffect(
    () => registerDraftFlush(flushDraft, flushDraftForHandoff),
    [registerDraftFlush, flushDraft, flushDraftForHandoff],
  );
}

/**
 * The writer of the save facts of the open note, for the editor to call when
 * a fact may have changed. The facts go when the screen goes, and an answer
 * of the store that arrives later writes nothing (record 0175).
 */
export function useNoteSavePublisher(): (report: NoteSaveReport) => void {
  const { report } = useContext(NoteSaveContext);
  const [writer] = useState(() =>
    createScreenWriter<NoteSaveReport | null>(report.set, null),
  );
  useLayoutEffect(() => {
    writer.open();
    return writer.close;
  }, [writer]);
  return writer.write;
}
