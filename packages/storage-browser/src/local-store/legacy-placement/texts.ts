import { recoverLegacyText } from '@tidynotebook/note-document';
import { validateLegacyBase } from '../../legacy-records.ts';
import {
  validateAcceptedFile,
  validateCheckpoint,
  validateContent,
} from '../../migrations.ts';
import type { LocalStoreContext } from '../shared.ts';

/**
 * The joined text of one piece of earlier work, or `null`.
 *
 * A base that this device no longer knows says nothing about where the work
 * belongs, so only work that already matches the document is joined then.
 */
export function joinedText(
  base: string | null,
  local: string,
  accepted: string,
): string | null {
  if (base === null) return local === accepted ? local : null;
  const outcome = recoverLegacyText({ base, local, accepted });
  return outcome.kind === 'merged' ? outcome.text : null;
}

/**
 * The text of the revision that a piece of work starts from, or `null`.
 *
 * A local checkpoint holds its own text, and the upgrade kept the text of
 * each server head that earlier work started from. A note that no revision
 * precedes starts from no text.
 */
export async function baseTextOf(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  revisionId: string | null,
): Promise<string | null> {
  const { serverOrigin, tables } = ctx;
  if (revisionId === null) return '';
  const stored: unknown = await tables.checkpoints.get([
    serverOrigin,
    accountId,
    workspaceId,
    revisionId,
  ]);
  if (stored !== undefined) {
    const checkpoint = validateCheckpoint(stored);
    const content: unknown = await tables.contents.get([
      serverOrigin,
      accountId,
      workspaceId,
      checkpoint.digest,
    ]);
    return content === undefined ? null : validateContent(content).text;
  }
  const kept: unknown = await tables.legacyBases.get([
    serverOrigin,
    accountId,
    workspaceId,
    revisionId,
  ]);
  return kept === undefined ? null : validateLegacyBase(kept).text;
}

/** Whether the server holds one note, as the mirror of this device says. */
export async function heldByServer(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  fileId: string,
): Promise<boolean> {
  const { serverOrigin, tables } = ctx;
  const stored: unknown = await tables.acceptedFiles.get([
    serverOrigin,
    accountId,
    workspaceId,
    fileId,
  ]);
  return (
    stored !== undefined &&
    validateAcceptedFile(stored).acceptedHeadRevisionId !== null
  );
}
