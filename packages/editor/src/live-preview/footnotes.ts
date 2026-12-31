import { syntaxTree } from '@codemirror/language';
import type { EditorState, Text } from '@codemirror/state';
import type { SyntaxNode, SyntaxNodeRef, Tree } from '@lezer/common';
import { footnoteIdentifier } from '@tidynotebook/markdown';
import {
  footnoteDefinitionNode,
  footnoteLabelNode,
  footnoteMarkNode,
  footnoteReferenceNode,
} from '../footnote-syntax.ts';
import type { NodeDrawers, PreviewCanvas } from './canvas.ts';
import type { PreviewNode } from './structure.ts';

/** The label of a footnote reference or definition node, or null. */
function footnoteLabelOf(doc: Text, node: SyntaxNode): string | null {
  const label = node.getChild(footnoteLabelNode);
  return label === null ? null : doc.sliceString(label.from, label.to);
}

/** The blocks that can hold a footnote definition. */
const definitionContainers = new Set([
  'Document',
  'Body',
  'Blockquote',
  'BulletList',
  'OrderedList',
  'ListItem',
  footnoteDefinitionNode,
]);

/** The defined footnote identifiers of each tree, built once per tree. */
const definedByTree = new WeakMap<Tree, ReadonlySet<string>>();

/**
 * Whether a footnote label names a definition of the note.
 *
 * A definition is a block, so the walk enters only the blocks that can hold
 * one and never the text of a paragraph. A tree belongs to one document, and
 * a new tree comes with each change, so the identifiers are kept per tree.
 *
 * A view parses a long note in slices, so the tree can stop before the end
 * of the note, where a definition often stands. While it does, every label
 * of the GFM rule counts as defined, because the parser has not read the
 * rest yet. The tree that reaches the end rebuilds the preview, and a label
 * with no definition then goes back to its text.
 */
function footnoteDefined(
  state: EditorState,
  onVisit: () => void,
): (identifier: string) => boolean {
  const tree = syntaxTree(state);
  if (tree.length < state.doc.length) return () => true;
  let defined = definedByTree.get(tree);
  if (defined === undefined) {
    const found = new Set<string>();
    tree.iterate({
      enter: (node) => {
        onVisit();
        if (node.name === footnoteDefinitionNode) {
          const label = footnoteLabelOf(state.doc, node.node);
          if (label !== null) found.add(footnoteIdentifier(label));
        }
        return definitionContainers.has(node.name);
      },
    });
    definedByTree.set(tree, found);
    defined = found;
  }
  const known = defined;
  return (identifier) => known.has(identifier);
}

/**
 * Draws the marks and the label of one footnote node.
 *
 * The label is a raised mark in the link colour, as the published page
 * links it. Its brackets hide, and they come back dimmed while the source
 * shows.
 */
function footnoteMarks(
  draw: PreviewCanvas,
  owner: SyntaxNode,
  source: boolean,
): void {
  for (
    let child = owner.firstChild;
    child !== null && child.name !== 'Paragraph';
    child = child.nextSibling
  ) {
    if (child.name === footnoteLabelNode)
      draw.mark(child.from, child.to, 'cm-np-footnote');
    else if (child.name === footnoteMarkNode)
      draw.marker(child.from, child.to, source);
  }
}

function drawDefinition(draw: PreviewCanvas, node: SyntaxNodeRef): boolean {
  const label = footnoteLabelOf(draw.doc, node.node) ?? '';
  const inner: PreviewNode[] = [];
  draw.report({
    kind: 'footnote-definition',
    label: label.toLowerCase(),
    structure: inner,
  });
  draw.startNested(inner);
  const last =
    node.to > node.from && draw.doc.lineAt(node.to).from === node.to
      ? node.to - 1
      : node.to;
  draw.lineClass(node.from, last, 'cm-np-footnote-definition');
  // The label is the marker of the block, so it follows the reveal rule
  // of every block marker: its source shows while the selection touches
  // its line.
  const source = draw.showsLines(node.from, node.from);
  const end = node.node.getChildren(footnoteMarkNode).at(-1)?.to ?? node.from;
  if (source)
    draw.hang(node.from, end, 'cm-np-footnote-mark', { 'data-label': label });
  footnoteMarks(draw, node.node, source);
  return true;
}

export const footnoteNodes = (draw: PreviewCanvas): NodeDrawers => {
  // The definitions are read only when a reference is on the screen. Their
  // walk covers the blocks of the whole note, and a key on a note with no
  // reference in view must not pay for it.
  let definedLabels: ((identifier: string) => boolean) | null = null;
  const footnoteIsDefined = (identifier: string): boolean => {
    definedLabels ??= footnoteDefined(draw.state, () => {
      draw.visited += 1;
    });
    return definedLabels(identifier);
  };
  return {
    [footnoteReferenceNode]: (node) => {
      // A reference is a footnote only when the note defines its label, as
      // GFM reads it. Any other `[^label]` stays the text it is.
      const label = footnoteLabelOf(draw.doc, node.node);
      if (label === null || !footnoteIsDefined(footnoteIdentifier(label)))
        return false;
      draw.report({ kind: 'footnote-reference', label: label.toLowerCase() });
      footnoteMarks(draw, node.node, draw.showsSource(node.from, node.to));
      return false;
    },
    [footnoteDefinitionNode]: (node) => drawDefinition(draw, node),
    [footnoteMarkNode]: () => false,
    [footnoteLabelNode]: () => false,
  };
};
