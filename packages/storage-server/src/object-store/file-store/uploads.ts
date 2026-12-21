import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { exactLength } from '../exact-length.ts';
import { partNumberOf, readActivityInWorker } from '../file-activity.ts';
import { archiveImportPrefix } from '../keys.ts';
import type { ObjectStore, PendingUpload, StoredPart } from '../port.ts';
import {
  detachAndRemoveArchive,
  removeStaleArchiveTrash,
} from './archive-trash.ts';
import {
  completeUpload,
  partName,
  type FileStoreOptions,
} from './complete-upload.ts';
import { digestOf, isMissing, statOf, writeWhole } from './files.ts';
import type { FileLayout } from './layout.ts';
import { retireParts, selectedArchive } from './retire-parts.ts';

async function removeUploadDirectory(
  layout: FileLayout,
  key: string,
  folder: string,
  signal?: AbortSignal,
): Promise<void> {
  if (key.startsWith(archiveImportPrefix)) {
    await detachAndRemoveArchive(layout, folder, signal);
  } else {
    signal?.throwIfAborted();
    await rm(folder, { recursive: true, force: true });
  }
}

async function partsOf(
  layout: FileLayout,
  key: string,
  signal?: AbortSignal,
): Promise<readonly StoredPart[] | null> {
  const folder = layout.uploadFolder(key);
  const completed = layout.completedFolder(folder);
  if ((await statOf(completed)) !== null) return null;
  signal?.throwIfAborted();
  if (
    (await selectedArchive(folder)) !== null &&
    (await retireParts(layout, folder, completed, layout.pathOf(key))) !==
      'missing'
  )
    return null;
  if ((await statOf(join(folder, 'key'))) === null) return null;
  if ((await statOf(layout.pathOf(key)))?.isFile()) return null;
  const parts: StoredPart[] = [];
  for (const name of await readdir(folder)) {
    const partNumber = partNumberOf(name);
    if (partNumber === null) continue;
    const part = join(folder, name);
    const found = await statOf(part);
    if (found !== null) {
      try {
        const tag = await digestOf(createReadStream(part), signal);
        parts.push({ partNumber, size: found.size, tag });
      } catch (error) {
        if (!isMissing(error)) throw error;
      }
    }
  }
  return parts.sort((a, b) => a.partNumber - b.partNumber);
}

/** The uploads in parts of the directory. */
export function fileUploads(
  layout: FileLayout,
  options: FileStoreOptions,
): Pick<
  ObjectStore,
  | 'startUpload'
  | 'declaredSize'
  | 'writePart'
  | 'listParts'
  | 'completeUpload'
  | 'abortUpload'
  | 'abortUploadSession'
  | 'uploadSession'
  | 'removeUploadMarker'
  | 'removeStaleArchiveTrash'
  | 'listUploads'
  | 'lastUploadActivity'
  | 'lastUploadPartActivity'
> {
  return {
    async startUpload(key, size) {
      const folder = layout.uploadFolder(key);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      // The size goes first, so an upload with a marker always has one.
      await writeFile(join(folder, 'size'), String(size), { mode: 0o600 });
      await writeFile(join(folder, 'key'), key, { mode: 0o600 });
    },

    async declaredSize(key) {
      const folder = layout.uploadFolder(key);
      const active = (await statOf(join(folder, 'key'))) !== null;
      let text: string;
      try {
        text = await readFile(
          join(active ? folder : layout.completedFolder(folder), 'size'),
          'utf8',
        );
      } catch (error) {
        if (!isMissing(error)) throw error;
        return null;
      }
      if (!/^[0-9]{1,16}$/.test(text))
        throw new Error('Tidy Notebook: the size of an upload has no shape.');
      return Number(text);
    },

    async writePart(key, partNumber, body, size) {
      const checked = exactLength(body, size);
      const folder = layout.uploadFolder(key);
      if (
        (await statOf(join(folder, 'key'))) === null ||
        (await statOf(layout.completedFolder(folder))) !== null ||
        (await statOf(layout.pathOf(key)))?.isFile()
      ) {
        checked.destroy();
        return false;
      }
      return writeWhole(
        layout,
        join(folder, partName(partNumber)),
        checked,
        'exists',
      );
    },

    listParts: (key, signal) => partsOf(layout, key, signal),

    completeUpload: (key, parts, signal, completion) =>
      completeUpload(layout, options, key, parts, signal, completion),

    async abortUpload(key, signal) {
      const folder = layout.uploadFolder(key);
      await removeUploadDirectory(layout, key, folder, signal);
      await removeUploadDirectory(
        layout,
        key,
        layout.completedFolder(folder),
        signal,
      );
    },

    async abortUploadSession(key, _sessionId, signal) {
      await removeUploadDirectory(
        layout,
        key,
        layout.uploadFolder(key),
        signal,
      );
    },

    uploadSession: () => Promise.resolve(null),

    async removeUploadMarker(key, signal) {
      await removeUploadDirectory(
        layout,
        key,
        layout.completedFolder(layout.uploadFolder(key)),
        signal,
      );
    },

    removeStaleArchiveTrash: (cutoff, signal) =>
      removeStaleArchiveTrash(layout, cutoff, signal),

    async *listUploads(prefix, signal): AsyncGenerator<PendingUpload> {
      for (const directory of [layout.uploads, layout.completedUploads]) {
        signal?.throwIfAborted();
        if ((await statOf(directory)) === null) continue;
        for (const name of await readdir(directory)) {
          signal?.throwIfAborted();
          const marker = join(directory, name, 'key');
          let key: string;
          try {
            key = await readFile(marker, { encoding: 'utf8', signal });
          } catch (error) {
            if (isMissing(error)) continue;
            throw error;
          }
          const found = await statOf(marker);
          if (found === null || !key.startsWith(prefix)) continue;
          yield { key, startedAt: found.mtime };
        }
      }
    },

    async lastUploadActivity(key, signal) {
      const folder = layout.uploadFolder(key);
      // Publishing or replacing a part renames it into the upload directory.
      const completed = layout.completedFolder(folder);
      if (signal) return readActivityInWorker([folder, completed], signal);
      return (
        ((await statOf(folder)) ?? (await statOf(completed)))?.mtime ?? null
      );
    },

    lastUploadPartActivity(key, signal) {
      const folder = layout.uploadFolder(key);
      return readActivityInWorker(
        [folder, layout.completedFolder(folder)],
        signal,
        true,
      );
    },
  };
}
