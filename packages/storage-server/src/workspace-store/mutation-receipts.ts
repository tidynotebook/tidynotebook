/**
 * The mutation receipts of the open workspace.
 *
 * A receipt keeps the outcome of one mutation, so a retry answers it without
 * a second write. This module writes the outcome as JSON and reads it back.
 */
import { Buffer } from 'node:buffer';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import {
  OperationalError,
  answeredRevisions,
  fail,
  ok,
  type AcceptedChangeset,
  type AcceptedInput,
  type AcceptedRevision,
  type Actor,
  type HeldSaves,
  type Result,
  type SupersededHead,
} from '@tidynotebook/core';
import { mutationReceipts } from '../schema.ts';
import { assertUuid } from './errors.ts';
import { ownerUsage, passesLimit, writeChargeBytes } from './sync-quota.ts';

/** Reads one accepted revision record out of a stored outcome. */
function parseAcceptedRevision(value: unknown): AcceptedRevision {
  const record: Record<string, unknown> =
    typeof value === 'object' && value !== null
      ? Object.fromEntries(Object.entries(value))
      : {};
  const parents = record.parents;
  if (
    typeof record.revisionId === 'string' &&
    typeof record.fileId === 'string' &&
    Array.isArray(parents) &&
    parents.every((entry: unknown) => typeof entry === 'string') &&
    typeof record.path === 'string' &&
    typeof record.deleted === 'boolean' &&
    typeof record.digest === 'string' &&
    typeof record.size === 'number' &&
    typeof record.actorAccountId === 'string' &&
    typeof record.serverTime === 'string' &&
    (record.message === null || typeof record.message === 'string')
  ) {
    return {
      revisionId: record.revisionId,
      fileId: record.fileId,
      parents: [...parents],
      path: record.path,
      deleted: record.deleted,
      digest: record.digest,
      size: record.size,
      epoch: typeof record.epoch === 'number' ? record.epoch : null,
      acceptedState:
        typeof record.acceptedState === 'string'
          ? new Uint8Array(Buffer.from(record.acceptedState, 'base64'))
          : null,
      merged: record.merged === true,
      actorAccountId: record.actorAccountId,
      serverTime: record.serverTime,
      message: record.message,
    };
  }
  throw new OperationalError(
    'unexpected',
    'Tidy Notebook: a stored accepted revision has an unknown shape.',
  );
}

/**
 * Reads the moved heads of a stored outcome.
 *
 * A receipt written before this member existed carries none, which reads as an
 * answer with no superseded head.
 */
function parseSuperseded(value: unknown): readonly SupersededHead[] {
  if (!Array.isArray(value)) return [];
  const entries: SupersededHead[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) continue;
    // Only own enumerable members count, so an inherited member of a value
    // that another tool wrote cannot pass a check.
    const record: Record<string, unknown> = Object.fromEntries(
      Object.entries(entry),
    );
    const fileId = readString(record, 'fileId');
    const previous = readString(record, 'previousHeadRevisionId');
    const accepted = readString(record, 'acceptedRevisionId');
    if (fileId === null || previous === null || accepted === null) continue;
    entries.push({
      fileId,
      previousHeadRevisionId: previous,
      acceptedRevisionId: accepted,
    });
  }
  return entries;
}

/** One string member of an unknown stored record, or `null`. */
function readString(
  record: Record<string, unknown>,
  key: string,
): string | null {
  const member: unknown = record[key];
  return typeof member === 'string' ? member : null;
}

/**
 * Reads the stored outcome of a mutation receipt.
 *
 * The outcome column holds the JSON that `accept` wrote. A retry answers from
 * it without repeating the write, so the value must carry every member of an
 * accepted changeset. A value that does not is a defect of a writer, and the
 * refusal is loud: an unchecked outcome would reach the client as the answer
 * of a save that it cannot compare with its own state.
 */
export function parseOutcome(value: unknown): AcceptedChangeset {
  if (
    typeof value === 'object' &&
    value !== null &&
    'mutationId' in value &&
    typeof value.mutationId === 'string' &&
    'cursor' in value &&
    typeof value.cursor === 'string' &&
    'revisionIds' in value &&
    Array.isArray(value.revisionIds) &&
    value.revisionIds.every((entry: unknown) => typeof entry === 'string') &&
    'revisions' in value &&
    Array.isArray(value.revisions)
  ) {
    return {
      mutationId: value.mutationId,
      cursor: value.cursor,
      revisionIds: [...value.revisionIds],
      revisions: value.revisions.map(parseAcceptedRevision),
      superseded: parseSuperseded(
        'superseded' in value ? value.superseded : undefined,
      ),
    };
  }
  throw new OperationalError(
    'unexpected',
    'Tidy Notebook: a stored mutation outcome has an unknown shape.',
  );
}

/** Stores the outcome that a replay of one mutation answers. */
export async function writeReceipt(
  db: NodePgDatabase,
  actor: Actor,
  workspaceId: string,
  outcome: AcceptedChangeset,
  digest: string,
): Promise<void> {
  await db.insert(mutationReceipts).values({
    workspaceId,
    actorAccountId: actor.accountId,
    mutationId: outcome.mutationId,
    requestDigest: digest,
    // A replay answers exactly what the first attempt answered, so the stored
    // outcome keeps the complete accepted state as text (record 0085).
    outcome: {
      ...outcome,
      revisions: outcome.revisions.map((revision) => ({
        ...revision,
        acceptedState:
          revision.acceptedState === null
            ? null
            : Buffer.from(revision.acceptedState).toString('base64'),
      })),
    },
  });
}

/**
 * Answers a request whose every save the workspace already holds.
 *
 * Only the receipt is written. An owner over its limit still gets the answer,
 * because the saves are stored and a refusal would keep them in the queue of
 * the device. The receipt is charged when there is room for it.
 */
export async function writeHeldReceipt(
  client: pg.PoolClient,
  db: NodePgDatabase,
  actor: Actor,
  workspaceId: string,
  input: AcceptedInput,
  held: HeldSaves,
  digest: string,
  fileIds: readonly string[],
): Promise<Result<AcceptedChangeset>> {
  assertUuid(input.mutationId, 'the mutation');
  const usage = await ownerUsage(client, workspaceId);
  if (!usage.active) return fail('account_locked', fileIds);
  const charge = writeChargeBytes(0n, held.revisions.length, 1);
  if (!passesLimit(usage, charge, charge, 0n))
    await client.query(
      'select notesapp_add_usage($1, $2::bigint, $3::bigint)',
      [workspaceId, charge.toString(), '0'],
    );
  const revisions = answeredRevisions(held, []);
  const outcome: AcceptedChangeset = {
    mutationId: input.mutationId,
    revisionIds: revisions.map((revision) => revision.revisionId),
    cursor: held.cursor,
    revisions,
    superseded: [],
  };
  await writeReceipt(db, actor, workspaceId, outcome, digest);
  return ok(outcome);
}
