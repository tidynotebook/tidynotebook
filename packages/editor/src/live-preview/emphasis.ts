import { mathMarkNode } from '../math-syntax.ts';
import type { DrawNode, NodeDrawers, PreviewCanvas } from './canvas.ts';

/** Bold, italic, struck and highlighted text, a formula, and a line break. */
export const emphasisNodes = (draw: PreviewCanvas): NodeDrawers => {
  const look =
    (className: string): DrawNode =>
    (node) => {
      draw.mark(node.from, node.to, className);
      return true;
    };
  const marker: DrawNode = (node) => {
    const owner = node.node.parent;
    draw.marker(node.from, node.to, owner !== null && draw.showsMarks(owner));
    return false;
  };
  return {
    Emphasis: look('cm-np-italic'),
    StrongEmphasis: look('cm-np-bold'),
    Strikethrough: look('cm-np-strike'),
    Highlight: look('cm-np-html-mark'),
    EmphasisMark: marker,
    StrikethroughMark: marker,
    HighlightMark: marker,
    // The drawn formula covers its marks until the caret opens it.
    [mathMarkNode]: (node) => {
      draw.dim(node.from, node.to);
      return false;
    },
    HardBreak: (node) => {
      draw.mark(node.from, node.to, 'cm-np-hard-break');
      draw.dim(node.from, draw.doc.lineAt(node.from).to);
      return false;
    },
  };
};
