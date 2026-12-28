import { syntaxTree } from '@codemirror/language';
import { StateField, type EditorState } from '@codemirror/state';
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

/** Whether the caret is on the underline of a setext heading. */
function caretOnUnderline(state: EditorState): boolean {
  const line = state.doc.lineAt(state.selection.main.head);
  const node = syntaxTree(state).resolveInner(line.to, -1);
  return (
    node.name === 'HeaderMark' &&
    node.from >= line.from &&
    node.parent?.name.startsWith('Setext') === true
  );
}

/**
 * The start of the line that a person types now, or `null`.
 *
 * It tells an underline that is being typed from one that a person only
 * visits. The typing ends when the caret goes to another line. A change to
 * the underline of a heading that was there before is no such typing.
 */
export const typedLine = StateField.define<number | null>({
  create: () => null,
  update(typed, transaction) {
    if (!transaction.docChanged && !transaction.selection) return typed;
    const { doc, selection } = transaction.state;
    const { from } = doc.lineAt(selection.main.head);
    if (!transaction.docChanged) return typed === from ? typed : null;
    return typed === null && caretOnUnderline(transaction.startState)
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
  if (!parent.startsWith('ATXHeading')) return false;
  if (draw.touchesLines(node.from, node.to)) {
    draw.dim(node.from, node.to);
    return false;
  }
  const line = draw.doc.lineAt(node.from);
  if (
    node.from ===
    line.from + (line.text.length - line.text.trimStart().length)
  ) {
    let end = node.to;
    while (end < line.to && /[ \t]/.test(draw.doc.sliceString(end, end + 1)))
      end += 1;
    draw.hide(node.from, end);
  } else {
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
      if (!draw.touchesLines(fence.from, fence.from))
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
    if (!draw.touchesLines(node.from, node.to))
      draw.add(
        Decoration.replace({ widget: new RuleWidget() }).range(
          node.from,
          node.to,
        ),
      );
    return false;
  },
});
