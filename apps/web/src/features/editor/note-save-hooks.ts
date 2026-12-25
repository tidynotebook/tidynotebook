import type { NoteSaveReport } from '../../lib/save-state.ts';
import {
  useContext,
  useSyncExternalStore,
  useEffect,
  useState,
  useLayoutEffect,
} from 'react';
import { createScreenWriter } from '../../lib/screen-writer.ts';
import { type LiveStatus, NoteSaveContext } from './note-save-context.ts';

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
 * of the store that arrives later writes nothing.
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
