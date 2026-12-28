/**
 * What a drag of the tree needs to plan and to run its moves.
 *
 * The row that starts a drag hands these to it. The frame holds the state of a
 * drag from its start, and the rows load later, so the frame starts without
 * the rules, and a drag that runs always has them.
 */
import { applyMoves } from '../features/folders/apply-moves.ts';
import { planMove } from '../lib/folder-moves.ts';
import { waitsForList } from '../lib/tree-actions.ts';

export const treeDragMoves = { applyMoves, planMove, waitsForList };

export type TreeDragMoves = typeof treeDragMoves;
