import { syntaxTree } from '@codemirror/language';
import type { Text } from '@codemirror/state';
import { Decoration, WidgetType } from '@codemirror/view';
import type { SyntaxNode, SyntaxNodeRef } from '@lezer/common';
import { orderedMarkerLabel } from '@tidynotebook/markdown';
import { contentText } from '../heading-text.ts';
import {
  drawnAtEveryCaret,
  listMarkerOf,
  selectionShowsMarker,
  type ListMarker,
} from '../list-marker.ts';
import { revealCaret } from '../reveal.ts';
import type { NodeDrawers, PreviewCanvas } from './canvas.ts';
import { cellMark } from './cells.ts';
import { TaskCheckboxWidget } from './task-box.ts';

/** Replaces a bullet with one consistent mark at every depth. */
class BulletWidget extends WidgetType {
  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-np-bullet';
    span.textContent = '•';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  override eq(): boolean {
    return true;
  }
}

/**
 * Draws the label of an ordered item in place of its written number.
 *
 * The source keeps a numeric CommonMark marker at every depth, and a reader
 * numbers a list from its first item, so the written number of a later item
 * can say something that no reader shows. The label is what a reader shows:
 * the value of the item in the style of its depth. It stays readable to a
 * screen reader, because the number is part of what the list says.
 */
class OrderedMarkerWidget extends WidgetType {
  readonly label: string;

  constructor(label: string) {
    super();
    this.label = label;
  }

  override eq(other: OrderedMarkerWidget): boolean {
    return other.label === this.label;
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span');
    span.className = 'cm-np-list-number';
    span.textContent = this.label;
    return span;
  }
}

/**
 * Blank source lines separate loose Markdown items. Keep them editable
 * while the caret is there, also when a range grows from it, and use the
 * regular task gap in the preview.
 */
function compactTaskSeparator(
  draw: PreviewCanvas,
  item: SyntaxNode,
  lineNumber: number,
): void {
  let before = lineNumber - 1;
  while (before > 0 && /^[ \t]*$/.test(draw.doc.line(before).text)) before -= 1;
  if (before === 0 || before === lineNumber - 1) return;
  const firstBlank = draw.doc.line(before + 1).from;
  const lastBlank = draw.doc.line(lineNumber - 1).to;
  const caret = revealCaret(draw.selection);
  if (caret !== null && caret >= firstBlank && caret <= lastBlank) return;
  const previous = draw.doc.line(before);
  let previousItem: SyntaxNode | null = syntaxTree(draw.state).resolveInner(
    previous.from + previous.text.trimEnd().length,
    -1,
  );
  while (previousItem !== null && previousItem.name !== 'ListItem')
    previousItem = previousItem.parent;
  if (previousItem === null || !listMarkerOf(draw.state, previousItem)?.task)
    return;
  const list = item.parent;
  if (
    list !== null &&
    list.from <= previousItem.from &&
    previousItem.to <= list.to
  )
    draw.lineClass(firstBlank, lastBlank, 'cm-np-task-separator');
}

/**
 * Puts the marker of one list item beside its text instead of above it.
 *
 * The editor wraps every line, and a wrapped line starts again at the left
 * edge of the note. The second line of an item therefore stood under its
 * own box or bullet and read as a new item. The marker line becomes one row
 * of two boxes: the lead holds the indentation and the marker, and the body
 * holds the text. The body is a cell of its own, so every wrapped line
 * starts on the first letter of the item.
 *
 * Only the line that carries the marker is a row. A later line of the same
 * item already holds its own indentation in the source, and a table row
 * inside an item keeps the leading cell that `tableLeadMark` gives it.
 *
 * The indentation and the gap after the marker stay hidden while the marker
 * shows its source, so neither the marker nor the text moves.
 *
 * An item with no text has only the gap after its marker to make a body
 * from, because a mark may not be empty. Without a body the caret of the
 * item has no place but the lead, and the browser draws it on the edge of
 * the box.
 */
function hangingIndent(
  draw: PreviewCanvas,
  item: SyntaxNode,
  depth: number,
): void {
  const marker = listMarkerOf(draw.state, item);
  if (marker === null) return;
  const line = draw.doc.lineAt(marker.lineFrom);
  const content = marker.contentFrom;
  draw.lineClass(line.from, line.from, 'cm-np-list-line');
  if (marker.task !== null) compactTaskSeparator(draw, item, line.number);
  const useListIndent = /^[ \t]*$/.test(
    draw.doc.sliceString(line.from, marker.markFrom),
  );
  if (useListIndent) draw.hide(line.from, marker.markFrom);
  if (useListIndent && depth > 1)
    draw.add(
      Decoration.line({
        class: 'cm-np-list-nested',
        attributes: { style: `--cm-np-list-depth: ${String(depth - 1)}` },
      }).range(line.from),
    );
  if (marker.task !== null && !selectionShowsMarker(marker, draw.selection))
    draw.hide(marker.markTo, marker.task.from);
  draw.hide(marker.task?.to ?? marker.markTo, content);
  // Both cells are inclusive (`cellMark`): the drawn marker at the start
  // of the line stays in the lead, and a formula that opens the text or
  // the hidden marks of a bold word that ends it stay in the body.
  const bodyFrom =
    line.to > content ? content : (marker.task?.to ?? marker.markTo);
  if (bodyFrom > line.from)
    draw.addCell(cellMark(['cm-np-list-lead']).range(line.from, bodyFrom));
  if (line.to > bodyFrom)
    draw.addCell(cellMark(['cm-np-list-body']).range(bodyFrom, line.to));
}

/**
 * Whether the selection shows the source of the drawn marker of one item.
 *
 * `../list-marker.ts` states the marker, so the range that the preview draws
 * is the range where no caret rests.
 */
function drawnSource(draw: PreviewCanvas, item: SyntaxNode | null): boolean {
  const marker: ListMarker | null =
    item === null ? null : listMarkerOf(draw.state, item);
  return (
    marker !== null &&
    drawnAtEveryCaret(marker) &&
    selectionShowsMarker(marker, draw.selection)
  );
}

/**
 * The value a reader shows for one ordered item.
 *
 * CommonMark numbers a list from the number of its first item and counts
 * every later item from there, whatever number the later item carries.
 * The walk goes back to the nearest item it already knows, so a long list
 * costs one step for each item and a build that starts inside the list
 * still counts from its first item.
 */
function orderedValue(
  doc: Text,
  orderedValues: Map<number, number>,
  item: SyntaxNode,
): number {
  const unknown: SyntaxNode[] = [];
  let value: number | null = null;
  for (let at: SyntaxNode | null = item; at !== null; at = at.prevSibling) {
    if (at.name !== 'ListItem') continue;
    const known = orderedValues.get(at.from);
    if (known !== undefined) {
      value = known;
      break;
    }
    unknown.push(at);
  }
  for (const at of unknown.reverse()) {
    if (value === null) {
      const mark = at.getChild('ListMark');
      value =
        mark === null
          ? 1
          : Number.parseInt(doc.sliceString(mark.from, mark.to), 10);
    } else value += 1;
    orderedValues.set(at.from, value);
  }
  return value ?? 1;
}

function drawListMark(
  draw: PreviewCanvas,
  node: SyntaxNodeRef,
  valueOf: (item: SyntaxNode) => number,
): boolean {
  const text = draw.doc.sliceString(node.from, node.to);
  const item = node.node.parent;
  const marker = item === null ? null : listMarkerOf(draw.state, item);
  if (marker !== null && marker.task !== null) {
    const source = selectionShowsMarker(marker, draw.selection);
    if (source) draw.hang(node.from, marker.task.to, 'cm-np-task-source');
    draw.marker(node.from, node.to, source);
    return false;
  }
  if (/^\d+[.)]$/.test(text)) {
    // The item keeps the final label while its text is edited. The numeric
    // source returns only when the selection touches the marker itself,
    // so it stays directly editable without making the hierarchy change
    // during ordinary typing. The stack holds the list of this item, so the
    // ordered lists around it are one fewer than the stack counts.
    if (item === null) {
      draw.mark(node.from, node.to, 'cm-np-list-number');
      return false;
    }
    const label = orderedMarkerLabel(
      valueOf(item),
      draw.depthOf('OrderedList') - 1,
    );
    if (
      draw.holdsCaret(node.from, node.to) ||
      (marker !== null && selectionShowsMarker(marker, draw.selection))
    ) {
      draw.hang(node.from, node.to, 'cm-np-list-number', {
        'data-label': label,
      });
      return false;
    }
    draw.add(
      Decoration.replace({
        widget: new OrderedMarkerWidget(label),
      }).range(node.from, node.to),
    );
    return false;
  }
  // A bullet is drawn at every caret once a space follows it, and its
  // source comes back only while a range covers the marker. Until the space
  // arrives it is the `-` the person typed.
  if (marker === null || !drawnAtEveryCaret(marker)) return false;
  if (selectionShowsMarker(marker, draw.selection)) {
    draw.hang(node.from, node.to, 'cm-np-bullet');
    draw.dim(node.from, node.to);
    return false;
  }
  draw.add(
    Decoration.replace({ widget: new BulletWidget() }).range(
      node.from,
      node.to,
    ),
  );
  return false;
}

function drawTaskMarker(draw: PreviewCanvas, node: SyntaxNodeRef): boolean {
  const checked = /[xX]/.test(draw.doc.sliceString(node.from + 1, node.to - 1));
  // A task box is a control and not a marker: a person opens the line to
  // write the item and ticks the box in the same moment, so the box stays
  // a box under the caret. A range that covers it shows the source that a copy
  // takes.
  if (drawnSource(draw, node.node.parent?.parent ?? null)) {
    draw.dim(node.from, node.to);
    return false;
  }
  if (draw.selected.from <= node.from && draw.selected.to >= node.to)
    draw.add(
      // The mark holds the box only when it is inclusive (`cellMark`).
      Decoration.mark({
        class: 'cm-np-task-selected',
        inclusive: true,
      }).range(node.from, node.to),
    );
  const text = contentText(
    draw.state,
    node.to,
    node.node.parent?.to ?? node.to,
  );
  draw.add(
    Decoration.replace({
      widget: new TaskCheckboxWidget(
        checked,
        text || 'Checklist item',
        draw.state.readOnly,
      ),
    }).range(node.from, node.to),
  );
  return false;
}

export const listNodes = (draw: PreviewCanvas): NodeDrawers => {
  /** The values of the ordered items this build met, by item start. */
  const orderedValues = new Map<number, number>();
  const valueOf = (item: SyntaxNode): number =>
    orderedValue(draw.doc, orderedValues, item);
  return {
    ListItem: (node, parent) => {
      const ordered = parent === 'OrderedList';
      const depth = draw.depthOf('BulletList', 'OrderedList');
      draw.report({
        kind: 'list-item',
        depth,
        ordered,
        value: ordered ? valueOf(node.node) : null,
      });
      hangingIndent(draw, node.node, depth);
      return true;
    },
    ListMark: (node) => drawListMark(draw, node, valueOf),
    Task: (node) => {
      const marker = node.node.getChild('TaskMarker');
      const checked =
        marker !== null &&
        /[xX]/.test(draw.doc.sliceString(marker.from + 1, marker.to - 1));
      draw.report({ kind: 'task', checked });
      // The task node holds its text and continuation lines, but excludes
      // nested lists. Keep the completed style inside that range so an
      // unchecked child keeps its own text style.
      if (checked && marker !== null)
        draw.mark(marker.to, node.to, 'cm-np-task-done');
      return true;
    },
    TaskMarker: (node) => drawTaskMarker(draw, node),
  };
};
