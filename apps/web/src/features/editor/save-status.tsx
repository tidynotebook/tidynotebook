/**
 * The save state channel of the open note.
 *
 * The note screen publishes what the frame shows about the open note through
 * `NoteSaveScope`: a failed local write and the time of the last version. The
 * note also publishes whether its current work is pending. The note states a
 * failed local write itself (`lib/local-write.ts`). The scope holds one
 * store, so the context never changes and a reader renders only when the
 * fact it selects changes. Only the first key marks pending work (record
 * 0175). The note screen keeps `data-save-state` on its root, so automation reads the note
 * state without reading copy and only one element carries it.
 */
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { createFactStore, sameMembers } from '../../lib/fact-store.ts';
import type { NoteSaveReport } from '../../lib/save-state.ts';
import {
  type LiveStatus,
  type NoteSaveChannel,
  NoteSaveContext,
} from './note-save-context.ts';
export type {
  NoteSaveReport,
  SaveState,
  SaveStateInput,
} from '../../lib/save-state.ts';

/**
 * Carries the save facts of the open note up to the frame.
 *
 * The note screen sits under the header in the tree, so the frame owns the
 * store and the note screen writes into it.
 */
export function NoteSaveScope({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const [report] = useState(() =>
    createFactStore<NoteSaveReport | null>(null, sameMembers),
  );
  const [connection] = useState(() =>
    createFactStore<LiveStatus | null>(null, Object.is),
  );
  const draftFlush = useRef<() => Promise<void>>(() => Promise.resolve());
  const flushDraft = useCallback((): Promise<void> => draftFlush.current(), []);
  const handoffFlush = useRef<() => Promise<void>>(() => Promise.resolve());
  const flushDraftForHandoff = useCallback(() => handoffFlush.current(), []);
  const registerDraftFlush = useCallback(
    (
      flush: () => Promise<void>,
      handoff: () => Promise<void>,
    ): (() => void) => {
      draftFlush.current = flush;
      handoffFlush.current = handoff;
      return () => {
        if (draftFlush.current === flush)
          draftFlush.current = () => Promise.resolve();
        if (handoffFlush.current === handoff)
          handoffFlush.current = () => Promise.resolve();
      };
    },
    [],
  );
  const value = useMemo<NoteSaveChannel>(
    () => ({
      report,
      connection,
      flushDraft,
      flushDraftForHandoff,
      registerDraftFlush,
    }),
    [report, connection, flushDraft, flushDraftForHandoff, registerDraftFlush],
  );
  return (
    <NoteSaveContext.Provider value={value}>
      {children}
    </NoteSaveContext.Provider>
  );
}
