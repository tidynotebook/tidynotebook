import type { ArchiveJobFence } from '@notesapp/core';
import type pg from 'pg';

export const holdArchiveJob =
  'select public.notesapp_hold_archive_job($1, $2) as held';

export async function assertArchiveJobFence(
  client: pg.PoolClient,
  accountId: string,
  fence: ArchiveJobFence,
): Promise<void> {
  fence.assertHeld();
  const result = await client.query<{ held: boolean }>(holdArchiveJob, [
    fence.id,
    accountId,
  ]);
  if (result.rows[0]?.held !== true) fence.lost();
  fence.assertHeld();
}
