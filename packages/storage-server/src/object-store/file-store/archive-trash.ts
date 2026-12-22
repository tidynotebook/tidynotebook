import { mkdir, mkdtemp, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isMissing, statOf } from './files.ts';
import type { FileLayout } from './layout.ts';

const detachedName =
  /^(\d+)-(?:[a-zA-Z0-9]{6}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;

/** Moves an archive out of its live path, then removes it. */
export async function detachAndRemoveArchive(
  layout: FileLayout,
  path: string,
  signal?: AbortSignal,
): Promise<boolean> {
  signal?.throwIfAborted();
  await mkdir(layout.archiveTrash, { recursive: true });
  const detached = await mkdtemp(join(layout.archiveTrash, `${Date.now()}-`));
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

/** Removes what a stopped process left in the trash before `cutoff`. */
export async function removeStaleArchiveTrash(
  layout: FileLayout,
  cutoff: Date,
  signal?: AbortSignal,
): Promise<number> {
  signal?.throwIfAborted();
  const entries = await readdir(layout.archiveTrash).catch((error: unknown) => {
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
      (await detachAndRemoveArchive(
        layout,
        join(layout.archiveTrash, entry),
        signal,
      ))
    )
      removed += 1;
  }
  return removed;
}
