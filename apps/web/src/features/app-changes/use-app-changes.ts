import { useCallback, useEffect, useState } from 'react';
import { listConnectedAppChanges } from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { useLocalStore } from '../../app/store.ts';
import { useRequestSync } from '../../app/sync.ts';
import {
  appRuns,
  dayIsRead,
  goesOn,
  statesAreKnown,
  type AppChangeList,
  type AppRun,
} from '../../lib/app-changes.ts';
import { problemStatus } from '../../lib/problem-text.ts';
import { readPages } from './read-pages.ts';
import { undoRun } from './undo-run.ts';
import { undoRuns } from './undo-runs.ts';

/** The largest page of the operation, for changes that an undo must know. */
const fullPage = 100;

function undoneText(names: readonly string[]): string {
  if (names.length === 0) return '';
  const what =
    names.length === 1
      ? `The changes to “${names[0] ?? ''}” are`
      : `The changes to ${String(names.length)} notes are`;
  return `${what} undone. Version history has the earlier versions.`;
}

const rowsOf = (list: AppChangeList | null): number =>
  list === null ? 0 : appRuns(list.changes).length;

/** Whether the list holds each change of these rows. */
function holdsAll(list: AppChangeList, ids: ReadonlySet<string>): boolean {
  return !appRuns(list.changes).some(
    (run) => ids.has(run.newest.revisionId) && goesOn(run, list),
  );
}

/** The changes of one app, and the undo of some of them. */
export function useAppChanges(grantId: string) {
  const [list, setList] = useState<AppChangeList | null>(null);
  const [name, setName] = useState('');
  const [gone, setGone] = useState(false);
  const [failure, setFailure] = useState('');
  const [notice, setNotice] = useState('');
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestSync = useRequestSync();
  const deviceId = useLocalStore().store?.deviceId ?? 'web-device';

  /** Reads older pages until the list has enough. Null tells of a failure. */
  const read = useCallback(
    async (
      from: AppChangeList | null,
      enough: (list: AppChangeList) => boolean,
      limit?: number,
    ): Promise<AppChangeList | null> => {
      setReading(true);
      try {
        return await readPages(
          from,
          enough,
          async (cursor) => {
            const { data, error } = await listConnectedAppChanges({
              path: { grantId },
              query: {
                ...(cursor === null ? {} : { cursor }),
                ...(limit === undefined ? {} : { limit }),
              },
            });
            if (data === undefined) {
              if (problemStatus(error) === 404) setGone(true);
              else setFailure((text) => joinText(text, problemMessage(error)));
              return null;
            }
            setName(data.clientName?.trim() || 'Unnamed app');
            return data;
          },
          setList,
        );
      } catch {
        setFailure((text) =>
          joinText(text, 'The changes could not be read. Try again.'),
        );
        return null;
      } finally {
        setReading(false);
      }
    },
    [grantId],
  );
  const readFirst = useCallback(
    () => read(null, (held) => rowsOf(held) > 0 && statesAreKnown(held)),
    [read],
  );
  useEffect(() => {
    void readFirst();
  }, [readFirst]);

  /** Reads the rest of one row, so that it shows all that the app did. */
  async function readRow(run: AppRun): Promise<void> {
    if (list === null || busy || reading) return;
    setFailure('');
    const ids = new Set([run.newest.revisionId]);
    await read(list, (held) => holdsAll(held, ids), fullPage);
  }

  /** Reads the rest of one day, and tells if the list has all of it. */
  async function readDay(day: string): Promise<boolean> {
    if (list === null || busy || reading) return false;
    setFailure('');
    const full = await read(list, (held) => dayIsRead(day, held), fullPage);
    return full !== null;
  }

  async function undo(chosen: readonly AppRun[]): Promise<void> {
    if (list === null || busy || reading) return;
    setBusy(true);
    setFailure('');
    setNotice('');
    const ids = chosen.map(({ newest }) => newest.revisionId);
    const known = new Set(ids);
    const full = await read(list, (held) => holdsAll(held, known), fullPage);
    if (full !== null) {
      const { undone, problems, stale } = await undoRuns(
        full,
        ids,
        (run) => undoRun(run, deviceId),
        setList,
      );
      if (undone.length > 0) requestSync();
      setNotice(undoneText(undone));
      setFailure(problems.join(' '));
      if (stale) await readFirst();
    }
    setBusy(false);
  }

  return {
    list,
    name,
    gone,
    failure,
    notice,
    reading,
    busy,
    undo,
    readRow,
    readDay,
    readFirst: () => {
      setFailure('');
      void readFirst();
    },
    readMore: () => {
      const rows = rowsOf(list);
      setFailure('');
      void read(list, (held) => rowsOf(held) > rows && statesAreKnown(held));
    },
  };
}

function joinText(...parts: readonly string[]): string {
  return parts.filter((part) => part !== '').join(' ');
}
