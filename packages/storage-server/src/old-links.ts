/**
 * The links of version 0.1.0, which name a note or an attachment by its
 * identifier: `/notes/<id>` and `/attachments/<id>`. The application still
 * opens them. The server changes each one to the path of its target, so other
 * apps can follow it too.
 */
import {
  commitChangeset,
  generateUUID,
  isOperationalError,
  verifyActor,
  workspaceText,
  type Actor,
  type WorkspaceStore,
  type WorkspaceTransaction,
} from '@tidynotebook/core';
import {
  MarkdownLimitError,
  type LegacyReferenceMap,
} from '@tidynotebook/markdown';
import type pg from 'pg';
import { readOldLinks, updateOldLinks, type OldLinks } from './note-parser.ts';
import { workspaceStoreInTransaction } from './workspace-store/transaction.ts';

type OldNote = {
  readonly file_id: string;
  readonly revision_id: string;
  readonly path: string;
  readonly markdown: string;
};

/** The present paths of the live notes and attachments that the links name. */
async function targetsOf(
  client: pg.PoolClient,
  workspaceId: string,
  { noteIds, attachmentIds }: OldLinks,
): Promise<LegacyReferenceMap> {
  const { rows } = await client.query(
    `select 'note' as kind, f.id, f.path
     from files f
     where f.workspace_id = $1 and f.id = any($2::uuid[])
       and f.kind = 'note' and not f.deleted
     union all
     select 'attachment', r.id, f.path
     from revisions r
     join files f on f.workspace_id = r.workspace_id and f.id = r.file_id
     where r.workspace_id = $1 and r.id = any($3::uuid[])
       and f.kind = 'attachment' and not f.deleted
     order by 1, 2 /* not null: kind, id, path */`,
    [workspaceId, noteIds, attachmentIds],
  );
  const pathsOf = (kind: string) =>
    new Map(
      rows.filter((row) => row.kind === kind).map((row) => [row.id, row.path]),
    );
  return { notes: pathsOf('note'), attachments: pathsOf('attachment') };
}

const samePaths = (one: LegacyReferenceMap, two: LegacyReferenceMap) =>
  JSON.stringify([[...one.notes], [...one.attachments]]) ===
  JSON.stringify([[...two.notes], [...two.attachments]]);

/**
 * Changes the old links of one note, as one version that the server made.
 * `store` runs its transactions on `client`.
 *
 * It answers `none` for a note with no link that it can change, `saved` after
 * the change, and `later` when the note needs another try: this person cannot
 * write, or the note or a target changed since the read. The parse runs before
 * the transaction, and the version commits only on the head that was read, so
 * no words of a save are lost and no note changes two times.
 */
export async function changeOldLinks(
  client: pg.PoolClient,
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  note: OldNote,
  canWrite: boolean,
): Promise<'none' | 'saved' | 'later'> {
  const { file_id: fileId, revision_id: head, path, markdown } = note;
  let links: OldLinks;
  try {
    links = await readOldLinks(markdown, path);
  } catch (error) {
    if (error instanceof MarkdownLimitError) return 'none';
    if (isOperationalError(error)) return 'later';
    throw error;
  }
  if (links.noteIds.length + links.attachmentIds.length === 0) return 'none';
  if (!canWrite) return 'later';
  // The version is work of the server, so no connected app gets it as its own,
  // and it also reaches a folder that apps can only read.
  const verified = verifyActor(
    actor.accountId,
    [{ workspaceId, actions: ['read', 'write'] }],
    { actsAs: 'server' },
  );
  if (!verified.ok) return 'later';
  const server = verified.value;
  const targets = await store.transact(
    server,
    workspaceId,
    () => targetsOf(client, workspaceId, links),
    { readOnly: true },
  );
  const updated = await updateOldLinks(markdown, path, targets);
  if (updated.count === 0) return 'none';
  return store.transact(server, workspaceId, async (tx) => {
    if (!samePaths(targets, await targetsOf(client, workspaceId, links)))
      return 'later';
    const epoch = (await tx.documents([fileId])).get(fileId)?.epoch ?? 1;
    const saving: WorkspaceTransaction = {
      ...tx,
      accept: (writer, input, digest, superseded) =>
        tx.accept(writer, { ...input, linkUpdate: true }, digest, superseded),
    };
    const outcome = await commitChangeset(
      workspaceStoreInTransaction(store.documents, server, workspaceId, saving),
      server,
      {
        workspaceId,
        mutationId: generateUUID(),
        deviceId: 'link-update',
        expectedHeads: { [fileId]: head },
        revisions: [
          {
            id: generateUUID(),
            fileId,
            parents: [head],
            path,
            deleted: false,
            content: workspaceText(updated.text, epoch),
            clientTime: new Date().toISOString(),
            message: 'Links updated.',
            restoredFrom: null,
          },
        ],
      },
      `link-update-${head}`,
      'strict',
    );
    return outcome.ok ? 'saved' : 'later';
  });
}
