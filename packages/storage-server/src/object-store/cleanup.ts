/**
 * The cleanup of what nobody finished (record 0192).
 *
 * An upload stages its bytes for a finalize that may never come, and an
 * import may never send its last part. Each one waits under `stagingPrefix`,
 * and this cleanup removes what is older than `stagingLifetimeMs`, in either
 * adapter. The reclaim of `attachments.ts` takes the row of an abandoned
 * upload after the same day, so the two agree about what is abandoned.
 */
import {
  importIntakeFromKey,
  stagingPrefix,
  uploadMarkerSuffix,
} from './keys.ts';
import type { ObjectStore } from './port.ts';

export type ArchiveDelete = {
  readonly key: string;
  readonly action: 'object' | 'session' | 'marker';
  readonly sessionId?: string | null;
  readonly retirementObservedAt?: Date;
  readonly retirementDeleteStarted?: true;
};

export type ArchiveIntakeCandidate = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly importId: string;
  readonly observedAt: Date;
  readonly activityReadFailed?: true;
  readonly activityVerified?: true;
};

export async function deleteArchiveObject(
  store: ObjectStore,
  { key, action, sessionId }: ArchiveDelete,
  signal?: AbortSignal,
): Promise<void> {
  signal?.throwIfAborted();
  switch (action) {
    case 'object':
      return signal ? store.remove(key, signal) : store.remove(key);
    case 'session':
      return signal
        ? store.abortUploadSession(key, sessionId ?? null, signal)
        : store.abortUploadSession(key, sessionId ?? null);
    case 'marker':
      return signal
        ? store.removeUploadMarker(key, signal)
        : store.removeUploadMarker(key);
  }
}

/** How long a staged object or an open upload waits for its next request. */
export const stagingLifetimeMs = 24 * 60 * 60 * 1000;

/** What one run of the cleanup removed. */
export type StaleObjectsRemoved = {
  readonly objects: number;
  readonly uploads: number;
};

/** Removes every staged object and every open upload older than a day. */
export async function removeStaleObjects(
  store: ObjectStore,
  now: Date,
  deferArchiveIntakes = false,
  signal?: AbortSignal,
): Promise<StaleObjectsRemoved> {
  const cutoff = now.getTime() - stagingLifetimeMs;
  // Each list is read whole before the first removal, so a store that pages
  // its list never skips an entry that a removal moved.
  const uploads: string[] = [];
  for await (const upload of store.listUploads(stagingPrefix, signal)) {
    signal?.throwIfAborted();
    if (
      upload.startedAt.getTime() < cutoff &&
      (!deferArchiveIntakes || importIntakeFromKey(upload.key) === null)
    )
      uploads.push(upload.key);
  }
  for (const key of uploads) {
    signal?.throwIfAborted();
    await store.abortUpload(key, signal);
  }
  const objects: string[] = [];
  for await (const item of store.list(stagingPrefix, signal)) {
    signal?.throwIfAborted();
    const key = item.key.endsWith(uploadMarkerSuffix)
      ? item.key.slice(0, -uploadMarkerSuffix.length)
      : item.key;
    if (
      item.modifiedAt.getTime() < cutoff &&
      (!deferArchiveIntakes || importIntakeFromKey(key) === null)
    )
      objects.push(item.key);
  }
  for (const key of objects) {
    signal?.throwIfAborted();
    await store.remove(key, signal);
  }
  const detached =
    (await store.removeStaleArchiveTrash?.(new Date(cutoff), signal)) ?? 0;
  return { objects: objects.length + detached, uploads: uploads.length };
}
