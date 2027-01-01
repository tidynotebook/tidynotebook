/**
 * The history repository: the revisions of the open workspace.
 *
 * It is the history slice of the port. It reads revision paths, revision
 * owners, one revision record, whether a revision is on the accepted history
 * of a file, and one page of history for a file.
 */
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  maxPageSize,
  snapshotRevisionBatchBytes,
  type HistoryPage,
  type HistoryRevision,
  type PageRequest,
  type RevisionRecord,
  type StoredSave,
  type WorkspaceTransaction,
} from '@tidynotebook/core';
import {
  changesets,
  contents,
  mutationReceipts,
  revisionParents,
  revisions,
} from '../schema.ts';
import { assertUuid } from './errors.ts';
import pg from 'pg';
import type { RepositoryContext } from './context.ts';
import { appAccessOf } from './sync-repository.ts';
import {
  historyVersions,
  revisionByKey,
  snapshotRevisionBatch,
} from '../key-lookup-queries.ts';

/** Leaves each timestamp with time zone as its text, as Drizzle reads it. */
function timestampAsText(
  oid: number,
  format?: 'text' | 'binary',
): (value: string) => unknown {
  if (oid === pg.types.builtins.TIMESTAMPTZ) return (value) => value;
  return pg.types.getTypeParser(oid, format);
}

function contributorOf(person: {
  readonly account_id: string | null;
  readonly display_name: string | null;
  readonly former_member: boolean;
  readonly color_slot: number | null;
}): NonNullable<HistoryRevision['contributors']>[number] {
  return {
    accountId: person.account_id,
    displayName: person.display_name,
    formerMember: person.former_member,
    ...(person.color_slot === null ? {} : { colorSlot: person.color_slot }),
  };
}

/** No person wrote a version in which the server only updated links. */
function contributorsOf(
  version: { readonly id: string; readonly linkUpdate: boolean },
  people: ReadonlyMap<string, readonly Parameters<typeof contributorOf>[0][]>,
): ReturnType<typeof contributorOf>[] {
  return version.linkUpdate
    ? []
    : (people.get(version.id) ?? []).map(contributorOf);
}

/** The revisions that a connected app made, with the name that the reader may see. */
async function revisionApps(
  { client, workspaceId }: RepositoryContext,
  revisionIds: readonly string[],
): Promise<ReadonlyMap<string, Pick<HistoryRevision, 'app'>>> {
  if (revisionIds.length === 0) return new Map();
  const { rows } = await client.query(
    'select * from notesapp_revision_apps($1, $2) /* not null: revision_id */',
    [workspaceId, revisionIds],
  );
  return new Map(
    rows.map((row) => [row.revision_id, { app: { name: row.app_name } }]),
  );
}

/** The stored saves with these identifiers, each with its changeset. */
function savedRows(
  db: RepositoryContext['db'],
  workspaceId: string,
  ids: readonly string[],
) {
  return db
    .select({
      id: revisions.id,
      fileId: revisions.fileId,
      path: revisions.path,
      deleted: revisions.deleted,
      digest: revisions.contentDigest,
      size: contents.size,
      actorAccountId: revisions.actorAccountId,
      serverTime: revisions.serverTime,
      message: revisions.message,
      epoch: revisions.documentEpoch,
      cursor: changesets.cursor,
      appAccess: sql<unknown>`${mutationReceipts.outcome}->'appAccess'`,
    })
    .from(revisions)
    .innerJoin(
      contents,
      and(
        eq(contents.workspaceId, revisions.workspaceId),
        eq(contents.digest, revisions.contentDigest),
      ),
    )
    .innerJoin(
      changesets,
      and(
        eq(changesets.workspaceId, revisions.workspaceId),
        eq(changesets.id, revisions.changesetId),
      ),
    )
    .leftJoin(
      mutationReceipts,
      and(
        eq(mutationReceipts.workspaceId, changesets.workspaceId),
        eq(mutationReceipts.actorAccountId, changesets.actorAccountId),
        eq(mutationReceipts.mutationId, changesets.mutationId),
      ),
    )
    .where(
      and(
        eq(revisions.workspaceId, workspaceId),
        inArray(revisions.id, [...ids]),
      ),
    );
}

/** Builds the history slice of the port over one open transaction. */
export function historyRepository(
  context: RepositoryContext,
): Pick<
  WorkspaceTransaction,
  | 'revisionPaths'
  | 'parents'
  | 'storedSaves'
  | 'revision'
  | 'snapshotRevisions'
  | 'isAcceptedRevision'
  | 'listHistory'
> {
  const { client, db, workspaceId } = context;
  return {
    async revisionPaths(
      ids: readonly string[],
    ): Promise<ReadonlyMap<string, string>> {
      const result = new Map<string, string>();
      if (ids.length === 0) return result;
      for (const id of ids) assertUuid(id, 'a revision');
      const rows = await db
        .select({ id: revisions.id, path: revisions.path })
        .from(revisions)
        .where(
          and(
            eq(revisions.workspaceId, workspaceId),
            inArray(revisions.id, [...ids]),
          ),
        );
      for (const row of rows) result.set(row.id, row.path);
      return result;
    },

    async parents(
      ids: readonly string[],
    ): Promise<ReadonlyMap<string, string>> {
      const result = new Map<string, string>();
      if (ids.length === 0) return result;
      for (const id of ids) assertUuid(id, 'a revision');
      const rows = await db
        .select({ id: revisions.id, fileId: revisions.fileId })
        .from(revisions)
        .where(
          and(
            eq(revisions.workspaceId, workspaceId),
            inArray(revisions.id, [...ids]),
          ),
        );
      for (const row of rows) result.set(row.id, row.fileId);
      return result;
    },

    async storedSaves(
      ids: readonly string[],
    ): Promise<ReadonlyMap<string, StoredSave>> {
      const result = new Map<string, StoredSave>();
      if (ids.length === 0) return result;
      for (const id of ids) assertUuid(id, 'a revision');
      const rows = await savedRows(db, workspaceId, ids);
      const edges = await db
        .select({
          childId: revisionParents.childId,
          parentId: revisionParents.parentId,
        })
        .from(revisionParents)
        .where(
          and(
            eq(revisionParents.workspaceId, workspaceId),
            inArray(revisionParents.childId, [...ids]),
          ),
        )
        .orderBy(asc(revisionParents.ordinal));
      const parents = new Map<string, string[]>();
      for (const { childId, parentId } of edges)
        parents.set(childId, [...(parents.get(childId) ?? []), parentId]);
      for (const { id, size, serverTime, cursor, appAccess, ...row } of rows)
        result.set(id, {
          ...row,
          appAccess: appAccessOf({ appAccess }).appAccess,
          revisionId: id,
          parents: parents.get(id) ?? [],
          size: Number(size),
          serverTime: serverTime.toISOString(),
          cursor: cursor.toString(),
        });
      return result;
    },

    async revision(revisionId: string): Promise<RevisionRecord | null> {
      assertUuid(revisionId, 'the revision');
      const { rows } = await client.query<{
        id: string;
        fileId: string;
        path: string;
        deleted: boolean;
        digest: string;
        message: string | null;
        restoredFrom: string | null;
        clientTime: string;
        serverTime: string;
        epoch: number | null;
        merged: boolean;
        kind: string;
        size: string;
        markdown: string | null;
        objectId: string | null;
        document: Buffer | null;
      }>({
        text: revisionByKey,
        values: [workspaceId, revisionId],
        types: { getTypeParser: timestampAsText },
      });
      const row = rows[0];
      if (row === undefined) return null;
      const parentRows = await db
        .select({ parentId: revisionParents.parentId })
        .from(revisionParents)
        .where(
          and(
            eq(revisionParents.workspaceId, workspaceId),
            eq(revisionParents.childId, revisionId),
          ),
        )
        .orderBy(revisionParents.ordinal);
      return {
        epoch: row.epoch,
        merged: row.merged,
        document: row.document === null ? null : new Uint8Array(row.document),
        revisionId: row.id,
        fileId: row.fileId,
        path: row.path,
        kind: row.kind === 'markdown' ? 'note' : 'attachment',
        deleted: row.deleted,
        parents: parentRows.map((parent) => parent.parentId),
        digest: row.digest,
        size: Number(row.size),
        text: row.markdown,
        objectId: row.objectId,
        message: row.message,
        restoredFrom: row.restoredFrom,
        clientTime: new Date(row.clientTime).toISOString(),
        serverTime: new Date(row.serverTime).toISOString(),
      };
    },

    async snapshotRevisions(revisionIds) {
      for (const id of revisionIds) assertUuid(id, 'a revision');
      // Count Markdown and document bytes before sending bodies to Node.
      // Always include the first revision, even if it exceeds the batch
      // target. Join a document only when it belongs to the requested head.
      const result = await client.query(snapshotRevisionBatch, [
        workspaceId,
        revisionIds,
        snapshotRevisionBatchBytes,
      ]);
      if (result.rows.length !== Number(result.rows[0]?.batch_count))
        return null;
      return result.rows.map((row) => ({
        revisionId: row.revision_id,
        fileId: row.file_id,
        path: row.path,
        deleted: row.deleted,
        digest: row.digest,
        kind: row.kind === 'markdown' ? 'note' : 'attachment',
        text: row.markdown,
        document: row.document,
        epoch: row.epoch,
        serverTime: row.server_time.toISOString(),
      }));
    },

    async isAcceptedRevision(
      fileId: string,
      revisionId: string,
    ): Promise<boolean> {
      assertUuid(fileId, 'the shared file');
      assertUuid(revisionId, 'the shared revision');
      const result = await client.query(
        `with recursive accepted(id) as (
           select head_revision_id
             from public.files
            where workspace_id = $1 and id = $2 and deleted = false
           union
           select parent.parent_id
             from accepted current
             join public.revision_parents parent
               on parent.workspace_id = $1 and parent.child_id = current.id
         )
         select exists(
           select 1 from accepted where id = $3
         ) as accepted`,
        [workspaceId, fileId, revisionId],
      );
      return result.rows[0]?.accepted ?? false;
    },

    async listHistory(fileId: string, page: PageRequest): Promise<HistoryPage> {
      assertUuid(fileId, 'the file');
      const limit = Math.max(1, Math.min(page.limit, maxPageSize));

      const cursor =
        page.cursor !== null && page.cursor !== '' ? page.cursor : null;
      if (cursor !== null) assertUuid(cursor, 'the cursor');

      const result = await client.query<{
        id: string;
        fileId: string;
        path: string;
        deleted: boolean;
        contentDigest: string;
        actorAccountId: string;
        clientTime: string;
        serverTime: string;
        message: string | null;
        restoredFrom: string | null;
        merged: boolean;
        linkUpdate: boolean;
        size: string;
        markdown: string | null;
        objectId: string | null;
      }>({
        text: historyVersions,
        values: [workspaceId, fileId, cursor, limit + 1],
        types: { getTypeParser: timestampAsText },
      });
      // The other reads go through Drizzle, which parses the text with Date.
      // The parser of pg reads a year below 100 differently, so each read uses
      // the Drizzle conversion and answers the same instant.
      const rows = result.rows.map((row) => ({
        ...row,
        clientTime: new Date(row.clientTime),
        serverTime: new Date(row.serverTime),
      }));

      const wanted = rows.slice(0, limit);
      const revIds = wanted.map((r) => r.id);

      const contributorRows =
        revIds.length === 0
          ? []
          : (
              await client.query(
                'select * from notesapp_revision_contributors($1, $2) /* not null: revision_id, former_member */',
                [workspaceId, revIds],
              )
            ).rows;
      const contributorsByRevision = Map.groupBy(
        contributorRows,
        (row) => row.revision_id,
      );

      const apps = await revisionApps(context, revIds);

      const parentsByChild = new Map<string, string[]>();
      if (revIds.length > 0) {
        const parentRows = await db
          .select({
            childId: revisionParents.childId,
            parentId: revisionParents.parentId,
            ordinal: revisionParents.ordinal,
          })
          .from(revisionParents)
          .where(
            and(
              eq(revisionParents.workspaceId, workspaceId),
              inArray(revisionParents.childId, revIds),
            ),
          )
          .orderBy(revisionParents.ordinal);
        for (const p of parentRows) {
          const list = parentsByChild.get(p.childId) ?? [];
          list.push(p.parentId);
          parentsByChild.set(p.childId, list);
        }
      }

      return {
        revisions: wanted.map((row) => ({
          revisionId: row.id,
          fileId: row.fileId,
          path: row.path,
          deleted: row.deleted,
          parents: parentsByChild.get(row.id) ?? [],
          digest: row.contentDigest,
          size: Number(row.size),
          actorAccountId: row.actorAccountId,
          contributors: contributorsOf(row, contributorsByRevision),
          ...apps.get(row.id),
          clientTime: row.clientTime.toISOString(),
          serverTime: row.serverTime.toISOString(),
          message: row.message,
          isCheckpoint: row.message !== null,
          checkpointName: row.message,
          restoredFrom: row.restoredFrom,
          text: row.markdown,
          objectId: row.objectId,
          merged: row.merged,
        })),
        nextCursor: rows.length > limit ? (wanted.at(-1)?.id ?? null) : null,
      };
    },
  };
}
