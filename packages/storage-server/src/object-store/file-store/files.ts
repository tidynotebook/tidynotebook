import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, type Stats } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FileLayout } from './layout.ts';

export async function digestOf(
  body: Readable,
  signal?: AbortSignal,
): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(body, hash, { signal });
  return hash.digest('hex');
}

/** The stat of a path, or `null` when nothing is there. */
export async function statOf(path: string): Promise<Stats | null> {
  try {
    return await stat(path);
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

/** Whether a file system failure says that the path is not there. */
export function isMissing(error: unknown): boolean {
  if (error === null || typeof error !== 'object') return false;
  const code: unknown = Object.fromEntries(Object.entries(error))['code'];
  return code === 'ENOENT' || code === 'ENOTDIR';
}

export function existsAlready(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'EEXIST';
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
export async function writeWhole(
  layout: FileLayout,
  target: string,
  checked: Readable,
  folder: 'make' | 'exists',
): Promise<boolean> {
  const temporary = join(layout.scratch, `object-${randomUUID()}`);
  try {
    await mkdir(layout.scratch, { recursive: true });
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
