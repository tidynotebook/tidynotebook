import { useEffect, useRef, useState } from 'react';
import {
  addReadOnlyFolder,
  listReadOnlyFolders,
  removeReadOnlyFolder,
  type ReadOnlyFolder,
  type ReadOnlyFolders,
} from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { problemStatus } from '../../lib/problem-text.ts';

type Answer = {
  readonly data?: ReadOnlyFolders | undefined;
  readonly error?: unknown;
};

/** This setting is on the server only, so it does not wait on the device. */
const noConnection =
  'The server could not be reached. Nothing changed. Try again.';

/** A server from before this setting answers 404, and so does each new try. */
const serverTooOld =
  'This server cannot make a folder read-only yet. It needs a newer version of Tidy Notebook.';

async function ask(
  request: Promise<Answer>,
): Promise<readonly ReadOnlyFolder[] | string> {
  const { data, error } = await request.catch((failure: unknown): Answer => ({
    error: failure,
  }));
  if (data !== undefined) return data.folders;
  const status = problemStatus(error);
  if (status === 404) return serverTooOld;
  return status === null || status === 0 ? noConnection : problemMessage(error);
}

/** The read-only folders of a workspace, and how to add and remove one. */
export function useReadOnlyFolders(workspaceId: string) {
  const [folders, setFolders] = useState<readonly ReadOnlyFolder[] | null>(
    null,
  );
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [load, setLoad] = useState(0);
  const pending = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setFolders(null);
    setProblem('');
    void ask(listReadOnlyFolders({ path: { workspaceId } })).then((answer) => {
      if (cancelled) return;
      if (typeof answer === 'string') setProblem(answer);
      else setFolders(answer);
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, load]);

  async function change(request: () => Promise<Answer>): Promise<boolean> {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setProblem('');
    const answer = await ask(request());
    pending.current = false;
    setBusy(false);
    if (typeof answer === 'string') setProblem(answer);
    else setFolders(answer);
    return typeof answer !== 'string';
  }

  return {
    folders,
    problem,
    /** Whether a new try can load the folders. */
    canReload: folders === null && problem !== '' && problem !== serverTooOld,
    busy,
    dismiss: () => setProblem(''),
    reload: () => setLoad((count) => count + 1),
    add: (path: string) =>
      change(() =>
        addReadOnlyFolder({ path: { workspaceId }, body: { path } }),
      ),
    remove: (path: string) =>
      change(() =>
        removeReadOnlyFolder({ path: { workspaceId }, query: { path } }),
      ),
  };
}
