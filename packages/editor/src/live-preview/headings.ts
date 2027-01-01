import { syntaxTree } from '@codemirror/language';
import {
  StateField,
  type EditorState,
  type Line,
  type Transaction,
} from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import { frontMatterFences } from '../front-matter.ts';
import { contentText, headingLevel } from '../heading-text.ts';
import type { NodeDrawers, PreviewCanvas } from './canvas.ts';

/** Draws a thematic break in place of its source characters. */
class RuleWidget extends WidgetType {
  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-np-rule';
    span.setAttribute('role', 'separator');
    return span;
  }

  override eq(): boolean {
    return true;
  }
}

const headingNames = [
  'ATXHeading1',
  'ATXHeading2',
  'ATXHeading3',
  'ATXHeading4',
  'ATXHeading5',
  'ATXHeading6',
  'SetextHeading1',
  'SetextHeading2',
];

/** Whether a line is the underline of a setext heading. */
function isUnderline(state: EditorState, line: Line): boolean {
  const end = line.from + line.text.trimEnd().length;
  const node = syntaxTree(state).resolveInner(end, -1);
  return (
    node.name === 'HeaderMark' &&
    node.from >= line.from &&
    node.parent?.name.startsWith('Setext') === true
  );
}

/** Whether a person changes the text with keys, and no paste or undo does. */
const isTyping = (transaction: Transaction): boolean =>
  (transaction.isUserEvent('input') &&
    !transaction.isUserEvent('input.paste') &&
    !transaction.isUserEvent('input.drop')) ||
  transaction.isUserEvent('delete');

/**
 * The start of the line that a person types now, or `null`.
 *
 * It tells an underline that is being typed from one that was there before.
 * The typing ends when the caret goes to another line. A key that brings the
 * caret to the underline of a heading, such as Backspace on the line below,
 * is no such typing. A paste and a drop end it. An undo, a redo and a remote
 * edit do not, because the rest of the line can still be a list or a rule.
 */
export const typedLine = StateField.define<number | null>({
  create: () => null,
  update(typed, transaction) {
    if (!transaction.docChanged && !transaction.selection) return typed;
    const { startState, state, changes } = transaction;
    const { from } = state.doc.lineAt(state.selection.main.head);
    if (!isTyping(transaction)) {
      if (typed === null || transaction.isUserEvent('input')) return null;
      // A remote edit can insert words or a whole line at the start of the line.
      return [-1, 1].some((side) => changes.mapPos(typed, side) === from)
        ? from
        : null;
    }
    const before = startState.doc.lineAt(changes.invertedDesc.mapPos(from, 1));
    return typed !== before.from && isUnderline(startState, before)
      ? null
      : from;
  },
});

function drawHeading(draw: PreviewCanvas, node: SyntaxNodeRef): boolean {
  const level = headingLevel(node.name);
  const atx = node.name.startsWith('ATX');
  const markerLine = atx
    ? draw.doc.lineAt(node.from)
    : draw.doc.lineAt(node.to);
  const contentTo = atx ? node.to : draw.doc.lineAt(markerLine.from - 1).to;
  // A setext underline decides the size of the line above it. While a person
  // types that underline, the text above keeps paragraph size. Without this
  // rule a single `-` or `=` typed under a paragraph, which is what a list or
  // a break starts with, resizes the paragraph until the next character
  // arrives. A caret that only visits the underline changes no size.
  const typing = !atx && draw.state.field(typedLine, false) === markerLine.from;
  if (!typing)
    draw.lineClass(
      node.from,
      contentTo,
      `cm-np-heading cm-np-h${String(level)}`,
    );
  draw.report({
    kind: 'heading',
    level,
    text: contentText(draw.state, node.from, node.to),
  });
  return true;
}

function drawHeaderMark(
  draw: PreviewCanvas,
  node: SyntaxNodeRef,
  parent: string,
): boolean {
  if (!parent.startsWith('ATXHeading')) {
    draw.dim(node.from, node.to);
    return false;
  }
  const line = draw.doc.lineAt(node.from);
  const source = draw.showsLines(node.from, node.to);
  if (node.from === node.node.parent?.from) {
    let end = node.to;
    while (end < line.to && /[ \t]/.test(draw.doc.sliceString(end, end + 1)))
      end += 1;
    if (source) {
      draw.hang(
        node.from,
        end,
        node.to - node.from > 3
          ? 'cm-np-heading-mark cm-np-heading-mark-long'
          : 'cm-np-heading-mark',
      );
      draw.dim(node.from, node.to);
    } else draw.hide(node.from, end);
  } else if (source) draw.dim(node.from, node.to);
  else {
    let start = node.from;
    while (
      start > line.from &&
      /[ \t]/.test(draw.doc.sliceString(start - 1, start))
    )
      start -= 1;
    draw.hide(start, node.to);
  }
  return false;
}

/** The constructs that divide a note: front matter, headings and breaks. */
export const headingNodes = (draw: PreviewCanvas): NodeDrawers => ({
  Frontmatter: (node) => {
    const last = Math.max(node.from, node.to - 1);
    draw.lineClass(node.from, last, 'cm-np-front-matter');
    draw.lineClass(node.from, node.from, 'cm-np-front-matter-open');
    draw.lineClass(last, last, 'cm-np-front-matter-close');
    const fences = frontMatterFences(node.node);
    for (const fence of fences === null ? [] : [fences.open, fences.close]) {
      draw.lineClass(fence.from, fence.from, 'cm-np-code-fence');
      draw.dim(fence.from, fence.to);
      if (!draw.showsLines(fence.from, fence.from))
        draw.lineClass(fence.from, fence.from, 'cm-np-code-fence-quiet');
    }
    // The YAML language owns the nested highlighting. Front matter is one
    // metadata block and never a set of Markdown headings.
    draw.report({ kind: 'front-matter' });
    return false;
  },
  ...Object.fromEntries(
    headingNames.map((name) => [
      name,
      (node: SyntaxNodeRef) => drawHeading(draw, node),
    ]),
  ),
  HeaderMark: (node, parent) => drawHeaderMark(draw, node, parent),
  HorizontalRule: (node) => {
    draw.report({ kind: 'thematic-break' });
    draw.lineClass(node.from, node.to, 'cm-np-rule-line');
    if (draw.showsLines(node.from, node.to)) draw.dim(node.from, node.to);
    else
      draw.add(
        Decoration.replace({ widget: new RuleWidget() }).range(
          node.from,
          node.to,
        ),
      );
    return false;
  },
});
