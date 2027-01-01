/**
 * The folder moves whose marks the server does not have yet, on this device.
 *
 * They wait in their order.
 */
import { isWorkRemoved } from '../app/kept-account.ts';
import { cachedObject, memberSettingsKey } from '../lib/member-settings.ts';
import type { FolderMove } from '../lib/read-only-folders.ts';
import { folderMovesOf, keptMoves } from '../lib/kept-moves.ts';

export type KeptFolderMoves = {
  /** The moves of the person, the oldest first. */
  readonly moves: readonly FolderMove[];
  /** The marks that the finished moves take along, in the order to send. */
  readonly marks: readonly FolderMove[];
};

export const noFolderMoves: KeptFolderMoves = { moves: [], marks: [] };

export function parseFolderMoves(source: string | null): KeptFolderMoves {
  const kept = cachedObject(source);
  return kept === null
    ? noFolderMoves
    : {
        moves: folderMovesOf(kept['moves']),
        marks: folderMovesOf(kept['marks']),
      };
}

export const folderMovesKey = (
  accountId: string,
  workspaceId: string,
): string => memberSettingsKey('folder-moves', accountId, workspaceId);

export const { load: loadFolderMoves, keep: keepFolderMoves } = keptMoves(
  parseFolderMoves,
  ({ moves, marks }) => moves.length + marks.length === 0,
);

export function addFolderMove(
  accountId: string,
  workspaceId: string,
  move: FolderMove,
): void {
  if (isWorkRemoved(accountId)) return;
  const key = folderMovesKey(accountId, workspaceId);
  const kept = loadFolderMoves(key);
  keepFolderMoves(key, { ...kept, moves: [...kept.moves, move] });
}
