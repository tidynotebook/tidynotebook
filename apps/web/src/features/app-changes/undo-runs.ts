import {
  afterUndo,
  appRuns,
  runName,
  runStates,
  type AppChangeList,
  type AppRun,
} from '../../lib/app-changes.ts';
import type { UndoOutcome } from './undo-run.ts';

export type UndoneRuns<List> = {
  readonly list: List;
  /** The names of the notes that are as before now. */
  readonly undone: readonly string[];
  readonly problems: readonly string[];
  /** The list does not show the present state of each note. */
  readonly stale: boolean;
};

/**
 * Undoes rows one after the other, because one undo can write the links of
 * another note of the list.
 *
 * Each row is read again from the list that the last undo left. When a person
 * changed the note in the meantime, that list says so, and the row stays.
 */
export async function undoRuns<List extends AppChangeList>(
  start: List,
  /** The newest version of each row. */
  chosen: readonly string[],
  undoOne: (run: AppRun) => Promise<UndoOutcome>,
  onStep: (list: List) => void,
): Promise<UndoneRuns<List>> {
  let list = start;
  let stale = false;
  const undone: string[] = [];
  const problems: string[] = [];
  for (const id of chosen) {
    const runs = appRuns(list.changes);
    const run = runs.find(({ newest }) => newest.revisionId === id);
    if (run === undefined) continue;
    const state = runStates(runs, list.carried).get(id);
    if (state === 'undone') continue;
    if (state !== 'ready') {
      problems.push(
        `${runName(run)}: Somebody changed the note after the app, so it stays as it is. See its version history.`,
      );
      continue;
    }
    const outcome = await undoOne(run);
    if (!outcome.ok) {
      problems.push(`${runName(run)}: ${outcome.message}`);
      stale ||= outcome.stale;
      if (outcome.unanswered === true) break;
      continue;
    }
    undone.push(runName(run));
    list = afterUndo(list, run, outcome.revisions);
    onStep(list);
  }
  return { list, undone, problems, stale };
}
