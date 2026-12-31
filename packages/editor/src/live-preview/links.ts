import { Decoration } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import { readWikiLink } from '@tidynotebook/markdown';
import { hidesItsMarkers } from '../heading-text.ts';
import { isLinkTarget, linkAround, namesTarget } from '../link-target.ts';
import { wikiLinkNode } from '../wiki-link-syntax.ts';
import type { DrawNode, NodeDrawers, PreviewCanvas } from './canvas.ts';

/**
 * Marks one link, and says whether a plain click on it opens it.
 *
 * A link the selection touches shows its source, so the person is editing
 * that link and a click there places the caret. The open class carries that
 * one fact to the theme, which turns the pointer back into a text cursor,
 * so the shape of the cursor and what the click does cannot disagree.
 */
function linkMark(draw: PreviewCanvas, from: number, to: number): void {
  draw.mark(
    from,
    to,
    draw.showsSource(from, to) ? 'cm-np-link cm-np-link-open' : 'cm-np-link',
  );
}

/** Marks a bare address. The link around a label already marks its address. */
function addressMark(draw: PreviewCanvas, node: SyntaxNodeRef): void {
  if (linkAround(node.node) === null) linkMark(draw, node.from, node.to);
}

function drawWikiLink(draw: PreviewCanvas, node: SyntaxNodeRef): boolean {
  if (draw.showsSource(node.from, node.to)) {
    linkMark(draw, node.from, node.to);
  } else {
    const link = readWikiLink(draw.doc.sliceString(node.from, node.to), 0);
    if (link) {
      const from = node.from + link.labelFrom;
      const to = node.from + link.labelTo;
      draw.hide(node.from, from);
      draw.add(
        Decoration.mark({
          class: 'cm-np-link',
          attributes: { role: 'link' },
        }).range(from, to),
      );
      draw.hide(to, node.to);
    }
  }
  return false;
}

/** The target, the title or the label of a link, or a bare address. */
function drawLinkTarget(draw: PreviewCanvas, node: SyntaxNodeRef): boolean {
  const owner = node.node.parent;
  // Inside an autolink the URL is the visible text, and the mark on the
  // autolink node already styles it.
  if (owner !== null && owner.name === 'Autolink') return false;
  if (node.name === 'URL' && !isLinkTarget(node.node)) {
    if (owner?.name !== 'LinkReference') addressMark(draw, node);
    return false;
  }
  // Inside a link or an image the target is chrome and hides.
  if (hidesItsMarkers(owner)) {
    // The space before a title goes with it. A replaced range cannot cross a
    // line break, so a title on its own line starts at itself.
    const before = node.node.prevSibling?.to ?? node.from;
    const joined =
      node.name === 'LinkTitle' && draw.doc.lineAt(before).to >= node.from;
    draw.marker(
      joined ? before : node.from,
      node.to,
      owner !== null && draw.showsSource(owner.from, owner.to),
    );
    return false;
  }
  if (owner !== null && (owner.name === 'Link' || owner.name === 'Image')) {
    draw.dim(node.from, node.to);
  }
  return false;
}

export const linkNodes = (draw: PreviewCanvas): NodeDrawers => {
  const target: DrawNode = (node) => drawLinkTarget(draw, node);
  return {
    Image: (node) => {
      draw.mark(node.from, node.to, 'cm-np-image');
      return true;
    },
    [wikiLinkNode]: (node) => drawWikiLink(draw, node),
    Link: (node) => {
      // A bare `[word]` with no definition is plain text, so its brackets
      // stay exactly as written.
      if (namesTarget(node.node)) linkMark(draw, node.from, node.to);
      return true;
    },
    LinkReference: (node) => {
      draw.lineClass(node.from, node.to, 'cm-np-link-definition');
      return true;
    },
    Autolink: (node) => {
      addressMark(draw, node);
      return true;
    },
    LinkMark: (node) => {
      const owner = node.node.parent;
      if (owner === null || owner.name === 'LinkReference') return false;
      if (owner.name === 'Link' && !namesTarget(owner)) return false;
      draw.marker(
        node.from,
        node.to,
        !hidesItsMarkers(owner) || draw.showsSource(owner.from, owner.to),
      );
      return false;
    },
    URL: target,
    LinkTitle: target,
    LinkLabel: target,
  };
};
