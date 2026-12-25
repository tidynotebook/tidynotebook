/** Exports one folder as a ZIP file and tells what is not in it. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Meter,
  Notice,
} from '@tidynotebook/ui';
import { save } from './export.ts';
import { readServerPicture, readServerText } from './folder-reads.ts';
import {
  FolderExportRefusedError,
  folderZipName,
  makeFolderZip,
  type FolderNote,
  type FolderZip,
  type FolderZipPorts,
} from './folder-zip.ts';

const titleId = 'export-folder-title';

type State =
  | {
      readonly step: 'running';
      readonly phase: 'notes' | 'pictures';
      readonly done: number;
      readonly total: number;
    }
  | { readonly step: 'incomplete'; readonly zip: FolderZip }
  | {
      readonly step: 'failed';
      readonly problem: string;
      readonly canRetry: boolean;
    };

const start: State = { step: 'running', phase: 'notes', done: 0, total: 0 };

function portsOf(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  signal: AbortSignal,
  progress: FolderZipPorts['progress'],
): FolderZipPorts {
  return {
    signal,
    progress,
    listFiles: () => store.listLocalFiles(accountId, workspaceId),
    readText: async (fileId) => {
      const held = await store
        .readCachedNote(accountId, workspaceId, fileId)
        .catch(() => null);
      return held === null || held.deleted
        ? readServerText(workspaceId, fileId, signal)
        : held.text;
    },
    readPicture: (revisionId) =>
      readServerPicture(workspaceId, revisionId, signal),
  };
}

function Progress({
  state: { phase, done, total },
}: {
  readonly state: Extract<State, { step: 'running' }>;
}): ReactNode {
  return (
    <DialogBody>
      <Meter
        kind="progress"
        label="Export"
        value={total === 0 ? 0 : Math.floor((done / total) * 100)}
        max={100}
        text={
          total === 0
            ? 'Reading the notes'
            : `Reading the ${phase}: ${String(done)} of ${String(total)}`
        }
      />
      <p className="text-secondary text-muted">
        Keep this window open until the file is ready. A folder with many
        pictures can take a few minutes.
      </p>
    </DialogBody>
  );
}

export function ExportFolderDialog({
  open,
  onClose,
  store,
  accountId,
  workspaceId,
  folder,
  notes,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly store: LocalStore | null;
  readonly accountId: string | null;
  readonly workspaceId: string;
  readonly folder: string;
  readonly notes: readonly FolderNote[];
}): ReactNode {
  const [state, setState] = useState<State>(start);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef({ notes, onClose });
  latest.current = { notes, onClose };

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    const { signal } = request;
    setState(start);
    if (store === null || accountId === null) {
      setState({
        step: 'failed',
        problem: 'Local storage is unavailable, so the export did not start.',
        canRetry: false,
      });
      return;
    }
    makeFolderZip(
      folder,
      latest.current.notes,
      portsOf(store, accountId, workspaceId, signal, (phase, done, total) => {
        if (!signal.aborted) setState({ step: 'running', phase, done, total });
      }),
    ).then(
      (zip) => {
        if (signal.aborted) return;
        if (zip.left.length > 0) {
          setState({ step: 'incomplete', zip });
          return;
        }
        save(zip.file, folderZipName(folder));
        latest.current.onClose();
      },
      (error: unknown) => {
        if (signal.aborted) return;
        // The reads that still run have no use now.
        request.abort();
        const refused = error instanceof FolderExportRefusedError;
        setState({
          step: 'failed',
          problem: refused
            ? error.message
            : 'The export did not finish. Check the connection and try again.',
          canRetry: !refused,
        });
      },
    );
    return () => request.abort();
  }, [open, store, accountId, workspaceId, folder, attempt]);

  const again = (): void => setAttempt(attempt + 1);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Export folder"
      titleId={titleId}
    >
      {state.step === 'running' ? <Progress state={state} /> : null}
      {state.step === 'failed' ? (
        <>
          <DialogBody>
            <Notice tone="problem" message={state.problem} />
          </DialogBody>
          <DialogFooter>
            {state.canRetry ? (
              <Button onClick={again}>Try again</Button>
            ) : (
              <Button onClick={onClose}>Close</Button>
            )}
          </DialogFooter>
        </>
      ) : null}
      {state.step === 'incomplete' ? (
        <>
          <DialogBody>
            {state.zip.left.map((line) => (
              <Notice key={line} message={line} />
            ))}
          </DialogBody>
          <DialogFooter preserveSecondary>
            <Button variant="secondary" onClick={again}>
              Try again
            </Button>
            <Button
              onClick={() => {
                save(state.zip.file, folderZipName(folder));
                onClose();
              }}
            >
              Save the file
            </Button>
          </DialogFooter>
        </>
      ) : null}
    </Dialog>
  );
}
