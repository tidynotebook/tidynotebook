/**
 * The rules for images whose records a restore of the database lost.
 *
 * The file store can still hold their bytes, at the key of their digest. A
 * device that knows the digest asks for them.
 */
import type { AttachmentState } from '@tidynotebook/core';
import { storedAttachmentState } from '../attachment-row.ts';
import type { AttachmentStore } from './port.ts';
import type { WithWorkspaceClient } from './workspace-client.ts';

/** The objects of one digest that share a state and a use. */
export type DigestObject = {
  readonly id: string;
  readonly state: AttachmentState;
  /** Whether a content of the workspace names the object. */
  readonly inUse: boolean;
};

/**
 * What the server knows of one digest. `named` has an object that a device
 * can finalize. `gone` is a digest that somebody deleted, or that no note
 * took, so a device does not get it back.
 */
export type KnownDigest =
  | { readonly kind: 'named'; readonly objectId: string }
  | { readonly kind: 'gone' };

/** What the objects of one digest say about it, or `null` when there are none. */
export function knownDigest(
  objects: readonly DigestObject[],
): KnownDigest | null {
  const used = objects.find(
    ({ state, inUse }) => inUse && state === 'finalized',
  );
  if (used) return { kind: 'named', objectId: used.id };
  if (objects.some(({ state }) => state !== 'temporary'))
    return { kind: 'gone' };
  const [waiting] = objects;
  return waiting ? { kind: 'named', objectId: waiting.id } : null;
}

const day = 24 * 60 * 60 * 1000;

/** How long an object that no note took keeps its row. */
export const abandonedAfterMs = day;

/**
 * How long bytes at the key of their digest wait when only a temporary object
 * names them. An upload moves its bytes and changes the state in one
 * transaction, so this occurs only after a restore of the database, or when a
 * device asked for the image. The device can come back late.
 */
export const lostImageWaitMs = 90 * day;

/** The read of what the workspace knows about the digests of a device. */
export function lostImageReads(
  withClient: WithWorkspaceClient,
): Pick<AttachmentStore, 'knownDigests'> {
  return {
    async knownDigests(actor, workspaceId, digests) {
      const { rows } = await withClient(
        actor,
        workspaceId,
        (client) =>
          client.query(
            `SELECT DISTINCT ON (ao.digest, ao.state, used.in_use)
                    ao.digest, ao.id, ao.state, used.in_use
             FROM attachment_objects ao
             CROSS JOIN LATERAL (
               SELECT EXISTS (
                 SELECT 1 FROM contents c
                 WHERE c.workspace_id = ao.workspace_id AND c.object_id = ao.id
               ) AS in_use
             ) used
             WHERE ao.workspace_id = $1 AND ao.digest = ANY($2::text[]) /* not null: in_use */`,
            [workspaceId, digests],
          ),
        { readOnly: true },
      );
      const known = new Map<string, KnownDigest>();
      for (const [digest, objects] of Map.groupBy(rows, (row) => row.digest)) {
        const state = knownDigest(
          objects.map((row) => ({
            id: row.id,
            state: storedAttachmentState(row.state),
            inUse: row.in_use,
          })),
        );
        if (state) known.set(digest, state);
      }
      return known;
    },
  };
}
