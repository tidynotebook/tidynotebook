import {
  authorize,
  fail,
  ok,
  type ObservedTaskTrash,
  type Result,
} from '@notesapp/core';
import { mutationReceipts } from '../schema.ts';
import { emitSyncRows } from '../snapshots.ts';
import type { RepositoryContext } from './context.ts';
import { membershipRepository } from './membership-repository.ts';

export async function purgeObservedTasks(
  ctx: RepositoryContext,
  mutationId: string,
  digest: string,
  entries: readonly ObservedTaskTrash[],
): Promise<Result<{ taskIds: readonly string[] }>> {
  const { actor, workspaceId, client, db } = ctx;
  const role = await membershipRepository(ctx).role(actor.accountId);
  if (!role || !authorize(actor, workspaceId, role, 'purge').ok)
    return fail('forbidden');
  const receipts = await client.query<{
    request_digest: string;
    result: { taskIds: string[] } | null;
  }>(
    "select request_digest,outcome->'emptiedTaskTrash' as result from mutation_receipts where workspace_id=$1 and actor_account_id=$2 and mutation_id=$3",
    [workspaceId, actor.accountId, mutationId],
  );
  const previous = receipts.rows[0];
  if (previous)
    return previous.request_digest === digest && previous.result
      ? ok(previous.result)
      : fail('mutation_reused');
  const removed = await client.query<{ id: string }>(
    `delete from tasks t using unnest($2::uuid[], $3::uuid[]) as observed(id,token)
    where t.workspace_id=$1 and t.id=observed.id and t.trashed_at is not null and t.trash_token=observed.token returning t.id`,
    [
      workspaceId,
      entries.map((e) => e.taskId),
      entries.map((e) => e.trashToken),
    ],
  );
  const taskIds = removed.rows.map((row) => row.id).sort();
  await emitSyncRows(client, {
    workspaceId,
    entries: taskIds.map((taskId) => ({
      entityKind: 'task_purge',
      entityId: taskId,
      revisionId: null,
      deleted: true,
      payload: { kind: 'task_purge', taskId },
    })),
  });
  const result = { taskIds };
  await db
    .insert(mutationReceipts)
    .values({
      workspaceId,
      actorAccountId: actor.accountId,
      mutationId,
      requestDigest: digest,
      outcome: { emptiedTaskTrash: result },
    });
  return ok(result);
}
