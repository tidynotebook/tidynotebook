import type { Text } from '@codemirror/state';
import { NodeProp, type SyntaxNode, type SyntaxNodeRef } from '@lezer/common';
import { previewHtmlTag } from '@tidynotebook/markdown';
import { showsMarks } from '../reveal.ts';
import type { DrawNode, NodeDrawers, PreviewCanvas } from './canvas.ts';

/**
 * The nodes of the HTML tree inside an HTML block that read as quiet marks.
 *
 * They are the names of the HTML grammar that `@codemirror/lang-markdown`
 * mounts on a block: a tag, a comment, a declaration and an instruction. The
 * text of an element is no mark, so it reads as the text of the note.
 */
const htmlBlockMarks: ReadonlySet<string> = new Set([
  'OpenTag',
  'CloseTag',
  'SelfClosingTag',
  'MismatchedCloseTag',
  'IncompleteCloseTag',
  'NoMatchCloseTag',
  'Comment',
  'Doctype',
  'ProcessingInst',
]);

/** The closing tag of a drawn inline element, or `null`. */
export function closingTag(doc: Text, open: SyntaxNode): SyntaxNode | null {
  const tag = previewHtmlTag(doc.sliceString(open.from, open.to));
  if (tag === null || tag.closing) return null;
  let depth = 0;
  for (let next = open.nextSibling; next !== null; next = next.nextSibling) {
    if (next.name !== 'HTMLTag') continue;
    const other = previewHtmlTag(doc.sliceString(next.from, next.to));
    if (other === null || other.name !== tag.name) continue;
    if (!other.closing) depth += 1;
    else if (depth > 0) depth -= 1;
    else return next;
  }
  return null;
}

/**
 * Draws one inline HTML element between its two tags.
 *
 * The Lezer tree gives each tag of a paragraph as one `HTMLTag` node, so an
 * opening tag of an element of `previewHtmlElements` finds its closing tag
 * among the nodes that follow it in the same parent. The text between them
 * takes the look of the element, and the two tags follow the reveal rule of
 * an inline construct: hidden, until the selection touches the element.
 *
 * Answers whether the tag was drawn. A tag with no partner, a tag with an
 * attribute and a tag of another element stay quiet source.
 */
function inlineHtml(
  draw: PreviewCanvas,
  open: SyntaxNode,
  drawnClosingTags: Set<number>,
): boolean {
  const tag = previewHtmlTag(draw.doc.sliceString(open.from, open.to));
  if (tag === null) return false;
  if (tag.closing) return drawnClosingTags.has(open.from);
  const close = closingTag(draw.doc, open);
  if (close === null) return false;
  drawnClosingTags.add(close.from);
  draw.mark(open.to, close.from, `cm-np-html-${tag.name}`);
  if (
    showsMarks(draw.selection, { from: open.from, to: close.to }, [open, close])
  ) {
    draw.mark(open.from, open.to, 'cm-np-html');
    draw.mark(close.from, close.to, 'cm-np-html');
  } else {
    draw.hideMark(open.from, open.to);
    draw.hideMark(close.from, close.to);
  }
  return true;
}

/**
 * An HTML block stays source, but its words are words of the note. The grammar
 * mounts an HTML tree on the block as an overlay, which a walk of the Markdown
 * tree does not enter, so the walk reads that tree here. Each tag reads as a
 * quiet mark and the text between the tags reads as the text of the note. A
 * block with no HTML tree stays one quiet mark.
 */
function drawHtmlBlock(draw: PreviewCanvas, node: SyntaxNodeRef): boolean {
  const mounted = node.node.tree?.prop(NodeProp.mounted);
  if (mounted === undefined) {
    draw.mark(node.from, node.to, 'cm-np-html');
    return false;
  }
  const offset = node.from;
  // Only the part of the block in the range of this walk, so a block of
  // deep HTML costs what the screen shows and never the whole block.
  mounted.tree.iterate({
    from: Math.max(0, draw.walked.from - offset),
    to: Math.max(0, draw.walked.to - offset),
    enter: (inner) => {
      draw.visited += 1;
      if (!htmlBlockMarks.has(inner.name)) return true;
      draw.mark(offset + inner.from, offset + inner.to, 'cm-np-html');
      return false;
    },
  });
  return false;
}

export const htmlNodes = (draw: PreviewCanvas): NodeDrawers => {
  /** The closing tags that an opening tag already drew, by offset. */
  const drawnClosingTags = new Set<number>();
  const source: DrawNode = (node) => {
    draw.mark(node.from, node.to, 'cm-np-html');
    return false;
  };
  return {
    HTMLTag: (node, parent) =>
      inlineHtml(draw, node.node, drawnClosingTags)
        ? false
        : source(node, parent),
    HTMLBlock: (node) => drawHtmlBlock(draw, node),
    Comment: source,
    CommentBlock: source,
    ProcessingInstruction: source,
    ProcessingInstructionBlock: source,
  };
};
