import {
  deleteFile,
  getFile,
  restoreRevision,
  type AcceptedRevision,
} from '@tidynotebook/api-client';
import { generateUUID } from '@tidynotebook/core';
import { observeDocument } from '@tidynotebook/storage-browser';
import { base64, bytesOfBase64 } from '@tidynotebook/sync';
import { problemMessage } from '../../app/problem-message.ts';
import { undoOf, type AppRun } from '../../lib/app-changes.ts';
import { problemCode } from '../../lib/problem-text.ts';

export type UndoOutcome =
  | { readonly ok: true; readonly revisions: readonly AcceptedRevision[] }
  | { readonly ok: false; readonly stale: boolean; readonly message: string };

function refused(error: unknown): UndoOutcome {
  const code = problemCode(error);
  if (code === 'path_conflict')
    return {
      ok: false,
      stale: false,
      message:
        'Another note uses the earlier name now. Rename that note, then undo again.',
    };
  return {
    ok: false,
    stale: code === 'stale_head' || code === 'not_found' || code === 'purged',
    message:
      code === 'stale_head' ? changedMeanwhile.message : problemMessage(error),
  };
}

const changedMeanwhile = {
  ok: false,
  stale: true,
  message:
    'The note changed after this page read it. Nothing was undone. See its version history.',
} as const;

/**
 * Undoes what an app did to one note, as a new version on top of its versions.
 *
 * The request names the version that the page shows, so the server refuses it
 * when somebody changed the note after that.
 */
export async function undoRun(
  run: AppRun,
  deviceId: string,
): Promise<UndoOutcome> {
  const undo = undoOf(run);
  if (undo === null) return changedMeanwhile;
  const { workspaceId, fileId, file } = run.newest;
  const path = { workspaceId, fileId };
  const ids = {
    mutationId: generateUUID(),
    revisionId: generateUUID(),
    deviceId,
  };
  if (undo.kind === 'restore') {
    const { data, error } = await restoreRevision({
      path,
      body: {
        ...ids,
        clientTime: new Date().toISOString(),
        targetRevisionId: undo.revisionId,
        expectedHead: file.headRevisionId,
        path: undo.path,
        message: null,
      },
    });
    return data === undefined
      ? refused(error)
      : { ok: true, revisions: data.revisions };
  }
  const { data: read, error: unread } = await getFile({
    path,
    query: { content: 'full' },
  });
  if (read === undefined) return refused(unread);
  const { head } = read;
  if (
    head === null ||
    head.revisionId !== file.headRevisionId ||
    typeof head.document !== 'string' ||
    typeof head.epoch !== 'number'
  )
    return changedMeanwhile;
  const { data, error } = await deleteFile({
    path,
    headers: { 'if-match': `"${head.revisionId}"` },
    body: {
      ...ids,
      document: {
        update: null,
        epoch: head.epoch,
        observed: base64(observeDocument(bytesOfBase64(head.document))),
      },
    },
  });
  return data === undefined
    ? refused(error)
    : { ok: true, revisions: data.accepted.revisions };
}
