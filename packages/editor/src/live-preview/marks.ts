import { syntaxTree } from '@codemirror/language';
import type { EditorState, Text } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { readWikiLink } from '@tidynotebook/markdown';
import { showsMarks, type RevealRange } from '../reveal.ts';
import { wikiLinkNode } from '../wiki-link-syntax.ts';

export type Span = { readonly from: number; readonly to: number };

/** The text that an inline node shows while its marks are hidden. */
export function shownText(doc: Text, node: SyntaxNode): Span {
  const nothing = { from: node.to, to: node.to };
  if (node.name === 'Image') return nothing;
  if (node.name === wikiLinkNode) {
    const link = readWikiLink(doc.sliceString(node.from, node.to), 0);
    return link === null
      ? nothing
      : { from: node.from + link.labelFrom, to: node.from + link.labelTo };
  }
  const start = node.firstChild;
  const end =
    node.name === 'Link' ? node.getChildren('LinkMark')[1] : node.lastChild;
  if (start === null || !end || end.from < start.to) return nothing;
  return { from: start.to, to: end.from };
}

/** Whether `selection` shows the marks of an inline node (`../reveal.ts`). */
export function nodeShowsMarks(
  doc: Text,
  node: SyntaxNode,
  selection: RevealRange,
): boolean {
  const text = shownText(doc, node);
  return showsMarks(selection, node, [
    { from: node.from, to: text.from },
    { from: text.to, to: node.to },
  ]);
}

/** Whether `selection` shows the marks of the link at `from` to `to`. */
export function linkShowsMarks(
  state: EditorState,
  { from, to }: Span,
  selection: RevealRange,
): boolean {
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1);
  while (node !== null && (node.from !== from || node.to !== to))
    node = node.parent;
  return node !== null && nodeShowsMarks(state.doc, node, selection);
}
