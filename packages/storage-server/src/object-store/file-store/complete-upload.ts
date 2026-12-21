import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  link,
  mkdir,
  open,
  rename,
  rm,
  symlink,
  type FileHandle,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type {
  StoredPart,
  UploadCompletion,
  UploadCompletionOptions,
} from '../port.ts';
import { digestOf, existsAlready, isMissing, statOf } from './files.ts';
import type { FileLayout } from './layout.ts';
import { retireParts, selectedArchive } from './retire-parts.ts';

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

/** The file name of one part, which sorts in the order of the numbers. */
export function partName(partNumber: number): string {
  return `part-${String(partNumber).padStart(5, '0')}`;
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
 * Opens each part into `handles`, which the caller closes, and answers
 * whether every part is there with its size.
 */
async function openParts(
  folder: string,
  ordered: readonly StoredPart[],
  handles: FileHandle[],
  signal?: AbortSignal,
): Promise<'opened' | 'missing' | 'changed'> {
  for (const part of ordered) {
    signal?.throwIfAborted();
    let handle: FileHandle;
    try {
      handle = await open(join(folder, partName(part.partNumber)), 'r');
    } catch (error) {
      if (isMissing(error)) return 'missing';
      throw error;
    }
    handles.push(handle);
    if ((await handle.stat()).size !== part.size) return 'changed';
  }
  return 'opened';
}

/** Writes the parts to `target`, or answers `false` when one has other bytes. */
async function joinCheckedParts(
  handles: readonly FileHandle[],
  ordered: readonly StoredPart[],
  target: string,
  signal?: AbortSignal,
): Promise<boolean> {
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
    createWriteStream(target, { mode: 0o600 }),
    { signal },
  );
  return matched;
}

/** Puts the joined file at `target`, or answers `false` when one is there. */
async function publishLegacy(
  joined: string,
  target: string,
  signal?: AbortSignal,
): Promise<boolean> {
  await mkdir(dirname(target), { recursive: true });
  signal?.throwIfAborted();
  try {
    await link(joined, target);
    return true;
  } catch (error) {
    if (!existsAlready(error)) throw error;
    return false;
  }
}

/** Selects `candidate` as the archive, or answers `false` when it is late. */
async function selectArchive(
  folder: string,
  candidate: string,
): Promise<boolean> {
  try {
    // Creating a link is exclusive. A late join cannot replace the winner.
    await symlink(candidate, join(folder, 'archive'));
    return true;
  } catch (error) {
    if (!isMissing(error) && !existsAlready(error)) throw error;
    return false;
  }
}

/** An upload that no completion joined yet. */
type OpenUpload = {
  readonly folder: string;
  readonly completed: string;
  readonly target: string;
  readonly ordered: readonly StoredPart[];
  readonly legacy: boolean;
  /** Compares the object at `target` with the parts of the caller. */
  readonly verifyIntake: () => Promise<UploadCompletion>;
  /** The result of another completion that ended first, or `null`. */
  readonly existing: () => Promise<UploadCompletion | null>;
};

/** Joins the parts of an open upload and publishes the join. */
async function joinUpload(
  layout: FileLayout,
  options: FileStoreOptions,
  upload: OpenUpload,
  signal?: AbortSignal,
): Promise<UploadCompletion> {
  const { folder, completed, target, ordered, legacy, verifyIntake, existing } =
    upload;
  // Each part opens first, and its tag is read from that open file, so
  // a part sent again, which moves another file to the same name, cannot
  // put other bytes in the join than the bytes that the caller checked.
  const handles: FileHandle[] = [];
  const temporary = join(layout.scratch, `object-${randomUUID()}`);
  const candidate = `archive-${randomUUID()}`;
  let staged = false;
  let selected = false;
  try {
    const opened = await openParts(folder, ordered, handles, signal);
    if (opened === 'missing') return (await existing()) ?? 'changed';
    if (opened === 'changed') return 'changed';
    await options.onPartsChecked?.(folder);
    await mkdir(layout.scratch, { recursive: true });
    signal?.throwIfAborted();
    if (!(await joinCheckedParts(handles, ordered, temporary, signal)))
      return 'changed';
    signal?.throwIfAborted();
    if (legacy) {
      if (!(await publishLegacy(temporary, target, signal)))
        return verifyIntake();
      await rm(folder, { recursive: true, force: true });
      return 'completed';
    }
    await rename(temporary, join(folder, candidate));
    staged = true;
    await options.onArchiveStaged?.();
    signal?.throwIfAborted();
    selected = await selectArchive(folder, candidate);
    if (
      (await retireParts(layout, folder, completed, target)) === 'created' &&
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
}

/** Joins the parts of one upload into its object. */
export async function completeUpload(
  layout: FileLayout,
  options: FileStoreOptions,
  key: string,
  parts: readonly StoredPart[],
  signal?: AbortSignal,
  completion?: UploadCompletionOptions,
): Promise<UploadCompletion> {
  const folder = layout.uploadFolder(key);
  const completed = layout.completedFolder(folder);
  const target = layout.pathOf(key);
  const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
  const verifyIntake = async (): Promise<UploadCompletion> => {
    for (const expected of [ordered, ...(completion?.previousParts ?? [])])
      if (await matchesArchive(target, expected, signal)) return 'completed';
    return 'corrupt';
  };
  const existing = async (): Promise<UploadCompletion | null> => {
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
    await retireParts(layout, folder, completed, target);
    return (await existing()) ?? 'missing';
  }
  if ((await statOf(join(folder, 'key'))) === null)
    return (await existing()) ?? 'missing';
  return joinUpload(
    layout,
    options,
    {
      folder,
      completed,
      target,
      ordered,
      legacy: completion?.legacy === true,
      verifyIntake,
      existing,
    },
    signal,
  );
}
