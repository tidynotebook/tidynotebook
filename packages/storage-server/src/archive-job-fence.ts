import type { ArchiveJobFence } from '@tidynotebook/core';
import type pg from 'pg';

export const holdArchiveJob =
  'select public.notesapp_hold_archive_job($1, $2) as held';

export class ArchiveCommitUnknownError extends Error {
  constructor() {
    super(
      'The server could not confirm which files were saved. Check the workspace before you import again.',
    );
    this.name = 'ArchiveCommitUnknownError';
  }
}

export async function assertArchiveJobFence(
  client: pg.PoolClient,
  accountId: string,
  fence: ArchiveJobFence,
): Promise<void> {
  const result = await client.query<{ held: boolean }>(holdArchiveJob, [
    fence.id,
    accountId,
  ]);
  if (result.rows[0]?.held !== true) fence.lost();
}
