import { addAbortSignal, type Readable } from 'node:stream';
import type pg from 'pg';
import { storedMediaType } from '../attachment-row.ts';
import {
  attachmentKey,
  stagingKey,
  type ObjectStore,
} from '../object-store/index.ts';
import { operational } from '../workspace-store/errors.ts';
import { WorkspaceUnavailableError } from '../workspace-store/index.ts';
import { isDigest, isUuid } from './identifiers.ts';
import type { AttachmentBytes, AttachmentStore } from './port.ts';
import type { WithWorkspaceClient } from './workspace-client.ts';

/** How often an open attachment stream checks that its reader still has access. */
export const attachmentAccessRecheckMs = 5_000;

/**
 * Ends a stream when its reader loses access, for example when the workspace
 * is deleted or the link is revoked while the bytes are on their way. A check
 * that fails for another reason leaves the stream open.
 */
function endOnLostAccess(
  stream: Readable,
  workspaceId: string,
  stillAllowed: () => Promise<boolean>,
): void {
  let checking = false;
  const timer = setInterval(() => {
    if (checking) return;
    checking = true;
    stillAllowed()
      .then((allowed) => {
        if (!allowed)
          stream.destroy(new WorkspaceUnavailableError(workspaceId));
      })
      .catch(() => undefined)
      .finally(() => {
        checking = false;
      });
  }, attachmentAccessRecheckMs).unref();
  stream.once('close', () => clearInterval(timer));
}

type AttachmentRevision = Omit<AttachmentBytes, 'stream'> & {
  readonly objectId: string;
};

/**
 * The metadata of one accepted revision, inside an open transaction.
 *
 * The account path and the reader path of a published link both read the
 * same row, so one statement serves both. The caller sets
 * the identity that the row policies read before it calls.
 */
async function revisionMetadata(
  client: pg.PoolClient,
  workspaceId: string,
  revisionId: string,
): Promise<AttachmentRevision | null> {
  const query = `
      SELECT r.id AS revision_id, r.deleted, r.content_digest AS digest,
             r.path,
             c.size, c.object_id,
             ao.media_type, ao.state
      FROM revisions r
      JOIN contents c ON c.workspace_id = r.workspace_id AND c.digest = r.content_digest
      JOIN attachment_objects ao ON ao.workspace_id = c.workspace_id AND ao.id = c.object_id
      WHERE r.workspace_id = $1 AND r.id = $2
    `;
  if (!isUuid(revisionId)) return null;
  const result = await client.query<{
    revision_id: string;
    deleted: boolean;
    digest: string;
    path: string;
    size: string;
    object_id: string;
    media_type: string;
    state: string;
  }>(query, [workspaceId, revisionId]);

  if (result.rowCount === 0) return null;
  const row = result.rows[0];
  if (!row || row.deleted || row.state === 'unavailable') return null;

  return {
    objectId: row.object_id,
    size: BigInt(row.size),
    mediaType: storedMediaType(row.media_type),
    digest: row.digest,
    revisionId: row.revision_id,
    path: row.path,
  };
}

async function openRevisionBytes(
  objects: ObjectStore,
  workspaceId: string,
  revision: AttachmentRevision | null,
  signal?: AbortSignal,
): Promise<AttachmentBytes | null> {
  if (revision === null) return null;
  const { objectId, ...metadata } = revision;
  const stream =
    (await objects.read(attachmentKey(workspaceId, metadata.digest), signal)) ??
    (await objects.read(stagingKey(objectId), signal));
  return stream === null ? null : { ...metadata, stream };
}

/** The reads of the bytes of an accepted revision, by a member or a reader. */
export function attachmentRevisions(
  pool: pg.Pool,
  objects: ObjectStore,
  withClient: WithWorkspaceClient,
): Pick<
  AttachmentStore,
  'readAttachmentRevision' | 'readPublishedAttachmentRevision'
> {
  return {
    async readAttachmentRevision(
      actor,
      workspaceId,
      revisionId,
      signal,
      readFence,
    ): Promise<AttachmentBytes | null> {
      const revision = await withClient(
        actor,
        workspaceId,
        (client) => revisionMetadata(client, workspaceId, revisionId),
        { readOnly: true, signal, readFence },
      );
      const bytes = await openRevisionBytes(
        objects,
        workspaceId,
        revision,
        signal,
      );
      if (bytes === null) return null;

      let streamFailure: Error | undefined;
      const rememberFailure = (error: Error) => {
        streamFailure = error;
      };
      bytes.stream.on('error', rememberFailure);
      if (signal) addAbortSignal(signal, bytes.stream);
      let deliver = false;
      try {
        signal?.throwIfAborted();
        // The member's access can change while the object store opens the stream.
        const current = await withClient(
          actor,
          workspaceId,
          (client) => revisionMetadata(client, workspaceId, revisionId),
          { readOnly: true, signal, readFence },
        );
        if (current?.digest !== bytes.digest) return null;
        signal?.throwIfAborted();
        if (streamFailure !== undefined) throw streamFailure;
        deliver = true;
        return bytes;
      } catch (error) {
        if (error instanceof WorkspaceUnavailableError) return null;
        throw error;
      } finally {
        if (deliver) {
          bytes.stream.off('error', rememberFailure);
          endOnLostAccess(bytes.stream, workspaceId, () =>
            withClient(actor, workspaceId, () => Promise.resolve(true), {
              readOnly: true,
            }).catch((error: unknown) => {
              if (error instanceof WorkspaceUnavailableError) return false;
              throw error;
            }),
          );
        } else bytes.stream.destroy();
      }
    },

    async readPublishedAttachmentRevision(
      tokenDigest,
      workspaceId,
      revisionId,
    ): Promise<AttachmentBytes | null> {
      // A digest of another shape is at rest nowhere, so it opens no link.
      if (!isDigest(tokenDigest) || !isUuid(workspaceId)) return null;
      let client: pg.PoolClient;
      try {
        client = await pool.connect();
      } catch (error) {
        throw operational(error);
      }
      let revision: AttachmentRevision | null;
      try {
        await client.query('begin');
        // The reader writes nothing, and the database holds that here as it
        // holds it for the note of the same page. See decision 0031.
        await client.query('set transaction read only');
        const link = await client.query<{
          workspace_id: string;
          owner_account_id: string;
        }>(
          'select workspace_id, owner_account_id from public.notesapp_publication_by_token($1)',
          [tokenDigest],
        );
        const row = link.rows[0];
        if (row === undefined || row.workspace_id !== workspaceId) {
          await client.query('rollback');
          return null;
        }
        // The row policies of the attachment tables read the identity of the
        // transaction, which is the owner of this one link from here on. The
        // setting is transaction local, so it reaches no later user of the
        // pooled connection.
        await client.query(
          "select set_config('notesapp.account_id', $1, true)",
          [row.owner_account_id],
        );
        revision = await revisionMetadata(client, workspaceId, revisionId);
        await client.query('commit');
      } catch (error) {
        try {
          await client.query('rollback');
        } catch {
          // The connection is already unusable; report the first failure.
        }
        const failure = operational(error);
        throw failure.kind === 'unavailable' ? failure : error;
      } finally {
        client.release();
      }
      const bytes = await openRevisionBytes(objects, workspaceId, revision);
      if (bytes === null) return null;
      const linkOpen = async () => {
        const link = await pool.query<{ workspace_id: string }>(
          `select workspace_id from public.notesapp_publication_by_token($1)
            where revoked_at is null and (expires_at is null or expires_at > now())`,
          [tokenDigest],
        );
        return link.rows[0]?.workspace_id === workspaceId;
      };
      // The link can end while the object store opens the stream.
      let open = false;
      try {
        open = await linkOpen();
      } finally {
        if (!open) bytes.stream.destroy();
      }
      if (!open) return null;
      endOnLostAccess(bytes.stream, workspaceId, linkOpen);
      return bytes;
    },
  };
}
