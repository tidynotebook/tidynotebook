/**
 * The upkeep of `search_words`, the different words of each workspace.
 *
 * A change of a note writes its new and its removed words to
 * `search_word_changes`, and this work moves them to `search_words`. The hourly
 * maintenance runs it, so a word that no note holds goes soon after its note. The
 * refresh of the notes runs it too, because it changes many notes.
 */
import type pg from 'pg';
import { restoreQueryWorkload, setQueryWorkload } from './pool.ts';
import {
  isDatabaseTimeout,
  isDatabaseUnavailable,
} from './workspace-store/errors.ts';

/** The most words of one run. The database permits no more than this. */
const wordsPerRun = 20_000;

type WithClient = <T>(run: (client: pg.PoolClient) => Promise<T>) => Promise<T>;

/** Runs one statement with the time of a changeset. */
async function withLongLimit<T>(
  client: pg.PoolClient,
  run: () => Promise<T>,
): Promise<T> {
  const previous = await setQueryWorkload(client, 'changeset', false);
  try {
    return await run();
  } finally {
    await restoreQueryWorkload(client, previous, false);
  }
}

/** One short run over all workspaces. It answers whether more work waits. */
export const settleSome = (
  client: pg.PoolClient,
  words = wordsPerRun,
): Promise<boolean> =>
  withLongLimit(client, async () => {
    const { rows } = await client.query(
      'select public.notesapp_settle_search_words($1) as more /* not null: more */',
      [words],
    );
    return rows[0]?.more ?? false;
  });

/** Removes the words of some notes in Trash. It answers whether more wait. */
const dropSome = (client: pg.PoolClient): Promise<boolean> =>
  withLongLimit(client, async () => {
    const { rows } = await client.query(
      'select public.notesapp_drop_deleted_terms() as more /* not null: more */',
    );
    return rows[0]?.more ?? false;
  });

/**
 * Settles the changes that wait. A run that takes too long changes nothing, so
 * the next one takes fewer words, down to one change. A database that gives no
 * answer in time looks like a lost connection, so this gets the same new try.
 */
async function settleWaiting(
  withClient: WithClient,
  stopped: () => boolean,
): Promise<void> {
  let words = wordsPerRun;
  while (!stopped()) {
    const now = words;
    try {
      if (!(await withClient((client) => settleSome(client, now)))) return;
      words = Math.min(wordsPerRun, words * 2);
    } catch (error) {
      if (
        words === 1 ||
        !(isDatabaseTimeout(error) || isDatabaseUnavailable(error))
      )
        throw error;
      words = Math.max(1, Math.floor(words / 8));
    }
  }
}

/**
 * Brings the words up to the notes. It ends at once while another server does
 * this work, and after the present run once `stopped` is true. No error of this
 * work and no answer names a word.
 */
export async function settleSearchWords(
  withClient: WithClient,
  stopped: () => boolean = () => false,
): Promise<void> {
  try {
    while (!stopped() && (await withClient(dropSome)));
  } finally {
    await settleWaiting(withClient, stopped);
  }
}
