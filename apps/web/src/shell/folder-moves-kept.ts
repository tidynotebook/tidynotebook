/**
 * The folder moves whose marks the server does not have yet, on this device.
 *
 * The person can close the app before a rename reaches the server, so the
 * moves wait here in their order. All tabs share them.
 */
import {
  cachedObject,
  memberSettingsKey,
  readKeptSetting,
} from '../lib/member-settings.ts';
import type { FolderMove } from '../lib/read-only-folders.ts';

export type KeptFolderMoves = {
  /** The moves of the person, the oldest first. */
  readonly moves: readonly FolderMove[];
  /** The marks that the finished moves take along, in the order to send. */
  readonly marks: readonly FolderMove[];
};

export const noFolderMoves: KeptFolderMoves = { moves: [], marks: [] };

/** The moves of a page whose browser stores nothing. */
const unstored = new Map<string, KeptFolderMoves>();

function movesOf(value: unknown): readonly FolderMove[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: unknown) =>
    entry !== null &&
    typeof entry === 'object' &&
    'from' in entry &&
    'to' in entry &&
    typeof entry.from === 'string' &&
    typeof entry.to === 'string'
      ? [{ from: entry.from, to: entry.to }]
      : [],
  );
}

export function parseFolderMoves(source: string | null): KeptFolderMoves {
  const kept = cachedObject(source);
  return kept === null
    ? noFolderMoves
    : { moves: movesOf(kept['moves']), marks: movesOf(kept['marks']) };
}

export const folderMovesKey = (
  accountId: string,
  workspaceId: string,
): string => memberSettingsKey('folder-moves', accountId, workspaceId);

export function loadFolderMoves(key: string): KeptFolderMoves {
  return unstored.get(key) ?? parseFolderMoves(readKeptSetting(key));
}

export function keepFolderMoves(key: string, next: KeptFolderMoves): void {
  try {
    if (next.moves.length + next.marks.length === 0)
      window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(next));
    unstored.delete(key);
  } catch {
    unstored.set(key, next);
  }
}

export function addFolderMove(key: string, move: FolderMove): void {
  const kept = loadFolderMoves(key);
  keepFolderMoves(key, { ...kept, moves: [...kept.moves, move] });
}
