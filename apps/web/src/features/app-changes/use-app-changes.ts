import { useCallback, useEffect, useState } from 'react';
import {
  listConnectedAppChanges,
  type ConnectedAppChange,
} from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { useLocalStore } from '../../app/store.ts';
import { useRequestSync } from '../../app/sync.ts';
import {
  afterUndo,
  appRuns,
  runName,
  type AppRun,
  type CarriedHeads,
} from '../../lib/app-changes.ts';
import { problemStatus } from '../../lib/problem-text.ts';
import { undoRun, type UndoOutcome } from './undo-run.ts';

export type AppList = {
  readonly name: string;
  readonly changes: readonly ConnectedAppChange[];
  readonly carried: CarriedHeads;
  readonly nextCursor: string | null;
};

const noHeads: CarriedHeads = new Map();

function undoneText(names: readonly string[]): string {
  if (names.length === 0) return '';
  const what =
    names.length === 1
      ? `The changes to “${names[0] ?? ''}” are`
      : `The changes to ${String(names.length)} notes are`;
  return `${what} undone. Version history has the earlier versions.`;
}

/** The changes of one app, and the undo of some of them. */
export function useAppChanges(grantId: string) {
  const [list, setList] = useState<AppList | null>(null);
  const [gone, setGone] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestSync = useRequestSync();
  const deviceId = useLocalStore().store?.deviceId ?? 'web-device';

  /** Reads the page after the held list, or the first page. */
  const read = useCallback(
    async (held: AppList | null): Promise<void> => {
      setReading(true);
      try {
        const { data, error } = await listConnectedAppChanges({
          path: { grantId },
          query: held?.nextCursor == null ? {} : { cursor: held.nextCursor },
        });
        if (data === undefined) {
          if (problemStatus(error) === 404) setGone(true);
          else setFailure(problemMessage(error));
          return;
        }
        setList({
          name: data.clientName?.trim() || 'Unnamed app',
          changes: [...(held?.changes ?? []), ...data.changes],
          carried: held?.carried ?? noHeads,
          nextCursor: data.nextCursor,
        });
      } catch {
        setFailure('The changes could not be read. Try again.');
      } finally {
        setReading(false);
      }
    },
    [grantId],
  );
  useEffect(() => {
    void read(null);
  }, [read]);

  /** Undoes the rows one after the other, because one undo can move links. */
  async function undo(chosen: readonly AppRun[]): Promise<void> {
    if (list === null || busy) return;
    setBusy(true);
    setFailure('');
    setNotice('');
    let held = list;
    let stale = false;
    const undone: string[] = [];
    const problems: string[] = [];
    for (const { newest } of chosen) {
      const run = appRuns(held.changes).find(
        (item) => item.newest.revisionId === newest.revisionId,
      );
      if (run === undefined) continue;
      const outcome = await undoRun(run, deviceId).catch((): UndoOutcome => ({
        ok: false,
        stale: true,
        message: 'The server did not answer. Try again.',
      }));
      if (!outcome.ok) {
        problems.push(`${runName(run)}: ${outcome.message}`);
        stale ||= outcome.stale;
        continue;
      }
      undone.push(runName(run));
      held = {
        ...held,
        ...afterUndo(held.changes, held.carried, run, outcome.revisions),
      };
      setList(held);
    }
    if (undone.length > 0) requestSync();
    setNotice(undoneText(undone));
    setFailure(problems.join(' '));
    if (stale) await read(null);
    setBusy(false);
  }

  return {
    list,
    gone,
    failure,
    notice,
    reading,
    busy,
    undo,
    readFirst: () => {
      setFailure('');
      void read(null);
    },
    readMore: () => {
      setFailure('');
      void read(list);
    },
  };
}
