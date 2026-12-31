import type { Line, Text } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNodeRef } from '@lezer/common';
import {
  alertMarkerLength,
  alertTitle,
  alertToneOf,
  type AlertTone,
} from '@tidynotebook/markdown';
import type { NodeDrawers, PreviewCanvas } from './canvas.ts';

/**
 * Draws the title of an alert in place of its marker.
 *
 * The marker names the tone and is not content, so it leaves the screen the
 * way a heading marker does. The word it leaves behind is the word the
 * reference renderer writes, so both readers of a note name the alert the
 * same way.
 */
class AlertTitleWidget extends WidgetType {
  readonly tone: AlertTone;

  constructor(tone: AlertTone) {
    super();
    this.tone = tone;
  }

  override eq(other: AlertTitleWidget): boolean {
    return other.tone === this.tone;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-np-alert-title';
    span.textContent = alertTitle(this.tone);
    return span;
  }
}

/** The text of one line with its quote marks removed. */
const quotedText = (text: string): string =>
  text.replace(/^[ \t]*(?:>[ \t]?)+/, '');

/**
 * The alert marker of one block quote, or `null`.
 *
 * The rule is the rule of `@tidynotebook/markdown`: the first quoted line that
 * holds any text carries the marker alone. An empty quoted line above it is
 * skipped, because the reference renderer reads the first paragraph and an
 * empty line makes no paragraph.
 */
export function alertMarkerAt(
  doc: Text,
  from: number,
  to: number,
): {
  readonly from: number;
  readonly to: number;
  readonly tone: AlertTone;
} | null {
  for (let pos = from; pos <= to;) {
    const line = doc.lineAt(pos);
    const text = quotedText(line.text);
    if (text.trim() !== '') {
      const tone = alertToneOf(text);
      if (tone === null) return null;
      const start = line.from + (line.text.length - text.length);
      return { from: start, to: start + alertMarkerLength(text), tone };
    }
    if (line.to >= to || line.number >= doc.lines) return null;
    pos = line.to + 1;
  }
  return null;
}

/**
 * Where the source of one quote mark stands: how many marks follow it before
 * the text, and how many list markers stand before it on its line.
 */
function markPlace(line: Line, from: number, to: number): string {
  const after = /^(?:[ \t]*(?:>|(?:[-*+]|\d+[.)])(?=[ \t])))*/.exec(
    line.text.slice(to - line.from),
  )?.[0];
  const before = line.text.slice(0, from - line.from);
  const items = before.match(/(?:[-*+]|\d+[.)])[ \t]/g)?.length ?? 0;
  return [
    `--cm-np-quote-after: ${String(after?.match(/>/g)?.length ?? 0)}`,
    `--cm-np-quote-items: ${String(items)}`,
  ].join('; ');
}

function drawQuote(draw: PreviewCanvas, node: SyntaxNodeRef): boolean {
  // The node is pushed on the stack only after this returns, so the
  // depth of the node itself is one more than the stack reports.
  const depth = draw.depthOf('Blockquote') + 1;
  const marker = alertMarkerAt(draw.doc, node.from, node.to);
  const tone = marker === null ? null : marker.tone;
  draw.report({ kind: 'quote', depth, tone });
  draw.lineClass(
    node.from,
    node.to,
    `cm-np-quote cm-np-quote-${String(Math.min(depth, 4))}`,
  );
  if (marker !== null) {
    draw.lineClass(
      node.from,
      node.to,
      `cm-np-alert cm-np-alert-${marker.tone}`,
    );
    // The marker follows the reveal rule of every other block marker: it
    // is the title of the alert until the selection reaches its line.
    if (draw.showsLines(marker.from, marker.to))
      draw.dim(marker.from, marker.to);
    else
      draw.add(
        Decoration.replace({
          widget: new AlertTitleWidget(marker.tone),
        }).range(marker.from, marker.to),
      );
  }
  return true;
}

export const quoteNodes = (draw: PreviewCanvas): NodeDrawers => ({
  Blockquote: (node) => drawQuote(draw, node),
  QuoteMark: (node) => {
    const line = draw.doc.lineAt(node.from);
    let end = node.to;
    if (end < line.to && draw.doc.sliceString(end, end + 1) === ' ') end += 1;
    if (draw.showsLines(node.from, node.to)) {
      draw.hang(node.from, end, 'cm-np-quote-mark', {
        style: markPlace(line, node.from, end),
      });
      draw.dim(node.from, node.to);
    } else draw.hide(node.from, end);
    return false;
  },
});
