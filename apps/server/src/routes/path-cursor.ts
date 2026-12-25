/**
 * The cursor of a list of notes in the order of their paths.
 *
 * The prefix names the list, so the cursor of one list is refused by another.
 */
import {
  decodeFileCursor,
  encodeFileCursor,
  normalizePath,
} from '@tidynotebook/core';
import { RequestContractError } from '../plugins/problem.ts';

type PathPosition = { readonly path: string; readonly fileId: string };

export function writePathCursor(
  prefix: string,
  { path, fileId }: PathPosition,
): string {
  return prefix + encodeFileCursor({ sort: 'path', key: path, fileId });
}

export function readPathCursor(
  prefix: string,
  cursor: string,
  message: string,
): PathPosition {
  const position = cursor.startsWith(prefix)
    ? decodeFileCursor(cursor.slice(prefix.length), 'path')
    : null;
  if (position === null || !normalizePath(position.key).ok)
    throw new RequestContractError('query', [{ path: '/cursor', message }]);
  return { path: position.key, fileId: position.fileId };
}
