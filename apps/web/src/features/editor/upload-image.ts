/** Stores one picture as an attachment of the workspace. */
import {
  finalizeAttachment,
  getAccount,
  uploadAttachment,
} from '@tidynotebook/api-client';
import { generateUUID } from '@tidynotebook/core';
import type { LocalStore } from '@tidynotebook/sync';
import {
  imageUploadFailure,
  imageUploadInvalid,
  imageUploadTooLarge,
  isImageRefusal,
} from '../../lib/image-upload-feedback.ts';
import { problemCode } from '../../lib/problem-text.ts';
import { webLogger } from '../../logging.ts';
import {
  maxPastedBytes,
  sanitizeAttachmentName,
} from './note-editor-attachments.ts';

export type UploadedImage = {
  readonly name: string;
  /** The path of the attachment in the workspace. */
  readonly path: string;
  readonly revisionId: string;
};

/** Why an image did not go up, and whether the same file can go later. */
export type ImageProblem = {
  readonly problem: string;
  readonly canRetry: boolean;
};

/** Keep the existing safe problem event separate from the fixed screen text. */
function refused(error: unknown): ImageProblem {
  const code = problemCode(error);
  if (code !== null) webLogger.emit('web.problem', { problemCode: code });
  return {
    problem: imageUploadFailure(error),
    canRetry: !isImageRefusal(error),
  };
}

/**
 * Why a request now would not be the one of `accountId`, or `null`. The cookie
 * of the browser decides that, so only the server can answer.
 */
export async function wrongAccount(
  accountId: string,
  signal?: AbortSignal,
): Promise<ImageProblem | null> {
  const { data, error } = await getAccount(signal ? { signal } : {});
  if (data === undefined) return refused(error);
  return data.accountId === accountId
    ? null
    : {
        problem:
          'Another account is signed in now. Sign in with your account, then try again.',
        canRetry: true,
      };
}

/**
 * Uploads one picture of an account through the generated operations and
 * answers its path, or the sentence of the refusal. It throws when the request
 * stops.
 */
export async function uploadImage(
  store: Pick<LocalStore, 'deviceId'>,
  {
    accountId,
    workspaceId,
  }: { readonly accountId: string; readonly workspaceId: string },
  file: File,
  signal?: AbortSignal,
): Promise<UploadedImage | ImageProblem> {
  if (file.size > maxPastedBytes)
    return { problem: imageUploadTooLarge(), canRetry: false };
  if (file.size === 0)
    return { problem: imageUploadInvalid(), canRetry: false };
  const request = signal ? { signal } : {};
  const before = await wrongAccount(accountId, signal);
  if (before !== null) return before;
  const uploaded = await uploadAttachment({
    ...request,
    path: { workspaceId },
    body: { file },
  });
  if (uploaded.error !== undefined || uploaded.data === undefined)
    return refused(uploaded.error);
  const after = await wrongAccount(accountId, signal);
  if (after !== null) return after;
  const fileId = generateUUID();
  const revisionId = generateUUID();
  const name = sanitizeAttachmentName(file.name);
  const path = `attachments/${fileId}-${name}`;
  const finalized = await finalizeAttachment({
    ...request,
    path: { workspaceId, objectId: uploaded.data.objectId },
    body: {
      fileId,
      revisionId,
      mutationId: generateUUID(),
      deviceId: store.deviceId,
      path,
      digest: uploaded.data.digest,
    },
  });
  return finalized.error === undefined
    ? { name, path, revisionId }
    : refused(finalized.error);
}
