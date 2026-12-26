/** The versions that only give a note a new name. */
import type { ChangesetInput } from '@tidynotebook/core';
import { readDocumentText } from '@tidynotebook/note-document';
import type { CheckpointRow, FileRow } from '../database.ts';
import { validateCheckpoint, validateQueueRow } from '../migrations.ts';
import { readDocumentRow } from './documents.ts';
import { bodyOfDigest, type LocalStoreContext } from './shared.ts';

async function versionOf(
  { tables }: LocalStoreContext,
  { serverOrigin, accountId, workspaceId }: FileRow,
  revisionId: string | undefined,
): Promise<CheckpointRow | null> {
  if (revisionId === undefined) return null;
  const stored: unknown = await tables.checkpoints.get([
    serverOrigin,
    accountId,
    workspaceId,
    revisionId,
  ]);
  return stored === undefined ? null : validateCheckpoint(stored);
}

/**
 * One version of a save, with the text that the server has for it.
 *
 * An earlier release put the words of a draft in the version of a new name,
 * also when the document lacked them. The save of a name carries no words, so
 * that text is no proof that the server has them. The version then takes the
 * text that the server had before it.
 */
export async function provenVersion(
  ctx: LocalStoreContext,
  file: FileRow | null,
  version: CheckpointRow,
  { revisions }: ChangesetInput,
): Promise<CheckpointRow> {
  const saved = revisions.find(({ id }) => id === version.revisionId);
  if (
    file === null ||
    saved?.content.kind !== 'markdown' ||
    saved.content.document.work.kind !== 'none'
  )
    return version;
  const accepted = file.acceptedHeadDigest;
  const parent = await versionOf(ctx, file, version.parents[0]);
  if (accepted === null || version.digest === parent?.digest) return version;
  const { accountId, workspaceId, digest } = version;
  const text = await bodyOfDigest(ctx, accountId, workspaceId, digest);
  const row = await readDocumentRow(ctx.tables, version);
  return text === null ||
    row === null ||
    readDocumentText(row.bytes).includes(text)
    ? version
    : { ...version, digest: accepted };
}

/**
 * Corrects the version that a draft builds on, and those before it, while their
 * saves wait. The caller runs inside a transaction that covers the queue, the
 * versions, the texts and the documents.
 */
export async function proveWaitingVersion(
  ctx: LocalStoreContext,
  file: FileRow | null,
  revisionId: string | null | undefined,
): Promise<void> {
  if (file === null) return;
  const waiting: CheckpointRow[] = [];
  const seen = new Set<string>();
  let version = await versionOf(ctx, file, revisionId ?? undefined);
  // A version that comes again is a corrupt graph, as in `expectedHeadOfParent`.
  while (version?.accepted === false && !seen.has(version.revisionId)) {
    seen.add(version.revisionId);
    waiting.push(version);
    version = await versionOf(ctx, file, version.parents[0]);
  }
  const { tables } = ctx;
  // The text of a version is compared with that of its corrected parent.
  for (const one of waiting.reverse()) {
    const { serverOrigin, accountId, workspaceId, mutationId } = one;
    const stored: unknown = await tables.queue.get([
      serverOrigin,
      accountId,
      workspaceId,
      mutationId,
    ]);
    if (stored === undefined) continue;
    const { input } = validateQueueRow(stored);
    const proven = await provenVersion(ctx, file, one, input);
    if (proven !== one) await tables.checkpoints.put(proven);
  }
}
