/** The note moves that can need a message, until the server has them. */
import { cachedObject } from '../lib/member-settings.ts';
import {
  noNoteMoves,
  noteMovesOf,
  withNoteMoves,
  type NoteMoves,
} from '../lib/note-moves.ts';
import type { MoveSignal } from '../features/folders/move-signal.ts';
import type { FilesValue } from './files-context.ts';
import { folderMovesOf, keptMoves, listOf, moveOf } from './kept-moves.ts';
import { noteMovesKey } from './note-moves-key.ts';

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

export const { load: loadNoteMoves, keep: keepNoteMoves } = keptMoves(
  parseNoteMoves,
  ({ notes }) => notes.length === 0,
);

/**
 * Keeps a finished move that can need a message, with the lists from before it.
 * Answers whether there is one.
 */
export function keepMove(
  accountId: string,
  signal: MoveSignal,
  before: Pick<FilesValue, 'notes' | 'paths'> | undefined,
): boolean {
  const key = noteMovesKey(accountId, signal.workspaceId);
  const kept = loadNoteMoves(key);
  const next =
    signal.kind === 'folder-moved'
      ? { ...noNoteMoves, folders: [signal.folder] }
      : before === undefined
        ? noNoteMoves
        : noteMovesOf(before.notes, before.paths, signal.moves);
  if (kept.notes.length + next.notes.length === 0) return false;
  keepNoteMoves(key, withNoteMoves(kept, next));
  return true;
}
