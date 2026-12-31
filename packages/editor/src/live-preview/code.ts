import type { SyntaxNode } from '@lezer/common';
import { codeBlockDrawn } from '../code-block-shape.ts';
import type { DrawNode, NodeDrawers, PreviewCanvas } from './canvas.ts';

/**
 * Marks the lines of one code block, and names the first and the last.
 *
 * A code block is one card on the note, and CodeMirror gives each of its
 * lines an element of its own with nothing around them. The two edge
 * classes, `cm-np-code-block-open` and `cm-np-code-block-close` of the
 * theme, are how the first line can carry the top of that card and the last
 * line the bottom of it. The syntax tree states where the block starts and
 * ends, so no rule reads the text to find out.
 *
 * The fence lines stay on the screen, so editing and a copy read the source
 * as it is. A fence line, `cm-np-code-fence`, is smaller than the code. It is
 * also dim, `cm-np-code-fence-quiet`, except while the caret is on it. The
 * caret changes the colour alone, because a change of the size would move the
 * text below the block. While the selection starts or ends in the block,
 * every line takes `cm-np-code-block-active`, so the focus ring goes round
 * the whole card and never round one line. An indented block has no fence
 * to carry its copy action, so its first line keeps the room of the bar,
 * `cm-np-code-block-bar`. A fence that is still being typed is not a card
 * at all (`../code-block-shape.ts`).
 */
function codeBlockLines(draw: PreviewCanvas, code: SyntaxNode): void {
  if (!codeBlockDrawn(draw.doc, code, draw.selection)) return;
  draw.lineClass(code.from, code.to, 'cm-np-code-block-line');
  draw.lineClass(code.from, code.from, 'cm-np-code-block-open');
  // A block that ends on the first offset of a line ends on the line above
  // it, so the bottom of the card never lands on the empty line after the
  // block.
  const last =
    code.to > code.from && draw.doc.lineAt(code.to).from === code.to
      ? code.to - 1
      : code.to;
  draw.lineClass(last, last, 'cm-np-code-block-close');
  if (draw.showsSource(code.from, code.to))
    draw.lineClass(code.from, last, 'cm-np-code-block-active');
  if (code.name === 'CodeBlock') {
    draw.lineClass(code.from, code.from, 'cm-np-code-block-bar');
    return;
  }
  const marks = code.getChildren('CodeMark');
  const fences = new Set<number>();
  for (const fence of [marks[0], marks.length > 1 ? marks.at(-1) : undefined])
    if (fence !== undefined) fences.add(draw.doc.lineAt(fence.from).from);
  for (const start of fences) {
    draw.lineClass(start, start, 'cm-np-code-fence');
    if (!draw.showsSource(start, draw.doc.lineAt(start).to))
      draw.lineClass(start, start, 'cm-np-code-fence-quiet');
  }
}

export const codeNodes = (draw: PreviewCanvas): NodeDrawers => {
  const codeBlock: DrawNode = (node) => {
    const first =
      node.name === 'FencedCode' ? node.node.getChild('CodeInfo') : null;
    draw.report({
      kind: 'code-block',
      info:
        first === null ? '' : draw.doc.sliceString(first.from, first.to).trim(),
    });
    codeBlockLines(draw, node.node);
    return true;
  };
  return {
    FencedCode: codeBlock,
    CodeBlock: codeBlock,
    CodeInfo: (node) => {
      draw.mark(node.from, node.to, 'cm-np-code-info');
      return false;
    },
    InlineCode: (node) => {
      draw.mark(node.from, node.to, 'cm-np-code');
      return true;
    },
    CodeMark: (node, parent) => {
      const owner = node.node.parent;
      draw.marker(
        node.from,
        node.to,
        parent !== 'InlineCode' ||
          (owner !== null && draw.showsSource(owner.from, owner.to)),
      );
      return false;
    },
  };
};
