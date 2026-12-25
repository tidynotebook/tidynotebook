/**
 * The renames of the tags of each workspace, and the steps that this page runs.
 *
 * They live outside the components, so a rename goes on while the person uses
 * another page of the app.
 */
import {
  listTagRenames,
  startTagRename,
  stepTagRename,
  type TagRename,
} from '@tidynotebook/api-client';
import { problemMessage } from '../../app/problem-message.ts';
import { problemStatus } from '../../lib/problem-text.ts';
import {
  isOpen,
  runSteps,
  type RenameAction,
  type StepAnswer,
} from '../../lib/tag-rename.ts';

export type RenamesState = {
  /** The newest first, or `null` before the first answer. */
  readonly renames: readonly TagRename[] | null;
  /** The rename whose steps this page sends now. */
  readonly working: string | null;
  /** The renames that this page worked on since it opened. */
  readonly mine: ReadonlySet<string>;
  /** An open rename that did not move between two reads. */
  readonly stopped: boolean;
  /** Why the steps of a rename stopped before their end. */
  readonly failure: {
    readonly renameId: string;
    readonly message: string;
  } | null;
};

const nothing: RenamesState = {
  renames: null,
  working: null,
  mine: new Set(),
  stopped: false,
  failure: null,
};

const unread = 'The server could not be reached. Try again.';

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

async function sendStep(
  workspaceId: string,
  renameId: string,
  action: RenameAction,
): Promise<StepAnswer> {
  try {
    const { data, error } = await stepTagRename({
      path: { workspaceId, renameId },
      body: { action },
    });
    if (data !== undefined) return { kind: 'rename', rename: data };
    const status = problemStatus(error);
    return status === null || status === 429 || status >= 500
      ? { kind: 'later' }
      : { kind: 'refused', message: problemMessage(error) };
  } catch {
    return { kind: 'later' };
  }
}

/** The renames of one workspace, for one account. */
export function createRenameRuns(workspaceId: string) {
  let state = nothing;
  let wanted: RenameAction = 'rename';
  const listeners = new Set<() => void>();

  function set(change: Partial<RenamesState>): void {
    state = { ...state, ...change };
    for (const listener of [...listeners]) listener();
  }

  function show(rename: TagRename): void {
    const others = (state.renames ?? []).filter(
      ({ renameId }) => renameId !== rename.renameId,
    );
    set({
      renames: [rename, ...others].sort((one, two) =>
        two.startedAt.localeCompare(one.startedAt),
      ),
    });
  }

  /** Completes a rename, or undoes it, and tells `changed` at the end. */
  async function run(
    renameId: string,
    action: RenameAction,
    changed: () => void,
  ): Promise<void> {
    if (state.working === null || state.working === renameId) wanted = action;
    if (state.working !== null) return;
    set({
      working: renameId,
      mine: new Set([...state.mine, renameId]),
      stopped: false,
      failure: null,
    });
    const problem = await runSteps({
      step: (next) => sendStep(workspaceId, renameId, next),
      wanted: () => wanted,
      show,
      wait,
    });
    set({
      working: null,
      stopped: problem !== null,
      failure: problem === null ? null : { renameId, message: problem },
    });
    if (problem !== null) void read();
    changed();
  }

  /** Reads the list again. An open rename that did not move has stopped. */
  async function read(): Promise<void> {
    if (state.working !== null) return;
    const before = state.renames?.find(isOpen);
    const { data } = await listTagRenames({ path: { workspaceId } }).catch(
      () => ({ data: undefined }),
    );
    if (data === undefined || state.working !== null) return;
    const open = data.renames.find(isOpen);
    set({
      renames: data.renames,
      stopped:
        before !== undefined && JSON.stringify(before) === JSON.stringify(open),
    });
  }

  /** Starts a rename, and gives a sentence when the server refuses it. */
  async function start(
    rename: Pick<TagRename, 'renameId' | 'from' | 'to'>,
    changed: () => void,
  ): Promise<string | null> {
    const { renameId, from, to } = rename;
    try {
      const { data, error } = await startTagRename({
        path: { workspaceId },
        body: { renameId, from, to },
      });
      if (data === undefined) return problemMessage(error);
      show(data);
      void run(renameId, 'rename', changed);
      return null;
    } catch {
      return unread;
    }
  }

  return {
    state: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read,
    start,
    run,
  };
}

export type RenameRuns = ReturnType<typeof createRenameRuns>;

const runsByWorkspace = new Map<string, RenameRuns>();

export function renameRunsOf(
  accountId: string,
  workspaceId: string,
): RenameRuns {
  const key = `${accountId}/${workspaceId}`;
  const known = runsByWorkspace.get(key);
  if (known !== undefined) return known;
  const runs = createRenameRuns(workspaceId);
  runsByWorkspace.set(key, runs);
  return runs;
}
