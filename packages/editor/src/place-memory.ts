/**
 * Where a person was in a note, from one opening to the next.
 *
 * A place is a line and the distance from its start. The memory knows the line
 * by its position and by two short hashes: of its text, and of the lines around
 * it. So it holds no words of the note, and the place stays right when another
 * device changed the note.
 */
import {
  EditorSelection,
  type EditorState,
  type Extension,
  type Line,
  type StateEffect,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { shortHash } from '@tidynotebook/markdown';
import type { NoteMemory } from './fold-memory.ts';
import { shownPosition } from './heading-fold.ts';

const isBlank = ({ text }: Line): boolean => text.trim() === '';

/** The next line with text in one direction, or null. */
function lineWithText(doc: Text, from: Line, step: 1 | -1): Line | null {
  for (let at = from.number + step; at > 0 && at <= doc.lines; at += step) {
    const line = doc.line(at);
    if (!isBlank(line)) return line;
  }
  return null;
}

const ownHash = ({ text }: Line): string => shortHash(text.trim());

const aroundHash = (doc: Text, line: Line): string =>
  shortHash(
    [
      lineWithText(doc, line, -1)?.text.trim(),
      lineWithText(doc, line, 1)?.text.trim(),
    ].join('\n'),
  );

/** The key of a place, or an empty key at the start of the note. */
export function placeKey(doc: Text, position: number): string {
  const at = doc.lineAt(position);
  const line = isBlank(at) ? lineWithText(doc, at, -1) : at;
  if (position === 0 || line === null) return '';
  return [
    line.from,
    position - line.from,
    ownHash(line),
    aroundHash(doc, line),
  ].join('.');
}

const keyShape = /^(\d+)\.(\d+)\.([\da-z]+)\.([\da-z]+)$/;

/**
 * The place of a key in the note as it is now.
 *
 * The line with the same text and the same lines around it comes first, then
 * the nearest line that has one of the two, then the same position.
 */
export function placeOfKey(doc: Text, key: string): number {
  const [, from, offset, own, around] = keyShape.exec(key) ?? [];
  if (from === undefined || offset === undefined) return 0;
  const start = Math.min(Number(from), doc.length);
  const matches = (line: Line): number =>
    (ownHash(line) === own ? 1 : 0) +
    (aroundHash(doc, line) === around ? 1 : 0);
  let found = doc.lineAt(start);
  let best = found.from === start && !isBlank(found) ? matches(found) : 0;
  if (best < 2)
    for (let number = 1; number <= doc.lines; number += 1) {
      const line = doc.line(number);
      if (isBlank(line)) continue;
      const count = matches(line);
      const isNearer =
        Math.abs(line.from - start) < Math.abs(found.from - start);
      if (count > best || (count > 0 && count === best && isNearer)) {
        found = line;
        best = count;
      }
    }
  if (best === 0) return Math.min(start + Number(offset), doc.length);
  const below = lineWithText(doc, found, 1);
  const end = below === null ? doc.length : below.from - 1;
  return Math.min(found.from + Number(offset), end);
}

/** The cursor and the scroll place of a note that opens again. */
export function openingPlace(
  state: EditorState,
  [top = '', cursor = '']: readonly string[],
): {
  readonly selection: TransactionSpec | null;
  readonly scrollTo?: StateEffect<unknown>;
} {
  const at = (key: string): number =>
    shownPosition(state, placeOfKey(state.doc, key));
  const start = at(top);
  const head = at(cursor);
  return {
    selection: head === 0 ? null : { selection: EditorSelection.cursor(head) },
    ...(start === 0
      ? {}
      : {
          scrollTo: EditorView.scrollIntoView(start, {
            y: 'start',
            yMargin: 0,
          }),
        }),
  };
}

/** The keys of the first line in view and of the cursor, or null. */
function placeNow(view: EditorView): readonly string[] | null {
  const frame = view.scrollDOM.getBoundingClientRect();
  if (frame.height === 0) return null;
  const { left } = view.contentDOM.getBoundingClientRect();
  const top =
    view.scrollDOM.scrollTop < 1
      ? 0
      : view.posAtCoords({ x: left, y: frame.top + 1 }, false);
  const { doc, selection } = view.state;
  const keys = [placeKey(doc, top), placeKey(doc, selection.main.head)];
  return keys.join('') === '' ? [] : keys;
}

const actions = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;

/**
 * Tells the application the place when the page hides and when the editor
 * closes. A view in which the person did nothing says nothing: a note that this
 * device has only in part does not lose its place.
 */
export function placeMemory(memory: NoteMemory): Extension {
  return ViewPlugin.define((view) => {
    const page = view.dom.ownerDocument;
    let isUsed = false;
    const use = (): void => {
      isUsed = true;
    };
    const keep = (): void => {
      const place = isUsed ? placeNow(view) : null;
      if (place !== null) memory.keep(place);
    };
    const onHide = (): void => {
      if (page.visibilityState === 'hidden') keep();
    };
    for (const action of actions)
      view.dom.addEventListener(action, use, { passive: true });
    page.addEventListener('visibilitychange', onHide);
    return {
      update({ selectionSet }): void {
        isUsed ||= selectionSet;
      },
      destroy(): void {
        for (const action of actions) view.dom.removeEventListener(action, use);
        page.removeEventListener('visibilitychange', onHide);
        keep();
      },
    };
  });
}
