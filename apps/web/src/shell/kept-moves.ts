/**
 * Moves that wait on this device for an answer of the server.
 *
 * The person can close the app before a move reaches the server, so the moves
 * stay in the browser settings. All tabs share them.
 */
import { readKeptSetting } from '../lib/member-settings.ts';
import type { FolderMove } from '../lib/read-only-folders.ts';

export type KeptMoves<T> = {
  readonly load: (key: string) => T;
  readonly keep: (key: string, next: T) => void;
};

export function keptMoves<T>(
  parse: (source: string | null) => T,
  isEmpty: (moves: T) => boolean,
): KeptMoves<T> {
  /** The moves of a page whose browser stores nothing. */
  const unstored = new Map<string, T>();
  return {
    load: (key) => unstored.get(key) ?? parse(readKeptSetting(key)),
    keep(key, next) {
      try {
        if (isEmpty(next)) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, JSON.stringify(next));
        unstored.delete(key);
      } catch {
        unstored.set(key, next);
      }
    },
  };
}

export const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : [];

/** The move of an entry with two paths, or `null`. */
export function moveOf(entry: unknown): FolderMove | null {
  return entry !== null &&
    typeof entry === 'object' &&
    'from' in entry &&
    'to' in entry &&
    typeof entry.from === 'string' &&
    typeof entry.to === 'string'
    ? { from: entry.from, to: entry.to }
    : null;
}

export const folderMovesOf = (value: unknown): readonly FolderMove[] =>
  listOf(value).flatMap((entry) => moveOf(entry) ?? []);
