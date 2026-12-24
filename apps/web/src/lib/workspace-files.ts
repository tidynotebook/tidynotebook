/**
 * The files of the open workspace, as this device holds them.
 *
 * A save of an open note announces a change several times a minute. A read of
 * every row for each of them takes longer than a frame in a large workspace,
 * so a change that names its file reads only that file.
 */
import type { LocalChange, LocalWorkspaceFiles } from '@tidynotebook/sync';

/** More changed files than this cost less as one read of the workspace. */
const mostSingleReads = 8;

/** The files that changed since the last read, or `'all'`. */
export type ChangedFiles = ReadonlySet<string> | 'all';

/** Adds one change to those that wait for a read. */
export function withChange(
  waiting: ChangedFiles,
  change: Pick<LocalChange, 'fileId'>,
): ChangedFiles {
  if (waiting === 'all' || change.fileId === null) return 'all';
  if (waiting.has(change.fileId)) return waiting;
  if (waiting.size === mostSingleReads) return 'all';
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

/** The files after a read of one of them, in the order of their paths. */
export function withFile(
  all: LocalWorkspaceFiles,
  fileId: string,
  read: LocalWorkspaceFiles,
): LocalWorkspaceFiles {
  const [file] = read.files;
  const isSamePlace = all.files.some(
    (entry) => entry.fileId === fileId && entry.path === file?.path,
  );
  const files =
    file !== undefined && isSamePlace
      ? all.files.map((entry) => (entry.fileId === fileId ? file : entry))
      : [
          ...all.files.filter((entry) => entry.fileId !== fileId),
          ...read.files,
        ].sort((left, right) =>
          left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
        );
  return {
    files,
    heldPaths: [
      ...all.heldPaths.filter((entry) => entry.fileId !== fileId),
      ...read.heldPaths,
    ],
    synced: read.synced,
  };
}
