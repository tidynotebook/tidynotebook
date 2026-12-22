import {
  type ArchiveImportPart,
  type ArchiveImportUpload,
  importPartsProblem,
  OperationalError,
} from '@tidynotebook/core';
import type { ObjectStore } from '@tidynotebook/storage-server';
import type { ArchiveJobLease } from '../archive-jobs.ts';
import {
  archiveTooLarge,
  noImport,
  partsRefused,
  withImportStorage,
} from './failures.ts';

export async function joinImportUpload(
  objects: ObjectStore,
  key: string,
  size: number,
  lease: ArchiveJobLease,
  upload: ArchiveImportUpload | null,
  record:
    ((parts: readonly ArchiveImportPart[] | null) => Promise<void>) | undefined,
): Promise<void> {
  const { signal } = lease;
  const previousParts = [...(upload?.previousParts ?? [])];
  let parts =
    upload === null
      ? await withImportStorage(() => objects.listParts(key, signal))
      : upload.parts;
  if (parts === null) {
    const joined = await withImportStorage(() => objects.size(key, signal));
    if (joined === null) throw noImport();
    if (joined !== size) throw partsRefused();
    if (upload === null) await record?.(null);
    return;
  }
  for (let retry = 0; retry < 3; retry += 1) {
    const problem = importPartsProblem(parts, size);
    if (problem === 'too_large') throw archiveTooLarge();
    if (problem !== null) throw partsRefused();
    const expected = parts;
    await record?.(expected);
    lease.assertHeld();
    const joined = await withImportStorage(() =>
      objects.completeUpload(key, expected, signal, {
        legacy: record === undefined,
        previousParts,
      }),
    );
    if (joined === 'completed') return;
    if (joined === 'missing') throw noImport();
    if (joined === 'corrupt') throw partsRefused();
    if (record === undefined) throw partsRefused();
    // A previous request can still publish the intake after its response
    // timed out. Retain its manifest while retrying with replacement parts.
    const refreshed = await withImportStorage(() =>
      objects.listParts(key, signal),
    );
    if (refreshed !== null) {
      previousParts.push(expected);
      parts = refreshed;
    }
  }
  throw new OperationalError(
    'unavailable',
    'The import parts are changing. Try again.',
  );
}
