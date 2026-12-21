/**
 * The object store on a directory of the server (record 0192).
 *
 * It is the store of an installation that names no other, and the store that
 * every installation used before record 0192. An object lives at its key
 * under the root. A write goes to a file of `tmp/` first and moves into place
 * whole, so a reader never sees half an object. An upload in parts keeps one
 * folder under `uploads/`, named by the digest of its key, with the key in
 * the file `key` and one file for each part. Only `startUpload` makes that
 * folder, so a part that arrives after an abort has nowhere to go.
 *
 * A file of `tmp/` that a stopped process left behind goes with the daily
 * cleanup of `apps/server/src/jobs/object-cleanup.ts`.
 */
import { access, constants, statfs } from 'node:fs/promises';
import type { FileStoreOptions } from './file-store/complete-upload.ts';
import { fileLayout } from './file-store/layout.ts';
import { fileObjects } from './file-store/objects.ts';
import { fileUploads } from './file-store/uploads.ts';
import type { ObjectStore } from './port.ts';

/** Opens the object store on the directory `root`. */
export function openFileObjectStore(
  root: string,
  options: FileStoreOptions = {},
): ObjectStore {
  const layout = fileLayout(root);

  return {
    kind: 'filesystem',
    ...fileObjects(layout),
    ...fileUploads(layout, options),

    async probe() {
      try {
        await access(root, constants.R_OK | constants.W_OK);
        return true;
      } catch {
        return false;
      }
    },

    async room() {
      const volume = await statfs(root);
      return volume.bavail * volume.bsize;
    },

    close() {
      // A directory holds no connection.
    },
  };
}
