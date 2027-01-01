import { Stack, Inset, Button } from '@tidynotebook/ui';
/**
 * The notes that link to the open note.
 *
 * The accepted index on the server is the authority, and this device derives
 * its own answer from the note bodies it already holds, so the panel answers
 * with no connection. The two answers merge, and the panel marks the list when
 * only this device answered.
 *
 * The panel never reports an empty list for a read that did not happen. With no
 * answer at all it says so and offers one action.
 */
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { listBacklinks } from '@tidynotebook/api-client';
import { localBacklinks, type LocalStore } from '@tidynotebook/sync';

import { useFiles } from '../../shell/files-context.ts';
import {
  backlinksEmptyMessage,
  backlinksState,
  serverBacklinkRead,
  serverBacklinkRows,
  type BacklinkRow,
  type BacklinksState,
  type ServerBacklinkRead,
} from './backlink-rows.ts';
import { NoteLinkRow } from './note-link-row.tsx';
import { useOnline } from './use-online.ts';

/** Reads the notes that link to one note, from this device and the server. */
function useBacklinks(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  fileId: string,
  read: ServerBacklinkRead,
  notePath: string | undefined,
  attempt: number,
): BacklinksState {
  const [state, setState] = useState<BacklinksState>({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ kind: 'loading' });
    if (read === 'wait') return;
    // A request with no connection cannot answer, so the device answers alone
    // and the list is marked. A note that the server does not hold has no
    // server link, so nothing is asked. The hook reads again when either
    // fact changes, because `read` is one of its inputs.
    const server =
      read === 'ask'
        ? listBacklinks({
            path: { workspaceId, fileId },
            signal: controller.signal,
          })
            .then((answer) =>
              serverBacklinkRows({
                status: answer.response?.status ?? 0,
                rows:
                  answer.error !== undefined || answer.data === undefined
                    ? null
                    : answer.data.backlinks.map((item): BacklinkRow => ({
                        fileId: item.fileId,
                        path: item.path,
                      })),
              }),
            )
            .catch(() => null)
        : Promise.resolve(read === 'empty' ? [] : null);
    void server.then(async (serverRows) => {
      if (controller.signal.aborted) return;
      // Only drafts can add to the server's accepted link index.
      const draftsOnly =
        read === 'ask' && serverRows !== null && notePath !== undefined;
      const deviceRows = await store
        .listSearchFiles(
          accountId,
          workspaceId,
          draftsOnly,
          undefined,
          controller.signal,
        )
        .then((files) =>
          localBacklinks(fileId, files, {
            acceptedPath: draftsOnly ? notePath : undefined,
            signal: controller.signal,
          }),
        )
        .catch(() => null);
      if (!controller.signal.aborted)
        setState(backlinksState(serverRows, deviceRows));
    });
    return () => controller.abort();
  }, [store, accountId, workspaceId, fileId, read, notePath, attempt]);

  return state;
}

/** Lists notes that link to the open note. */
export function Backlinks({
  store,
  accountId,
  workspaceId,
  fileId,
  restoring,
  onRead,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  readonly restoring: boolean;
  /** Runs when the panel shows its answer. */
  readonly onRead: () => void;
}): ReactNode {
  const online = useOnline();
  const files = useFiles();
  const note = files.notes.find((item) => item.fileId === fileId);
  const read = serverBacklinkRead({
    known: note !== undefined || !files.loading,
    localOnly: note?.localOnly ?? false,
    restoring,
    online,
  });
  const [attempt, setAttempt] = useState(0);
  const state = useBacklinks(
    store,
    accountId,
    workspaceId,
    fileId,
    read,
    note?.path,
    attempt,
  );

  const isRead = state.kind !== 'loading';
  useLayoutEffect(() => {
    if (isRead) onRead();
  }, [isRead, onRead]);

  // Most notes have no link to them, so the space of that sentence is held.
  if (state.kind === 'loading')
    return (
      <p aria-hidden="true" className="invisible m-0 text-secondary">
        {backlinksEmptyMessage(!online, online)}
      </p>
    );
  if (state.kind === 'failed')
    return (
      <Stack gap={2} as="div">
        <p className="m-0 text-secondary text-muted">
          The links to this note did not load.
        </p>
        <Button
          variant="secondary"
          size="compact"
          onClick={(): void => {
            setAttempt((value) => value + 1);
          }}
        >
          Try again
        </Button>
      </Stack>
    );
  if (state.rows.length === 0)
    return (
      <p className="m-0 text-secondary text-muted">
        {backlinksEmptyMessage(state.partial, online)}
      </p>
    );
  return (
    <Stack gap={2} as="div">
      {state.partial ? (
        <p className="m-0 text-secondary text-muted">
          These links come from this device.
        </p>
      ) : null}
      <Inset pad={0} as="ul" className="list-none">
        {state.rows.map((item) => (
          <NoteLinkRow
            key={item.fileId}
            workspaceId={workspaceId}
            fileId={item.fileId}
            path={item.path}
          />
        ))}
      </Inset>
    </Stack>
  );
}
