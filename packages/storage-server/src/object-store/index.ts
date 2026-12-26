/**
 * The object store of an installation: the port, its two adapters, the keys,
 * and the cleanup of what nobody finished.
 */
import { openFileObjectStore } from './file-store.ts';
import type { ObjectCallCounter } from './calls.ts';
import type { ObjectStore } from './port.ts';
import { openS3ObjectStore } from './s3-store.ts';
import { defaultS3Timeouts, type S3StoreSettings } from './s3-store/bucket.ts';

export { openFileObjectStore } from './file-store.ts';
export type { FileStoreOptions } from './file-store/complete-upload.ts';
export { openS3ObjectStore } from './s3-store.ts';
export {
  defaultS3Timeouts,
  type S3StoreSettings,
  type S3Timeouts,
} from './s3-store/bucket.ts';
export {
  IncompleteListError,
  isRefusedObjectError,
  isTemporaryObjectError,
} from './s3-store/errors.ts';
export { BodyLengthError } from './exact-length.ts';
export {
  s3CallKind,
  type ObjectCallCounter,
  type ObjectCallKind,
} from './calls.ts';
export {
  accountImportPrefix,
  archiveImportPrefix,
  attachmentKey,
  importIntakeFromKey,
  importKey,
  importAttachmentKey,
  importAttemptKey,
  importAttemptPrefix,
  legacyStagingKey,
  probePrefix,
  isObjectKey,
  stagingKey,
  stagingPrefix,
  workspaceAttachmentsPrefix,
  workspacePrefix,
} from './keys.ts';
export {
  givenNames,
  removeStaleObjects,
  deleteArchiveObject,
  type ArchiveDelete,
  type ArchiveIntakeCandidate,
  stagingLifetimeMs,
  type StaleObjectsRemoved,
} from './cleanup.ts';
export type {
  MultipartCursor,
  MultipartSession,
  ObjectStore,
  ObjectStoreKind,
  PendingUpload,
  StoredObject,
  StoredPart,
  UploadCompletion,
} from './port.ts';
export { archiveMultipartPageSize } from './port.ts';

/** Which store an installation names, with what that store needs. */
export type ObjectStoreSettings =
  | { readonly kind: 'filesystem'; readonly root: string }
  | ({ readonly kind: 's3' } & S3StoreSettings);

/**
 * Opens the store that the settings name.
 *
 * @param count told the kind of each call that an S3 store makes. The file
 *   store makes no call to a service and tells nothing.
 */
export function openObjectStore(
  settings: ObjectStoreSettings,
  count?: ObjectCallCounter,
): ObjectStore {
  return settings.kind === 'filesystem'
    ? openFileObjectStore(settings.root)
    : openS3ObjectStore(settings, defaultS3Timeouts, count);
}
