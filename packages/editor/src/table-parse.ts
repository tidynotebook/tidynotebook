/** Parses a note far enough to know all rows of a table. */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { Tree } from '@lezer/common';

/** How long a command that writes a table may parse to find all its rows. */
const wholeTableBudget = 1000;

/**
 * Parses until text after the block at `pos` proves the end of the block.
 * `endOf` reads the end as the tree states it now. The parse goes on before
 * the first read, because a tree that ends in the first line of a table states
 * a paragraph there. False when the time does not suffice.
 */
export function parsePastEnd(
  state: EditorState,
  pos: number,
  endOf: () => number | null,
): boolean {
  const limit = Date.now() + wholeTableBudget;
  let end = pos;
  for (let ahead = 4096; ; ahead *= 2) {
    const upto = Math.min(state.doc.length, end + ahead);
    const time = Math.max(1, limit - Date.now());
    if (ensureSyntaxTree(state, upto, time) === null) return false;
    const next = endOf();
    if (next === null || next === end) return next !== null;
    end = next;
  }
}

/** Finish a table that crosses the current parser boundary. */
export function tableTree(state: EditorState, from: number, to: number): Tree {
  let tree = ensureSyntaxTree(state, to, 250) ?? syntaxTree(state);
  for (;;) {
    let end = to;
    let found = false;
    tree.iterate({
      from,
      to,
      enter(node) {
        if (node.name !== 'Table') return true;
        found = true;
        end = Math.max(end, node.to);
        return false;
      },
    });
    if (!found || end >= state.doc.length) return tree;
    // Parsing a little beyond the table proves its end. A partial table
    // grows until the parser reaches its last row. No source scan is used.
    const next = ensureSyntaxTree(
      state,
      Math.min(state.doc.length, end + 4096),
      // A table can have up to 10,000 cells. Finish this bounded block
      // before sizing it, including when other tests or views use the CPU.
      250,
    );
    if (next === null || next === tree) return tree;
    let nextEnd = to;
    next.iterate({
      from,
      to,
      enter(node) {
        if (node.name !== 'Table') return true;
        nextEnd = Math.max(nextEnd, node.to);
        return false;
      },
    });
    tree = next;
    if (nextEnd <= end) return tree;
  }
}
