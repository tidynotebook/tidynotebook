import type pg from 'pg';
import {
  fail,
  ok,
  type Actor,
  type AcceptedInput,
  type Result,
} from '@tidynotebook/core';
import { updateActors } from '@tidynotebook/note-document';

/** The most rows of one insert, which keep it below the statement timeout. */
const contributorsPerInsert = 10_000;

export async function writeContributors(
  client: pg.PoolClient,
  workspaceId: string,
  actor: Actor,
  input: AcceptedInput,
): Promise<Result<void>> {
  const rows: { readonly revisionId: string; readonly accountId: string }[] =
    [];
  for (const revision of input.revisions) {
    const document = revision.contribution;
    const contributors = new Set<string>();
    if (document !== undefined) {
      const { clientIds, deletes } = updateActors(
        document.update,
        document.beforeVector,
        document.beforeObserved,
      );
      if (deletes) contributors.add(actor.accountId);
      const bindings =
        clientIds.length === 0
          ? []
          : (
              await client.query(
                `select client_id, account_id, can_write from note_client_bindings
        where workspace_id = $1 and file_id = $2 and epoch = $3 and client_id = any($4::bigint[])`,
                [workspaceId, revision.fileId, document.epoch, clientIds],
              )
            ).rows;
      const byClient = new Map(
        bindings.map((binding) => [Number(binding.client_id), binding]),
      );
      if (bindings.some((binding) => !binding.can_write))
        return fail('invalid_content', [revision.fileId]);
      const unbound = clientIds.filter((id) => !byClient.has(id));
      if (unbound.length > 0) {
        await client.query(
          `insert into note_client_bindings (workspace_id, file_id, epoch, client_id, account_id, can_write)
          select $1, $2, $3, ids.client_id, $4, true from unnest($5::bigint[]) ids(client_id)
          on conflict do nothing`,
          [
            workspaceId,
            revision.fileId,
            document.epoch,
            actor.accountId,
            unbound,
          ],
        );
      }
      for (const id of clientIds)
        contributors.add(byClient.get(id)?.account_id ?? actor.accountId);
    }
    if (contributors.size === 0) contributors.add(actor.accountId);
    for (const accountId of contributors)
      rows.push({ revisionId: revision.id, accountId });
  }
  for (let from = 0; from < rows.length; from += contributorsPerInsert) {
    const part = rows.slice(from, from + contributorsPerInsert);
    await client.query(
      `insert into revision_contributors (workspace_id, revision_id, account_id)
      select $1, added.revision_id, added.account_id
        from unnest($2::uuid[], $3::uuid[]) as added(revision_id, account_id)`,
      [
        workspaceId,
        part.map(({ revisionId }) => revisionId),
        part.map(({ accountId }) => accountId),
      ],
    );
  }

  return ok(undefined);
}
