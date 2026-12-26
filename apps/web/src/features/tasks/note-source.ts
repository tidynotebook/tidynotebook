/**
 * The note that a task comes from. The task keeps the address of the note as
 * its source link, so an older version of the app keeps it as well.
 */
import type { Task } from '@tidynotebook/core';
import { sourceAddress } from './source-link.ts';

export type SourceNote = {
  readonly workspaceId: string;
  readonly fileId: string;
  /** The path of the note in the app, with the heading of the line. */
  readonly path: string;
};

const notePath = /^\/w\/([^/]+)\/notes\/([^/]+)\/?$/;

/**
 * The host is not compared: one server can have more than one address, and the
 * note opens in this app in each case.
 */
export function sourceNote(
  task: Pick<Task, 'source' | 'workspaceId'>,
): SourceNote | null {
  const address = sourceAddress(task.source?.url);
  const [, workspaceId, fileId] =
    (address && notePath.exec(address.pathname)) ?? [];
  if (!address || !fileId || workspaceId !== task.workspaceId) return null;
  return {
    workspaceId,
    fileId,
    path: `/w/${workspaceId}/notes/${fileId}${address.hash}`,
  };
}
