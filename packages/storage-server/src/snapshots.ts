/**
 * Snapshot capture, snapshot paging, incremental sync reads, and retention.
 *
 * The functions here run inside the workspace transaction that
 * `workspace-store/transaction.ts` opens, except the retention, which covers
 * all workspaces. The capture and the append of sync records run under the
 * workspace advisory lock. The snapshot pages and the sync changes only read,
 * and take no lock. The capture and these reads run under repeatable read, so
 * the rows and the high-water cursor of one answer come from one stable view.
 * Each page has its own short transaction: no transaction stays open across
 * network pages.
 *
 * A snapshot token is a random opaque string. Only its SHA-256 hash is stored,
 * so a stolen database row cannot be replayed as a token.
 */
import { createHash, randomBytes } from 'node:crypto';
import type pg from 'pg';
import {
  catchUpReplayLimit,
  maxOpenSnapshots,
  syncRetentionDays,
  type SnapshotItem,
  type FrozenTaskItem,
  type SyncAreas,
  type TaskFeedRecord,
  type SnapshotPage,
  type SnapshotStart,
  type SyncChange,
  type SyncChangeFeed,
} from '@tidynotebook/core';
import { readCursorMarks } from './cursor-marks.ts';
import { syncFeed } from './key-lookup-queries.ts';

const snapshotFiles = `from files
  where workspace_id=$1 and not deleted and head_revision_id is not null`;
/** A snapshot token is 32 random bytes in unpadded base64url. */
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

/** Creates one opaque snapshot token. */
export function newSnapshotToken(): string {
  return randomBytes(32).toString('base64url');
}

/** The SHA-256 hash of a snapshot token, in lower case hexadecimal. */
export function snapshotTokenHash(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Whether a value has the shape of a snapshot token. */
export function isSnapshotToken(value: string): boolean {
  return tokenPattern.test(value);
}

/** The SQL of the high-water cursor of the workspace that `parameter` names. */
function lastCursorOf(parameter: string): string {
  return `(select last_cursor from workspace_cursors where workspace_id = ${parameter})`;
}

function cursorOf(value: string | null | undefined): bigint {
  if (value === null || value === undefined)
    throw new Error('Tidy Notebook: the workspace has no cursor record.');
  return BigInt(value);
}

/** The high-water cursor of one workspace. */
async function highWater(
  client: pg.PoolClient,
  workspaceId: string,
): Promise<bigint> {
  const result = await client.query<{ last_cursor: string | null }>(
    `select ${lastCursorOf('$1')} as last_cursor`,
    [workspaceId],
  );
  return cursorOf(result.rows[0]?.last_cursor);
}

/**
 * Captures accepted metadata and the high-water cursor.
 *
 * The caller holds the workspace lock in a repeatable-read transaction. Every
 * live file with an accepted head becomes one materialized item with its
 * immutable head revision, ordered by file identifier. Past the admission
 * limit the oldest open snapshot of the workspace is evicted first.
 */
export async function captureSnapshot(
  client: pg.PoolClient,
  input: {
    readonly workspaceId: string;
    readonly accountId: string;
    readonly pageSize: number;
    readonly now: Date;
    readonly ttlMs: number;
    readonly syncVersion?: number;
    readonly areas?: SyncAreas;
  },
): Promise<SnapshotStart> {
  const version = input.syncVersion ?? 1;
  const notes = input.areas?.notes ?? true;
  const tasks = version === 2 && input.areas?.tasks === true;
  const cutoff = new Date(input.now.getTime() - syncRetentionDays * 86_400_000);
  const { rows } = await client.query<{
    last_cursor: string | null;
    files: string;
    tasks: string;
    open: string[];
  }>(
    `select ${lastCursorOf('$1')} as last_cursor,
            case when $2 then (select count(*) ${snapshotFiles}) else 0 end as files,
            case when $3
              then (select count(*) from public.notesapp_snapshot_tasks($1, $4))
              else 0 end as tasks,
            array(select token_hash from snapshots
                   where workspace_id = $1 and expires_at > $5
                   order by created_at asc) as open`,
    [input.workspaceId, notes, tasks, cutoff, input.now],
  );
  const state = rows[0];
  if (state === undefined) throw new Error('The snapshot state has no row.');
  const cursor = cursorOf(state.last_cursor);
  const fileCount = Number(state.files);
  const taskCount = Number(state.tasks);
  const itemCount = fileCount + taskCount;
  const excess = state.open.length - maxOpenSnapshots + 1;
  if (excess > 0)
    await client.query('delete from snapshots where token_hash = any($1)', [
      state.open.slice(0, excess),
    ]);
  const token = newSnapshotToken();
  const expiresAt = new Date(input.now.getTime() + input.ttlMs);
  const hash = snapshotTokenHash(token);
  await client.query(
    `insert into snapshots
        (token_hash, workspace_id, account_id, cursor, item_count, page_size, expires_at, protocol_version, includes_notes, includes_tasks)
      values ($1, $2, $3, $4::bigint, $5, $6, $7::timestamptz,$8,$9,$10)`,
    [
      hash,
      input.workspaceId,
      input.accountId,
      cursor.toString(),
      itemCount,
      input.pageSize,
      expiresAt,
      version,
      notes,
      tasks,
    ],
  );
  if (fileCount > 0)
    await client.query(
      `insert into snapshot_items (token_hash,ordinal,workspace_id,file_id,revision_id)
     select $2,row_number() over(order by id)-1,workspace_id,id,head_revision_id
     ${snapshotFiles}`,
      [input.workspaceId, hash],
    );
  if (taskCount > 0)
    await client.query('select public.notesapp_freeze_snapshot_tasks($1,$2)', [
      hash,
      cutoff,
    ]);
  const [cursorMark] = await readCursorMarks(client, input.workspaceId, [
    cursor.toString(),
  ]);
  return {
    token,
    expiresAt: expiresAt.toISOString(),
    cursor: cursor.toString(),
    cursorMark: cursorMark ?? null,
    itemCount,
    pageSize: input.pageSize,
  };
}

/**
 * Reads one page of a materialized snapshot.
 *
 * Returns `null` when the token is unknown, the snapshot expired, or a purge
 * removed one of its pinned revisions. All three need a fresh snapshot, so the
 * caller reports them the same way.
 */
export async function readSnapshotPage(
  client: pg.PoolClient,
  input: {
    readonly workspaceId: string;
    readonly token: string;
    readonly areas?: SyncAreas;
    readonly position: number;
    readonly limit: number;
    readonly now: Date;
  },
): Promise<SnapshotPage | null> {
  if (!isSnapshotToken(input.token)) return null;
  const stored = await client.query(
    `select cursor, item_count, page_size, expires_at from snapshots
      where token_hash = $1 and workspace_id = $2
        and (not includes_notes or $3) and (not includes_tasks or $4)`,
    [
      snapshotTokenHash(input.token),
      input.workspaceId,
      input.areas?.notes ?? true,
      input.areas?.tasks ?? false,
    ],
  );
  const snapshot = stored.rows[0];
  if (snapshot === undefined) return null;
  if (snapshot.expires_at.getTime() <= input.now.getTime()) return null;
  const counted = await client.query(
    'select count(*) as total from snapshot_items where token_hash = $1',
    [snapshotTokenHash(input.token)],
  );
  const total = Number(counted.rows[0]?.total ?? '0');
  // A purge deletes the items of its files before it removes their revisions,
  // so a smaller item set means a pinned revision is gone and the snapshot
  // cannot be completed. The client restarts instead of reading a partial
  // state.
  if (total < snapshot.item_count) return null;
  const rows = await client.query<{
    payload: FrozenTaskItem | null;
    file_id: string;
    revision_id: string;
    path: string;
    kind: string;
    deleted: boolean;
  }>(
    `select si.file_id, si.revision_id, r.path, f.kind, r.deleted, si.payload
      from snapshot_items si
      left join files f on f.workspace_id = si.workspace_id and f.id = si.file_id
      left join revisions r on r.workspace_id=si.workspace_id and r.id=si.revision_id
      where si.token_hash = $1 and si.ordinal >= $2
      order by si.ordinal
      limit $3`,
    [snapshotTokenHash(input.token), input.position, input.limit],
  );
  const items: SnapshotItem[] = rows.rows.map(
    (row) =>
      row.payload ?? {
        fileId: row.file_id,
        revisionId: row.revision_id,
        path: row.path,
        kind: row.kind === 'attachment' ? 'attachment' : 'note',
        deleted: row.deleted,
      },
  );
  const next =
    input.position + items.length < total
      ? input.position + items.length
      : null;
  return {
    token: input.token,
    cursor: BigInt(snapshot.cursor).toString(),
    expiresAt: snapshot.expires_at.toISOString(),
    position: input.position,
    nextPosition: next,
    totalItems: total,
    items,
  };
}

type SyncFeedRow = {
  cursor: string;
  entity_kind: string;
  payload: TaskFeedRecord | null;
  entity_id: string;
  revision_id: string | null;
  deleted: boolean;
  path: string | null;
  file_kind: string | null;
  content_digest: string | null;
  document_update: Buffer | null;
  document_vector: Buffer | null;
  document_epoch: number | null;
  document_bytes: Buffer | null;
  document_current_epoch: number | null;
};

/**
 * Reads the ordered change records after one cursor.
 *
 * The rows hold whole commits only, because every row of one commit shares
 * its cursor and the reader continues after the last cursor it read. The page
 * stops before a commit that would pass the limit, and holds the first commit
 * whole when it alone passes the limit. The answer carries the rows, the
 * current high-water cursor, and the oldest retained cursor, so the caller can
 * tell an empty poll from a cursor that predates the retained window.
 */
export async function readSyncChanges(
  client: pg.PoolClient,
  input: {
    readonly workspaceId: string;
    readonly afterCursor: string;
    readonly version?: number;
    readonly areas?: SyncAreas;
    readonly limit: number;
    readonly withMarks?: boolean;
  },
): Promise<SyncChangeFeed> {
  // The last cursor of the page. Each commit counts its rows, and the running
  // total of whole commits stays inside the limit. The first commit always
  // enters, so a commit larger than the limit still makes progress. One
  // transaction writes every row of a commit, so the second statement cannot
  // see a part of a commit that the first one counted.
  const notes = input.areas?.notes ?? true;
  const tasks = input.version === 2 && input.areas?.tasks === true;
  const visible =
    notes && tasks
      ? 'true'
      : notes
        ? 'c.visible_to_version_one'
        : tasks
          ? "(not c.visible_to_version_one or c.entity_kind='membership')"
          : 'false';
  const bound = await client.query<{ last: string | null }>(
    `select max(g.cursor)::text as last
      from (
        select cursor,
               row_number() over (order by cursor) as place,
               sum(count(*)) over (order by cursor) as through
          from sync_changes c
          where workspace_id = $1 and cursor > $2::bigint and ${visible}
          group by cursor
          order by cursor
          limit $3
      ) g
      where g.place = 1 or g.through <= $3`,
    [input.workspaceId, input.afterCursor, input.limit],
  );
  const lastCursor = bound.rows[0]?.last ?? null;
  // The feed states everything a reader needs, so the record carries the
  // accepted work of the revision beside its metadata. A note whose revision
  // holds no delta is a generation boundary, and the whole document of that
  // note answers it instead.
  // No commit after the cursor leaves nothing to read.
  const { rows } =
    lastCursor === null
      ? { rows: [] }
      : await client.query<SyncFeedRow>(syncFeed(visible), [
          input.workspaceId,
          input.afterCursor,
          lastCursor,
        ]);
  const window = await client.query<{
    last_cursor: string | null;
    oldest: string | null;
  }>(
    `select ${lastCursorOf('$1')} as last_cursor,
            (select min(cursor) from sync_changes where workspace_id = $1) as oldest`,
    [input.workspaceId],
  );
  const cursor = cursorOf(window.rows[0]?.last_cursor);
  const oldestCursor = window.rows[0]?.oldest ?? null;
  const changes: SyncChange[] = rows.map((row) => {
    const at = BigInt(row.cursor).toString();
    if (row.payload !== null) return { ...row.payload, cursor: at };
    if (row.entity_kind === 'membership')
      return {
        kind: 'membership' as const,
        cursor: at,
        accountId: row.entity_id,
        removed: row.deleted,
      };
    // A permanent deletion names no revision, because the revisions are gone.
    if (row.revision_id === null || row.path === null)
      return { kind: 'purge' as const, cursor: at, fileId: row.entity_id };
    const note = row.file_kind !== 'attachment';
    if (
      note &&
      row.document_update === null &&
      row.document_bytes !== null &&
      row.document_current_epoch !== null
    )
      return {
        kind: 'document' as const,
        cursor: at,
        fileId: row.entity_id,
        revisionId: row.revision_id,
        path: row.path,
        deleted: row.deleted,
        digest: row.content_digest ?? '',
        epoch: row.document_current_epoch,
        document: new Uint8Array(row.document_bytes),
      };
    return {
      kind: 'update' as const,
      cursor: at,
      fileId: row.entity_id,
      revisionId: row.revision_id,
      path: row.path,
      deleted: row.deleted,
      digest: row.content_digest ?? '',
      kindOfFile: note ? ('note' as const) : ('attachment' as const),
      epoch: row.document_epoch,
      update:
        row.document_update === null
          ? null
          : new Uint8Array(row.document_update),
      stateVector:
        row.document_vector === null
          ? null
          : new Uint8Array(row.document_vector),
    };
  });
  const marks =
    input.withMarks === true
      ? await readCursorMarks(client, input.workspaceId, [
          input.afterCursor,
          changes.at(-1)?.cursor ?? cursor.toString(),
        ])
      : undefined;
  const backlog =
    lastCursor !== null && BigInt(lastCursor) < cursor
      ? await readBacklog(client, input.workspaceId, input.afterCursor, visible)
      : undefined;
  return {
    changes,
    highWater: cursor.toString(),
    oldestRetained:
      oldestCursor === null ? null : BigInt(oldestCursor).toString(),
    ...(backlog && { backlog }),
    ...(marks && {
      marks: { requested: marks[0] ?? null, next: marks[1] ?? null },
    }),
  };
}

/**
 * Counts the backlog after one cursor, and the files a snapshot would list.
 *
 * Only a reader that one page does not bring to the high-water cursor pays
 * for these reads. The count stops one record past the replay limit, so a
 * reader months behind costs no more than one that just passed it.
 */
async function readBacklog(
  client: pg.PoolClient,
  workspaceId: string,
  afterCursor: string,
  visible: string,
): Promise<{ readonly changes: number; readonly files: number }> {
  const files = Number(
    (
      await client.query<{ count: string }>(
        `select count(*) ${snapshotFiles}`,
        [workspaceId],
      )
    ).rows[0]?.count ?? 0,
  );
  const counted = await client.query<{ count: string }>(
    `select count(*) from (
        select 1 from sync_changes c
          where workspace_id = $1 and cursor > $2::bigint and ${visible}
          limit $3
      ) s`,
    [workspaceId, afterCursor, catchUpReplayLimit(files) + 1],
  );
  return { changes: Number(counted.rows[0]?.count ?? 0), files };
}

/**
 * Allocates one cursor and appends sync records under the workspace lock.
 *
 * Returns the allocated cursor as a decimal string. Every relevant write uses
 * this path, including membership, deletion, and purge, so the commit ordered
 * stream cannot skip a transaction that commits late.
 */
export async function emitSyncRows(
  client: pg.PoolClient,
  input: {
    readonly workspaceId: string;
    readonly entries: readonly {
      readonly entityKind: 'file' | 'membership' | TaskFeedRecord['kind'];
      readonly payload?: TaskFeedRecord;
      readonly entityId: string;
      readonly revisionId: string | null;
      readonly deleted: boolean;
    }[];
  },
): Promise<string> {
  if (input.entries.length === 0) {
    const cursor = await highWater(client, input.workspaceId);
    return cursor.toString();
  }
  const allocated = await client.query(
    'select notesapp_next_cursor($1) as cursor /* not null: cursor */',
    [input.workspaceId],
  );
  const cursor = allocated.rows[0]?.cursor;
  if (cursor === undefined) {
    throw new Error('Tidy Notebook: the workspace cursor was not allocated.');
  }
  const values: string[] = [];
  const params: unknown[] = [input.workspaceId, cursor];
  for (const entry of input.entries) {
    const base = params.length;
    values.push(
      `($1, $2::bigint, $${String(base + 1)}, $${String(base + 2)}, $${String(base + 3)}, $${String(base + 4)}, $${String(base + 5)}, $${String(base + 6)})`,
    );
    params.push(
      entry.entityKind,
      entry.entityId,
      entry.revisionId,
      entry.deleted,
      entry.payload === undefined,
      entry.payload ?? null,
    );
  }
  await client.query(
    `insert into sync_changes
        (workspace_id, cursor, entity_kind, entity_id, revision_id, deleted,visible_to_version_one,payload)
      values ${values.join(', ')}`,
    params,
  );
  return BigInt(cursor).toString();
}

/**
 * Removes expired snapshots and change records older than the retention.
 *
 * Revisions, contents, receipts, and purge markers are left alone, so saved
 * history stays valid beyond the event window.
 */
export async function runSyncCleanup(
  client: pg.PoolClient,
  now: Date,
): Promise<{ expiredSnapshots: number; oldChanges: number }> {
  const changesCutoff = new Date(
    now.getTime() - syncRetentionDays * 24 * 60 * 60 * 1000,
  );
  const result = await client.query(
    'select * from notesapp_cleanup_sync($1, $2)',
    [now, changesCutoff],
  );
  const row = result.rows[0];
  return {
    expiredSnapshots: Number(row?.expired_snapshots ?? '0'),
    oldChanges: Number(row?.old_changes ?? '0'),
  };
}
