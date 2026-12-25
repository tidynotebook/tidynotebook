/** The note moves that can need a message, until the server has them. */
import { cachedObject, memberSettingsKey } from '../lib/member-settings.ts';
import { noNoteMoves, type NoteMoves } from '../lib/note-moves.ts';
import { folderMovesOf, keptMoves, listOf, moveOf } from './kept-moves.ts';

export function parseNoteMoves(source: string | null): NoteMoves {
  const kept = cachedObject(source);
  if (kept === null) return noNoteMoves;
  return {
    notes: listOf(kept['notes']).flatMap((entry) => {
      const move = moveOf(entry);
      return move !== null &&
        entry !== null &&
        typeof entry === 'object' &&
        'fileId' in entry &&
        typeof entry.fileId === 'string'
        ? [{ ...move, fileId: entry.fileId }]
        : [];
    }),
    newFolders: listOf(kept['newFolders']).filter(
      (folder) => typeof folder === 'string',
    ),
    folders: folderMovesOf(kept['folders']),
  };
}

export const noteMovesKey = (accountId: string, workspaceId: string): string =>
  memberSettingsKey('note-moves', accountId, workspaceId);

export const { load: loadNoteMoves, keep: keepNoteMoves } = keptMoves(
  parseNoteMoves,
  ({ notes }) => notes.length === 0,
);
