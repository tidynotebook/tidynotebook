/** The notes that are about the same things as the open note. */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { Button, Inset, Stack } from '@tidynotebook/ui';
import { relatedView } from '../../lib/related-words.ts';
import type { DeviceRelated } from '../../shell/device-search.ts';
import {
  deviceNotesOf,
  loadDeviceSearch,
} from '../../shell/device-search-loader.ts';
import { useFiles } from '../../shell/files-context.ts';
import { NoteLinkRow } from './note-link-row.tsx';

const mostNotes = 6;

type RelatedState = 'reading' | 'failed' | DeviceRelated;

/**
 * Reads the related notes one time, and again only while an answer can lack a
 * note. A list that followed each key would move while a person writes.
 */
function useRelatedNotes(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  fileId: string,
) {
  const { notes } = useFiles();
  const [state, setState] = useState<RelatedState>('reading');
  const turn = useRef(0);
  const ask = useCallback((): void => {
    const mine = (turn.current += 1);
    const settle = (next: RelatedState): void => {
      if (turn.current === mine) setState(next);
    };
    loadDeviceSearch()
      .then(async (search) => {
        await search.prepareDeviceSearch(
          deviceNotesOf(store, accountId, workspaceId),
        );
        settle(await search.relatedOnDevice(fileId, mostNotes));
      })
      .catch(() => settle('failed'));
  }, [store, accountId, workspaceId, fileId]);
  const start = useCallback((): void => {
    setState('reading');
    ask();
  }, [ask]);
  useEffect(() => {
    start();
    return () => {
      turn.current += 1;
    };
  }, [start]);

  const view = useMemo(
    () => (typeof state === 'string' ? null : relatedView(state, notes)),
    [state, notes],
  );
  const waits = view?.waits === true;
  useEffect(() => {
    if (!waits) return;
    let ended = false;
    let stop = (): void => {};
    void loadDeviceSearch().then((search) => {
      if (ended) return;
      stop = search.onDeviceSearchStale(ask);
      // A change that came before the listener asks for itself.
      ask();
    });
    return () => {
      ended = true;
      stop();
    };
  }, [waits, ask]);
  return { view, failed: state === 'failed', start };
}

export function RelatedNotes({
  store,
  accountId,
  workspaceId,
  fileId,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
}): ReactNode {
  const { view, failed, start } = useRelatedNotes(
    store,
    accountId,
    workspaceId,
    fileId,
  );
  if (failed)
    return (
      <Stack gap={2}>
        <p className="m-0 text-secondary text-muted">
          The related notes did not load.
        </p>
        <Button variant="secondary" size="compact" onClick={start}>
          Try again
        </Button>
      </Stack>
    );
  return (
    <Stack gap={2}>
      <p className="m-0 text-secondary text-muted" role="status">
        {view?.text ?? 'Reading your notes…'}
      </p>
      {view === null || view.rows.length === 0 ? null : (
        <Inset pad={0} as="ul" className="list-none" aria-label="Related notes">
          {view.rows.map((note) => (
            <NoteLinkRow
              key={note.fileId}
              workspaceId={workspaceId}
              fileId={note.fileId}
              path={note.path}
              detail={note.reason}
              twin={note.twin}
            />
          ))}
        </Inset>
      )}
    </Stack>
  );
}
