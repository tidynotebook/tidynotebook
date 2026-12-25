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
import { isShown } from '../../app/shown-account.ts';
import { problemCode, problemStatus } from '../../lib/problem-text.ts';
import {
  actionOf,
  isOpen,
  renameProblemText,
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
  /** The rename that this page started, until its message has the focus. */
  readonly started: string | null;
  /** An open rename that did not move between two reads. */
  readonly stopped: boolean;
  /** How many reads in a row found no change. */
  readonly still: number;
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
  started: null,
  stopped: false,
  still: 0,
  failure: null,
};

/** A step takes some seconds, so an answer after this time does not come. */
const stepMs = 30_000;

/** The sentence for a request of a rename that the server did not do. */
export const problemOf = (error: unknown, started = false): string =>
  renameProblemText(problemCode(error), problemStatus(error), started) ??
  problemMessage(error);

/** Sends one step. `signal` ends it, and the server can still complete it. */
export async function sendStep(
  workspaceId: string,
  renameId: string,
  action: RenameAction,
  signal: AbortSignal,
): Promise<StepAnswer> {
  try {
    const { data, error } = await stepTagRename({
      path: { workspaceId, renameId },
      body: { action },
      signal,
    });
    if (data !== undefined) return { kind: 'rename', rename: data };
    const status = problemStatus(error);
    return status === null || status === 0 || status === 429 || status >= 500
      ? { kind: 'later' }
      : { kind: 'refused', message: problemOf(error, true) };
  } catch {
    return { kind: 'later' };
  }
}

/** The renames of one workspace, for one account. */
export function createRenameRuns(accountId: string, workspaceId: string) {
  let state = nothing;
  let wanted: RenameAction = 'rename';
  /** Ends the request or the rest of now, so the next step comes at once. */
  let hurry = (): void => undefined;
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
    if (state.working !== null) {
      if (state.working !== renameId || wanted === action) return;
      wanted = action;
      hurry();
      return;
    }
    wanted = action;
    set({
      working: renameId,
      mine: new Set([...state.mine, renameId]),
      stopped: false,
      failure: null,
    });
    const problem = await runSteps({
      step: async (next) => {
        if (!isShown(accountId))
          return {
            kind: 'refused',
            message: 'The rename stopped when you signed out. Select Continue.',
          };
        const control = new AbortController();
        hurry = () => control.abort();
        const timer = setTimeout(hurry, stepMs);
        const answer = await sendStep(
          workspaceId,
          renameId,
          next,
          control.signal,
        );
        clearTimeout(timer);
        return answer;
      },
      wanted: () => wanted,
      show,
      wait: (ms) =>
        new Promise((resolve) => {
          hurry = resolve;
          setTimeout(resolve, ms);
        }),
    });
    set({
      working: null,
      stopped: problem !== null,
      still: 0,
      failure: problem === null ? null : { renameId, message: problem },
    });
    if (problem !== null && isShown(accountId)) void read(true);
    changed();
  }

  /**
   * Reads the list again. An open rename that did not move has stopped. The
   * last step of this page can fail after it changed some notes, so `ended`
   * tells that its rename has stopped too.
   */
  async function read(ended = false): Promise<void> {
    if (state.working !== null) return;
    const before = state.renames?.find(isOpen);
    const { data } = await listTagRenames({ path: { workspaceId } }).catch(
      () => ({ data: undefined }),
    );
    if (data === undefined || state.working !== null) return;
    const open = data.renames.find(isOpen);
    const stopped =
      before !== undefined &&
      open !== undefined &&
      (ended || JSON.stringify(before) === JSON.stringify(open));
    const complete = data.renames.some(
      (rename) =>
        rename.renameId === state.failure?.renameId &&
        !isOpen(rename) &&
        actionOf(rename) === wanted,
    );
    set({
      renames: data.renames,
      failure: complete ? null : state.failure,
      stopped,
      still: stopped ? state.still + 1 : 0,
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
      if (data === undefined) return problemOf(error);
      show(data);
      set({ started: renameId });
      void run(renameId, 'rename', changed);
      return null;
    } catch (error) {
      return problemOf(error);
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
    read: () => read(),
    start,
    run,
    /** The message of the started rename has the focus now. */
    settle: () => set({ started: null }),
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
  const runs = createRenameRuns(accountId, workspaceId);
  runsByWorkspace.set(key, runs);
  return runs;
}
