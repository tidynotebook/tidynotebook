/** Checks the path of a note before a write, and says why one cannot be used. */
import {
  maxPathBytes,
  maxSegmentBytes,
  normalizePath,
} from '@tidynotebook/core';
import { Buffer } from 'node:buffer';
import { ToolFailure } from './read-support.ts';

function reasonOf(path: string): string {
  const names = path.split('/');
  if (names.some((name) => Buffer.byteLength(name) > maxSegmentBytes))
    return `One folder or file name is too long. Use at most ${String(maxSegmentBytes)} bytes for each name.`;
  if (Buffer.byteLength(path) > maxPathBytes)
    return `It is too long. Use at most ${String(maxPathBytes)} bytes.`;
  if (path.includes('\\')) return 'Use / and not \\ between folders.';
  if (names.includes(''))
    return 'Do not start or end it with a slash, and do not use two slashes together.';
  if (names.some((name) => name === '.' || name === '..'))
    return 'Give the complete path from the top of the workspace, without . or .. as a name.';
  if (names.some((name) => name !== name.trim()))
    return 'Remove the spaces at the start or the end of each folder and file name.';
  return names.at(-1) === '.md'
    ? 'Give a name before .md.'
    : 'Remove the control characters and the characters that do not show.';
}

/** The stored form of a path. `field` names the input that holds the path. */
export function notePath(input: string, field = 'path'): string {
  const path = normalizePath(input);
  if (path.ok) return path.value;
  throw new ToolFailure(
    `The value of ${field} is not a valid path. ${reasonOf(input.normalize('NFC'))}`,
  );
}
