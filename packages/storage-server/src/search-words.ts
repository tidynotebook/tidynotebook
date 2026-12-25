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

const changesPerRun = 300;

/** One short run over all workspaces. It answers whether more work waits. */
export async function settleSome(client: pg.PoolClient): Promise<boolean> {
  const previous = await setQueryWorkload(client, 'changeset', false);
  try {
    const { rows } = await client.query(
      'select public.notesapp_settle_search_words($1) as settled /* not null: settled */',
      [changesPerRun],
    );
    return rows[0]?.settled ?? false;
  } finally {
    await restoreQueryWorkload(client, previous, false);
  }
}

/**
 * Settles the changes that wait. It ends at once while another server does
 * this work. No error of this work and no answer names a word.
 */
export async function settleSearchWords(
  withClient: <T>(run: (client: pg.PoolClient) => Promise<T>) => Promise<T>,
): Promise<void> {
  while (await withClient(settleSome));
}
