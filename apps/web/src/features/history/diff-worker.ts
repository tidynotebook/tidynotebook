/**
 * Line comparison in a Web Worker with a responsiveness budget.
 *
 * The history screen compares versions through {@link requestDiff} for one
 * pair and {@link requestDiffSeries} for a whole page of rows. The jsdiff
 * comparison itself lives in `@tidynotebook/editor` and runs inside the worker
 * below, so a large comparison never blocks typing or rendering. The worker
 * source is bundled from `diff-worker-impl.ts` through Vite's worker import;
 * the comparison result is already mapped to `DiffHunk` records when it
 * arrives. The budget rules are in `diff-budget.ts`.
 */
import type { DiffResult } from '@tidynotebook/editor';
import { compareInWorker, type DiffPair } from './diff-budget.ts';
import DiffWorker from './diff-worker-impl.ts?worker';

/** Compares a series of pairs: one outcome per pair, in their order. */
export function requestDiffSeries(
  pairs: readonly DiffPair[],
): Promise<readonly DiffResult[]> {
  return compareInWorker(pairs, () => new DiffWorker());
}

/**
 * Compares two texts line by line without blocking the caller.
 *
 * Resolves to complete hunks when the worker answers in budget, and to a
 * limit when the texts are too large, the worker exceeds its budget, or the
 * comparison itself gives up. Never rejects.
 */
export async function requestDiff(
  before: string,
  after: string,
): Promise<DiffResult> {
  const results = await requestDiffSeries([{ before, after }]);
  return results[0] ?? { kind: 'limit' };
}
