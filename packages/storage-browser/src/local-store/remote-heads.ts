/**
 * How the state of the server meets the local work of one file.
 *
 * The ordered feed and the activation of a snapshot both ask these questions
 * before they move an accepted head.
 */
import { Dexie } from 'dexie';
import { contentDigest } from '@tidynotebook/core';
import { validateCursor } from '../migrations.ts';
import type { DraftRow, FileRow } from '../database.ts';
import {
  bodyOfDigest,
  byteLength,
  canHoldLostWords,
  draftsOfFile,
  hasWork,
  type HeadState,
  type LocalStoreContext,
} from './shared.ts';

/**
 * The file that one change of many files names: the file itself when the
 * transaction wrote one, and `null`, the whole workspace, when it wrote more.
 */
export function workspaceChangeFile(fileIds: readonly string[]): string | null {
  const unique = new Set(fileIds);
  return unique.size === 1 ? (fileIds[0] ?? null) : null;
}

/**
 * Stores the text of a version that the feed brought, and answers the text
 * that the device holds for it.
 *
 * The feed brings the work of a version, so its text comes from the document of
 * this device, which can also hold later words. A text that the device holds for
 * this version already stays, unless the new one is exactly the version.
 */
export async function storeServedText(
  ctx: LocalStoreContext,
  accountId: string,
  workspaceId: string,
  digest: string,
  text: string,
): Promise<string> {
  const held = await bodyOfDigest(ctx, accountId, workspaceId, digest);
  if (
    held !== null &&
    held !== text &&
    (await Dexie.waitFor(contentDigest(text))) !== digest
  )
    return held;
  await ctx.tables.contents.put({
    serverOrigin: ctx.serverOrigin,
    accountId,
    workspaceId,
    digest,
    text,
    bytes: null,
    size: byteLength(text),
  });
  return text;
}

export function createRemoteHeads(ctx: LocalStoreContext) {
  const { serverOrigin, tables } = ctx;

  /** The proof time of the stored cursor, which a new cursor row keeps. */
  const keptCurrentAt = async (
    accountId: string,
    workspaceId: string,
  ): Promise<{ readonly currentAt?: string }> => {
    const stored: unknown = await tables.cursors.get([
      serverOrigin,
      accountId,
      workspaceId,
    ]);
    if (stored === undefined) return {};
    const currentAt = validateCursor(stored).currentAt;
    return currentAt === undefined ? {} : { currentAt };
  };

  /**
   * Whether one draft says something that neither head says.
   *
   * A tombstone carries no text, so a deleted draft and a deleted head at the
   * same path say the same thing whatever text the draft still holds. Reading
   * the text of a deleted draft as work would keep the tombstone shadowing
   * the file for ever, and a restore on the server would never reach the
   * device.
   */
  const draftIsUnsentWork = (
    draft: DraftRow,
    heads: readonly HeadState[],
  ): boolean =>
    !heads.some(
      (head) =>
        draft.path === head.path &&
        draft.deleted === head.deleted &&
        (draft.deleted || (head.text !== null && draft.text === head.text)),
    );

  /**
   * Whether a draft of one file holds work that no head of it holds.
   *
   * This is the second half of the dirty test. A local head that is ahead of
   * the accepted head is unsubmitted work, and so is a draft whose text, path
   * or deletion state neither the current accepted head nor the arriving one
   * contains. Without the draft half, an arriving head moves the local head
   * while the draft keeps shadowing it, and the person then edits stale text
   * with no notice.
   *
   * A draft that one of the two heads already contains is not work: the
   * arriving head either states it or supersedes it, so the file follows the
   * server and `readCachedNote` removes the draft on the next open.
   *
   * A draft with the text of a head can also keep refused words of another tab.
   * Only a deletion has to move them now. All other heads join them later.
   *
   * A draft that an accepted deletion left with lost words is no work on the
   * note. It waits for Needs attention, and it must not hide the server.
   */
  const hasDivergentDraft = async (
    accountId: string,
    workspaceId: string,
    fileId: string,
    heads: readonly HeadState[],
  ): Promise<boolean> => {
    const drafts = await draftsOfFile(ctx, accountId, workspaceId, fileId);
    return drafts.some(
      (draft) =>
        !canHoldLostWords(draft) &&
        (draftIsUnsentWork(draft, heads) ||
          (hasWork(draft) && heads.at(-1)?.deleted === true)),
    );
  };

  /**
   * Removes every working copy of one file that holds no unsent work.
   *
   * A draft is recovery data for work that has not reached the server. A head
   * that arrives and already states what a draft says leaves that draft with
   * nothing to recover, and a draft that stays goes on shadowing the newer
   * head: `readCachedNote` opens its text, the person edits a version that
   * somebody else replaced, and a restore has no visible effect on the device
   * that asked for it.
   *
   * The caller runs this only where the accepted head follows the server, so
   * every surviving draft is one the dirty test named as real work, or one that
   * waits for Needs attention.
   */
  const dropSettledDrafts = async (
    accountId: string,
    workspaceId: string,
    fileId: string,
    heads: readonly HeadState[],
  ): Promise<void> => {
    for (const draft of await draftsOfFile(ctx, accountId, workspaceId, fileId))
      if (
        !canHoldLostWords(draft) &&
        !hasWork(draft) &&
        !draftIsUnsentWork(draft, heads)
      )
        await tables.drafts.delete([
          serverOrigin,
          accountId,
          workspaceId,
          draft.workingCopyId,
        ]);
  };

  /** The accepted state of one file as a comparable head. */
  const acceptedHeadState = async (
    accountId: string,
    workspaceId: string,
    file: FileRow | null,
  ): Promise<HeadState | null> => {
    if (file === null || file.acceptedHeadDigest === null) return null;
    return {
      path: file.path,
      deleted: file.deleted,
      text: await bodyOfDigest(
        ctx,
        accountId,
        workspaceId,
        file.acceptedHeadDigest,
      ),
    };
  };

  return {
    acceptedHeadState,
    dropSettledDrafts,
    hasDivergentDraft,
    keptCurrentAt,
  };
}
