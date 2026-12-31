import type { DrawNode, NodeDrawers, PreviewCanvas } from './canvas.ts';

/** Bold, italic, struck and highlighted text, and a written line break. */
export const emphasisNodes = (draw: PreviewCanvas): NodeDrawers => {
  const look =
    (className: string): DrawNode =>
    (node) => {
      draw.mark(node.from, node.to, className);
      return true;
    };
  const marker: DrawNode = (node) => {
    const owner = node.node.parent;
    draw.marker(
      node.from,
      node.to,
      owner !== null && draw.showsSource(owner.from, owner.to),
    );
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
    HardBreak: (node) => {
      draw.mark(node.from, node.to, 'cm-np-hard-break');
      return false;
    },
  };
};
