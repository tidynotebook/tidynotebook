/** Stores one picture as an attachment of the workspace. */
import { finalizeAttachment, uploadAttachment } from '@tidynotebook/api-client';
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
 * Uploads one picture through the generated operations and answers its path,
 * or the sentence of the refusal. It throws when the request stops.
 */
export async function uploadImage(
  store: LocalStore,
  workspaceId: string,
  file: File,
): Promise<UploadedImage | ImageProblem> {
  if (file.size > maxPastedBytes)
    return { problem: imageUploadTooLarge(), canRetry: false };
  if (file.size === 0)
    return { problem: imageUploadInvalid(), canRetry: false };
  const uploaded = await uploadAttachment({
    path: { workspaceId },
    body: { file },
  });
  if (uploaded.error !== undefined || uploaded.data === undefined)
    return refused(uploaded.error);
  const fileId = generateUUID();
  const revisionId = generateUUID();
  const name = sanitizeAttachmentName(file.name);
  const path = `attachments/${fileId}-${name}`;
  const finalized = await finalizeAttachment({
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
