/** The notes that are about the same things as the open note. */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { Button, Inset, Stack } from '@tidynotebook/ui';
import { relatedNotice, relatedReason } from '../../lib/related-words.ts';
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
 * Reads the related notes one time, and again only while the device still
 * parses its notes. A list that followed each key would move while a person
 * writes.
 */
function useRelatedNotes(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  fileId: string,
): { readonly state: RelatedState; readonly retry: () => void } {
  const [state, setState] = useState<RelatedState>('reading');
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  useEffect(() => {
    let ended = false;
    let stop = (): void => {};
    const fail = (): void => {
      if (!ended) setState('failed');
    };
    setState('reading');
    void loadDeviceSearch()
      .then((search) => {
        const ask = async (): Promise<void> => {
          const before = search.deviceSearchStaleCount();
          await search.prepareDeviceSearch(
            deviceNotesOf(store, accountId, workspaceId),
          );
          const answer = await search.relatedOnDevice(fileId, mostNotes);
          if (ended) return;
          setState(answer);
          stop();
          if (answer.complete) return;
          const again = (): void => void ask().catch(fail);
          if (search.deviceSearchStaleCount() === before)
            stop = search.onDeviceSearchStale(again);
          else again();
        };
        return ask();
      })
      .catch(fail);
    return () => {
      ended = true;
      stop();
    };
  }, [store, accountId, workspaceId, fileId, attempt]);
  return { state, retry };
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
  const { notes } = useFiles();
  const { state, retry } = useRelatedNotes(
    store,
    accountId,
    workspaceId,
    fileId,
  );
  if (state === 'failed')
    return (
      <Stack gap={2}>
        <p className="m-0 text-secondary text-muted">
          The related notes did not load.
        </p>
        <Button variant="secondary" size="compact" onClick={retry}>
          Try again
        </Button>
      </Stack>
    );
  const reading =
    state === 'reading' || (!state.complete && state.notes.length === 0);
  const text = reading
    ? 'Looking for related notes...'
    : relatedNotice({
        rows: state.notes.length,
        missing: notes.filter((note) => !state.holds.has(note.fileId)).length,
      });
  return (
    <Stack gap={2}>
      <p className="m-0 text-secondary text-muted" role="status">
        {text}
      </p>
      {reading || state.notes.length === 0 ? null : (
        <Inset pad={0} as="ul" className="list-none" aria-label="Related notes">
          {state.notes.map((note) => (
            <NoteLinkRow
              key={note.fileId}
              workspaceId={workspaceId}
              fileId={note.fileId}
              path={note.path}
              detail={relatedReason(note)}
            />
          ))}
        </Inset>
      )}
    </Stack>
  );
}
