import { link, mkdir, readdir, readlink, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { partNumberOf } from '../file-activity.ts';
import { isMissing, statOf } from './files.ts';
import type { FileLayout } from './layout.ts';

/** The joined archive that won the upload in `folder`, or `null`. */
export async function selectedArchive(folder: string): Promise<string | null> {
  try {
    return await readlink(join(folder, 'archive'));
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Publishes the archive that won and removes the parts that it joined. */
export async function retireParts(
  layout: FileLayout,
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
  await mkdir(layout.completedUploads, { recursive: true });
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
