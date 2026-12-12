import {
  fail,
  ok,
  syncRetentionDays,
  type ChangePosition,
  type ChangeSummary,
  type ChangeSummaryPage,
  type ChangeSummaryQuery,
  type Result,
} from '@tidynotebook/core';
import type { RepositoryContext } from './context.ts';
import { changeSummaries } from '../key-lookup-queries.ts';

type ChangeRow = {
  cursor: string;
  kind: NonNullable<ChangePosition['tail']>['kind'];
  id: string;
  at: Date;
  deleted: boolean;
  version: string | null;
  path: string | null;
  file_kind: 'note' | 'attachment' | null;
  task_id: string | null;
  title: string | null;
  revision: number | null;
  state: 'open' | 'completed' | null;
  completion_id: string | null;
  occurrence_id: string | null;
};

function summarize(row: ChangeRow): ChangeSummary {
  const at = row.at.toISOString();
  if (row.kind === 'file') {
    if (row.version === null || row.path === null)
      return { kind: 'file_purge', fileId: row.id, at };
    return {
      kind: row.file_kind ?? 'note',
      fileId: row.id,
      at,
      version: row.version,
      path: row.path,
      deleted: row.deleted,
    };
  }
  return {
    kind: row.kind,
    taskId: row.task_id ?? row.id,
    at,
    ...(row.kind === 'task' ? { deleted: row.deleted } : {}),
    ...(row.title === null ? {} : { title: row.title }),
    ...(row.revision === null ? {} : { revision: row.revision }),
    ...(row.state === null ? {} : { state: row.state }),
    ...(row.completion_id === null ? {} : { completionId: row.completion_id }),
    ...(row.occurrence_id === null ? {} : { occurrenceId: row.occurrence_id }),
  };
}

export async function readChangeSummaries(
  { client, workspaceId }: RepositoryContext,
  { after, since, areas, limit }: ChangeSummaryQuery,
): Promise<Result<ChangeSummaryPage>> {
  const state = await client.query<{
    high: string;
    oldest: string | null;
    now: Date;
  }>(
    `select last_cursor as high, transaction_timestamp() as now,
      (select min(cursor) from sync_changes where workspace_id=$1) as oldest
      from workspace_cursors where workspace_id=$1`,
    [workspaceId],
  );
  const bounds = state.rows[0];
  if (!bounds) return fail('not_found');
  const latest = { cursor: bounds.high };
  if (!after && since === null)
    return ok({ changes: [], next: latest, hasMore: false });

  if (since !== null) {
    const time = Date.parse(since);
    if (!Number.isFinite(time) || time > bounds.now.getTime())
      return fail('invalid_content');
    if (time < bounds.now.getTime() - syncRetentionDays * 86_400_000)
      return fail('snapshot_required');
  }
  if (after) {
    const cursor = BigInt(after.cursor);
    const high = BigInt(bounds.high);
    const first = bounds.oldest === null ? high + 1n : BigInt(bounds.oldest);
    if (cursor > high) return fail('invalid_content');
    if (cursor + (after.tail ? 0n : 1n) < first)
      return fail('snapshot_required');
  }

  const result = await client.query<ChangeRow>(changeSummaries, [
    workspaceId,
    after?.cursor ?? null,
    after?.tail?.kind ?? null,
    after?.tail?.id ?? null,
    since,
    areas.notes,
    areas.tasks,
    limit + 1,
  ]);
  const rows = result.rows.slice(0, limit);
  const last = rows.at(-1);
  const hasMore = result.rows.length > limit;
  return ok({
    changes: rows.map(summarize),
    next:
      hasMore && last
        ? { cursor: last.cursor, tail: { kind: last.kind, id: last.id } }
        : latest,
    hasMore,
  });
}
