/**
 * The files of the open workspace, as this device holds them.
 *
 * A save of an open note announces a change several times a minute. A read of
 * every row for each of them takes longer than a frame in a large workspace,
 * so a change that names its file reads only that file. One read takes all files
 * that wait, because each read also goes through the queue and the kept texts.
 */
import type { LocalChange, LocalWorkspaceFiles } from '@tidynotebook/sync';

/** More changed files than this read the whole workspace. */
const mostChangedFiles = 8;

/** The files that changed since the last read, or `'all'`. */
export type ChangedFiles = ReadonlySet<string> | 'all';

/** Adds one change to those that wait for a read. */
export function withChange(
  waiting: ChangedFiles,
  change: Pick<LocalChange, 'fileId'>,
): ChangedFiles {
  if (waiting === 'all' || change.fileId === null) return 'all';
  if (waiting.has(change.fileId)) return waiting;
  if (waiting.size === mostChangedFiles) return 'all';
  return new Set([...waiting, change.fileId]);
}

/** Whether a change can alter the list of the files or their paths. */
export function changesFiles(change: Pick<LocalChange, 'kind'>): boolean {
  return (
    change.kind === 'draft' ||
    change.kind === 'queue' ||
    change.kind === 'file' ||
    change.kind === 'conflict' ||
    change.kind === 'purge' ||
    change.kind === 'reset'
  );
}

/** The files after a read of the changed ones, in the order of their paths. */
export function withFiles(
  all: LocalWorkspaceFiles,
  changed: ReadonlySet<string>,
  read: LocalWorkspaceFiles,
): LocalWorkspaceFiles {
  const isOther = (entry: { readonly fileId: string }): boolean =>
    !changed.has(entry.fileId);
  const next = new Map(read.files.map((file) => [file.fileId, file]));
  const before = all.files.filter((entry) => !isOther(entry));
  const keepsOrder =
    before.length === next.size &&
    before.every((entry) => next.get(entry.fileId)?.path === entry.path);
  const files = keepsOrder
    ? all.files.map((entry) => next.get(entry.fileId) ?? entry)
    : [...all.files.filter(isOther), ...read.files].sort((left, right) =>
        left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
      );
  return {
    files,
    heldPaths: [...all.heldPaths.filter(isOther), ...read.heldPaths],
    synced: read.synced,
  };
}
