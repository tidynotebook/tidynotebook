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
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream, type Stats } from 'node:fs';
import {
  access,
  constants,
  link,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  readlink,
  rename,
  rm,
  rmdir,
  stat,
  statfs,
  symlink,
  writeFile,
  type FileHandle,
} from 'node:fs/promises';
import { basename, dirname, join, relative, sep } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { exactLength } from './exact-length.ts';
import { partNumberOf, readActivityInWorker } from './file-activity.ts';
import { archiveImportPrefix, isObjectKey, isObjectPrefix } from './keys.ts';
import type {
  ObjectStore,
  PendingUpload,
  StoredObject,
  StoredPart,
} from './port.ts';

async function digestOf(body: Readable, signal?: AbortSignal): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(body, hash, { signal });
  return hash.digest('hex');
}

/** The stat of a path, or `null` when nothing is there. */
async function statOf(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Whether a file system failure says that the path is not there. */
function isMissing(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const code: unknown = Object.fromEntries(Object.entries(error))['code'];
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function existsAlready(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
}

/** The file name of one part, which sorts in the order of the numbers. */
function partName(partNumber: number): string {
  return `part-${String(partNumber).padStart(5, '0')}`;
}

/** Opens the object store on the directory `root`. */
/** What a test may do inside the file store. Production passes nothing. */
export type FileStoreOptions = {
  /**
   * Runs inside a completion, after the parts are checked and before they
   * are read. The check against a part sent again in that window needs it,
   * and no public call reaches the window.
   */
  readonly onPartsChecked?: (folder: string) => Promise<void>;
  /** Pauses a staged join before it tries to publish the upload record. */
  readonly onArchiveStaged?: () => Promise<void>;
};

export function openFileObjectStore(
  root: string,
  options: FileStoreOptions = {},
): ObjectStore {
  const scratch = join(root, 'tmp');
  const uploads = join(root, 'uploads');
  const completedUploads = join(root, 'completed-uploads');
  const archiveTrash = join(root, 'archive-trash');
  const detachedName =
    /^(\d+)-(?:[a-zA-Z0-9]{6}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

  function pathOf(key: string): string {
    if (!isObjectKey(key))
      throw new Error(
        'Tidy Notebook: the object key has a shape that no key has.',
      );
    return join(root, ...key.split('/'));
  }

  function uploadFolder(key: string): string {
    if (!isObjectKey(key))
      throw new Error(
        'Tidy Notebook: the object key has a shape that no key has.',
      );
    return join(uploads, createHash('sha256').update(key).digest('hex'));
  }

  function completedFolder(folder: string): string {
    return join(completedUploads, basename(folder));
  }

  async function detachAndRemoveArchive(
    path: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    signal?.throwIfAborted();
    await mkdir(archiveTrash, { recursive: true });
    const detached = await mkdtemp(join(archiveTrash, `${Date.now()}-`));
    try {
      signal?.throwIfAborted();
      // Only one replica can move the live path. A delete that outlives its
      // claim removes only its private path, even after another replica retries.
      await rename(path, join(detached, 'contents'));
    } catch (error) {
      await rmdir(detached).catch(() => undefined);
      if (isMissing(error) && (await statOf(path)) === null) return false;
      throw error;
    }
    await rm(detached, { recursive: true, force: true });
    return true;
  }

  async function removeUploadDirectory(
    key: string,
    folder: string,
    signal?: AbortSignal,
  ): Promise<void> {
    if (key.startsWith(archiveImportPrefix)) {
      await detachAndRemoveArchive(folder, signal);
    } else {
      signal?.throwIfAborted();
      await rm(folder, { recursive: true, force: true });
    }
  }

  async function selectedArchive(folder: string): Promise<string | null> {
    try {
      return await readlink(join(folder, 'archive'));
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async function retireParts(
    folder: string,
    completed: string,
    target: string,
  ): Promise<'created' | 'existing' | 'missing'> {
    const winner =
      (await selectedArchive(folder)) ?? (await selectedArchive(completed));
    if (winner === null) return 'missing';
    // Older replicas read the ZIP at its original path. Publish that path
    // before moving the writable directory out of their view.
    await mkdir(dirname(target), { recursive: true });
    let published: 'created' | 'existing' = 'created';
    try {
      await link(join(folder, winner), target);
    } catch (error) {
      if (!(await statOf(target))?.isFile()) throw error;
      published = 'existing';
    }
    await mkdir(completedUploads, { recursive: true });
    try {
      await rename(folder, completed);
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
    for (const name of await readdir(completed)) {
      if (
        partNumberOf(name) !== null ||
        name.startsWith('archive-') ||
        name === 'archive'
      )
        await rm(join(completed, name), { force: true });
    }
    return published;
  }

  async function matchesArchive(
    path: string,
    parts: readonly StoredPart[],
    signal?: AbortSignal,
  ): Promise<boolean> {
    const size = parts.reduce((sum, part) => sum + part.size, 0);
    if ((await statOf(path))?.size !== size) return false;
    let start = 0;
    for (const part of parts) {
      const end = start + part.size;
      if (
        part.size === 0 ||
        (await digestOf(
          createReadStream(path, { start, end: end - 1 }),
          signal,
        )) !== part.tag
      )
        return false;
      start = end;
    }
    return true;
  }

  /**
   * Writes a checked body to `target`, through a file of `tmp/`, and
   * answers whether `target` holds it.
   *
   * The caller checks the body with `exactLength` before its first await, so
   * a failure of the sender in between has a reader that takes it. An
   * object makes the folder of its key. A part does not: when its upload
   * folder went away while the part arrived, the part goes too and the
   * answer is `false`.
   */
  async function writeWhole(
    target: string,
    checked: Readable,
    folder: 'make' | 'exists',
  ): Promise<boolean> {
    const temporary = join(scratch, `object-${randomUUID()}`);
    try {
      await mkdir(scratch, { recursive: true });
      await pipeline(checked, createWriteStream(temporary, { mode: 0o600 }));
      if (folder === 'make') await mkdir(dirname(target), { recursive: true });
      await rename(temporary, target);
      return true;
    } catch (error) {
      await rm(temporary, { force: true });
      if (folder === 'exists' && isMissing(error)) return false;
      throw error;
    }
  }

  async function partsOf(
    key: string,
    signal?: AbortSignal,
  ): Promise<readonly StoredPart[] | null> {
    const folder = uploadFolder(key);
    const completed = completedFolder(folder);
    if ((await statOf(completed)) !== null) return null;
    signal?.throwIfAborted();
    if (
      (await selectedArchive(folder)) !== null &&
      (await retireParts(folder, completed, pathOf(key))) !== 'missing'
    )
      return null;
    if ((await statOf(join(folder, 'key'))) === null) return null;
    if ((await statOf(pathOf(key)))?.isFile()) return null;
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

  return {
    kind: 'filesystem',

    async write(key, body, size) {
      await writeWhole(pathOf(key), exactLength(body, size), 'make');
    },

    async read(key) {
      const path = pathOf(key);
      const found = await statOf(path);
      if (found === null || !found.isFile()) return null;
      return createReadStream(path);
    },

    async openLocalArchive(key, signal) {
      signal?.throwIfAborted();
      try {
        return await open(pathOf(key), 'r');
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
    },

    async size(key) {
      const found = await statOf(pathOf(key));
      return found !== null && found.isFile() ? found.size : null;
    },

    async copy(from, to, signal) {
      const source = pathOf(from);
      const target = pathOf(to);
      await mkdir(dirname(target), { recursive: true });
      signal?.throwIfAborted();
      try {
        await link(source, target);
      } catch (error) {
        if (isMissing(error)) return { copied: false, settled: true };
        throw error;
      }
      return { copied: true, settled: true };
    },

    async promote(from, to) {
      const source = pathOf(from);
      const target = pathOf(to);
      if ((await statOf(target)) !== null) {
        await rm(source, { force: true });
        return true;
      }
      await mkdir(dirname(target), { recursive: true });
      try {
        await rename(source, target);
        return true;
      } catch (error) {
        if (isMissing(error)) return false;
        throw error;
      }
    },

    async remove(key, signal) {
      signal?.throwIfAborted();
      if (key.startsWith(archiveImportPrefix)) {
        await detachAndRemoveArchive(pathOf(key), signal);
        return;
      }
      await rm(pathOf(key), { force: true });
    },

    async removePrefix(prefix) {
      if (!isObjectPrefix(prefix))
        throw new Error(
          'Tidy Notebook: the object prefix has no shape of a key.',
        );
      await rm(join(root, ...prefix.slice(0, -1).split('/')), {
        recursive: true,
        force: true,
      });
    },

    async *list(prefix, signal): AsyncGenerator<StoredObject> {
      signal?.throwIfAborted();
      if (!isObjectPrefix(prefix))
        throw new Error(
          'Tidy Notebook: the object prefix has no shape of a key.',
        );
      const folder = join(root, ...prefix.slice(0, -1).split('/'));
      if ((await statOf(folder)) === null) return;
      for (const entry of await readdir(folder, {
        recursive: true,
        withFileTypes: true,
      })) {
        signal?.throwIfAborted();
        if (!entry.isFile()) continue;
        const path = join(entry.parentPath, entry.name);
        const found = await statOf(path);
        if (found === null) continue;
        yield {
          key: relative(root, path).split(sep).join('/'),
          modifiedAt: found.mtime,
        };
      }
    },

    async startUpload(key, size) {
      const folder = uploadFolder(key);
      await mkdir(folder, { recursive: true, mode: 0o700 });
      // The size goes first, so an upload with a marker always has one.
      await writeFile(join(folder, 'size'), String(size), { mode: 0o600 });
      await writeFile(join(folder, 'key'), key, { mode: 0o600 });
    },

    async declaredSize(key) {
      const folder = uploadFolder(key);
      const active = (await statOf(join(folder, 'key'))) !== null;
      let text: string;
      try {
        text = await readFile(
          join(active ? folder : completedFolder(folder), 'size'),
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
      const folder = uploadFolder(key);
      if (
        (await statOf(join(folder, 'key'))) === null ||
        (await statOf(completedFolder(folder))) !== null ||
        (await statOf(pathOf(key)))?.isFile()
      ) {
        checked.destroy();
        return false;
      }
      return writeWhole(join(folder, partName(partNumber)), checked, 'exists');
    },

    listParts: partsOf,

    async completeUpload(key, parts, signal, completion) {
      const folder = uploadFolder(key);
      const completed = completedFolder(folder);
      const target = pathOf(key);
      const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      const verifyIntake = async () => {
        for (const expected of [ordered, ...(completion?.previousParts ?? [])])
          if (await matchesArchive(target, expected, signal))
            return 'completed';
        return 'corrupt';
      };
      const existing = async () => {
        if (
          !(await statOf(target))?.isFile() ||
          ((await statOf(completed)) === null &&
            (await statOf(join(folder, 'key'))) !== null)
        )
          return null;
        return verifyIntake();
      };
      signal?.throwIfAborted();
      const prior = await existing();
      if (prior !== null) {
        return prior;
      }
      if ((await selectedArchive(folder)) !== null) {
        await retireParts(folder, completed, target);
        return (await existing()) ?? 'missing';
      }
      if ((await statOf(join(folder, 'key'))) === null)
        return (await existing()) ?? 'missing';
      // Each part opens first, and its tag is read from that open file, so
      // a part sent again, which moves another file to the same name, cannot
      // put other bytes in the join than the bytes that the caller checked.
      const handles: FileHandle[] = [];
      const temporary = join(scratch, `object-${randomUUID()}`);
      const candidate = `archive-${randomUUID()}`;
      let staged = false;
      let selected = false;
      try {
        for (const part of ordered) {
          signal?.throwIfAborted();
          let handle: FileHandle;
          try {
            handle = await open(join(folder, partName(part.partNumber)), 'r');
          } catch (error) {
            if (isMissing(error)) return (await existing()) ?? 'changed';
            throw error;
          }
          handles.push(handle);
          if ((await handle.stat()).size !== part.size) return 'changed';
        }
        await options.onPartsChecked?.(folder);
        await mkdir(scratch, { recursive: true });
        signal?.throwIfAborted();
        let matched = true;
        await pipeline(
          async function* () {
            for (const [index, handle] of handles.entries()) {
              const hash = createHash('sha256');
              for await (const chunk of handle.createReadStream({
                start: 0,
                autoClose: false,
              })) {
                if (!Buffer.isBuffer(chunk))
                  throw new Error('An archive part must contain bytes.');
                hash.update(chunk);
                yield chunk;
              }
              if (hash.digest('hex') !== ordered[index]?.tag) {
                matched = false;
                return;
              }
            }
          },
          createWriteStream(temporary, { mode: 0o600 }),
          { signal },
        );
        if (!matched) return 'changed';
        signal?.throwIfAborted();
        if (completion?.legacy) {
          await mkdir(dirname(target), { recursive: true });
          signal?.throwIfAborted();
          try {
            await link(temporary, target);
          } catch (error) {
            if (!existsAlready(error)) throw error;
            return verifyIntake();
          }
          await rm(folder, { recursive: true, force: true });
          return 'completed';
        }
        await rename(temporary, join(folder, candidate));
        staged = true;
        await options.onArchiveStaged?.();
        signal?.throwIfAborted();
        try {
          // Creating a link is exclusive. A late join cannot replace the winner.
          await symlink(candidate, join(folder, 'archive'));
          selected = true;
        } catch (error) {
          if (!isMissing(error) && !existsAlready(error)) throw error;
        }
        if (
          (await retireParts(folder, completed, target)) === 'created' &&
          selected
        )
          return 'completed';
        return (await existing()) ?? 'missing';
      } catch (error) {
        // The parts stay, so a later completion joins them again.
        signal?.throwIfAborted();
        if (isMissing(error)) {
          const joined = await existing();
          if (joined !== null) return joined;
        }
        throw error;
      } finally {
        for (const handle of handles) await handle.close();
        await rm(temporary, { force: true });
        if (staged && !selected) {
          await rm(join(folder, candidate), { force: true });
          await rm(join(completed, candidate), { force: true });
        }
      }
    },

    async abortUpload(key, signal) {
      const folder = uploadFolder(key);
      await removeUploadDirectory(key, folder, signal);
      await removeUploadDirectory(key, completedFolder(folder), signal);
    },

    async abortUploadSession(key, _sessionId, signal) {
      await removeUploadDirectory(key, uploadFolder(key), signal);
    },

    uploadSession: () => Promise.resolve(null),

    async removeUploadMarker(key, signal) {
      await removeUploadDirectory(
        key,
        completedFolder(uploadFolder(key)),
        signal,
      );
    },

    async removeStaleArchiveTrash(cutoff, signal) {
      signal?.throwIfAborted();
      const entries = await readdir(archiveTrash).catch((error: unknown) => {
        if (isMissing(error)) return [];
        throw error;
      });
      let removed = 0;
      for (const entry of entries) {
        signal?.throwIfAborted();
        const detachedAt = detachedName.exec(entry)?.[1];
        if (
          detachedAt !== undefined &&
          Number(detachedAt) < cutoff.getTime() &&
          (await detachAndRemoveArchive(join(archiveTrash, entry), signal))
        )
          removed += 1;
      }
      return removed;
    },

    async *listUploads(prefix, signal): AsyncGenerator<PendingUpload> {
      for (const directory of [uploads, completedUploads]) {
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
      const folder = uploadFolder(key);
      // Publishing or replacing a part renames it into the upload directory.
      const completed = completedFolder(folder);
      if (signal) return readActivityInWorker([folder, completed], signal);
      return (
        ((await statOf(folder)) ?? (await statOf(completed)))?.mtime ?? null
      );
    },

    lastUploadPartActivity(key, signal) {
      const folder = uploadFolder(key);
      return readActivityInWorker(
        [folder, completedFolder(folder)],
        signal,
        true,
      );
    },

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
