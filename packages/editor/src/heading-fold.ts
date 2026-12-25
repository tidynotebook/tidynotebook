/**
 * The sections of a note that a person folded: the heading stays and the text
 * below it is hidden, up to the next heading of the same level.
 *
 * A fold is a view on this device. It never changes the text, so a copy, a
 * print and a published page have all of it. A fold opens by itself when a
 * selection, a search result or a change of any person goes into it.
 */
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  StateEffect,
  StateField,
  type Extension,
  type Text,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  keymap,
  type Command,
  type DecorationSet,
  type KeyBinding,
} from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { focusOutline } from '@tidynotebook/ui';
import { headingLevel } from './heading-text.ts';
import type { PreviewRange } from './live-preview/canvas.ts';

/** The time in milliseconds to read the rest of a long note for its sections. */
const parseBudget = 200;

/** The name of the mark after a folded heading. */
export const foldedLabel = 'Show the hidden text of this section';

class FoldMark extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(view: EditorView): HTMLElement {
    const mark = document.createElement('button');
    mark.type = 'button';
    mark.className = `cm-np-fold-mark ${focusOutline}`;
    mark.textContent = '…';
    mark.setAttribute('aria-label', foldedLabel);
    mark.dataset['tooltip'] = foldedLabel;
    mark.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    mark.addEventListener('click', () => {
      showHiddenText(view, view.posAtDOM(mark) + 1);
    });
    return mark;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const folded = Decoration.replace({ widget: new FoldMark() });

const fold = StateEffect.define<readonly PreviewRange[]>();
const unfold = StateEffect.define<(range: PreviewRange) => boolean>();

/** The folds that `keep` accepts. */
function withFolds(
  folds: DecorationSet,
  keep: (range: PreviewRange) => boolean,
): DecorationSet {
  return folds.update({ filter: (from, to) => keep({ from, to }) });
}

const headingLine = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:=+|-+)[ \t]*$)/;

/**
 * The folds after a change. Each change that touches the hidden text or its
 * edges opens the fold, except more words at the end of the heading.
 */
function afterChange(
  folds: DecorationSet,
  { changes, newDoc }: Transaction,
): DecorationSet {
  let open = folds;
  changes.iterChangedRanges((from, to, newFrom, newTo) => {
    open = withFolds(open, (range) => {
      if (to < range.from || from > range.to) return true;
      return to === range.from && newDoc.lineAt(newFrom).to >= newTo;
    });
  });
  return withFolds(open.map(changes), ({ from }) =>
    headingLine.test(newDoc.lineAt(from).text),
  );
}

const headingFolds = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(folds, transaction) {
    let next = folds;
    if (transaction.docChanged) next = afterChange(next, transaction);
    for (const effect of transaction.effects)
      if (effect.is(unfold)) next = withFolds(next, (at) => !effect.value(at));
      else if (effect.is(fold))
        next = next.update({
          add: effect.value.map(({ from, to }) => folded.range(from, to)),
          sort: true,
        });
    if (transaction.selection === undefined || next.size === 0) return next;
    // A selection from before a fold to after it keeps the fold closed, and it
    // has all the hidden text.
    const ends = transaction.selection.ranges.flatMap((range) => [
      range.anchor,
      range.head,
    ]);
    return withFolds(
      next,
      ({ from, to }) => !ends.some((end) => end > from && end < to),
    );
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The folds of a note, from its start to its end. */
export function foldsOf(state: EditorState): readonly PreviewRange[] {
  const found: PreviewRange[] = [];
  state
    .field(headingFolds, false)
    ?.between(0, state.doc.length, (from, to) => void found.push({ from, to }));
  return found.sort((a, b) => a.from - b.from);
}

/**
 * The end of a folded heading line is one place for a person, and it has two
 * positions: before and after the hidden text. The caret takes the first one, so
 * new words go to the heading. A selection that starts in the heading ends there
 * too, so a deletion of the heading does not take text that nobody sees.
 */
const endOfFoldedHeading = EditorState.transactionFilter.of((transaction) => {
  const { selection } = transaction;
  if (selection === undefined || transaction.docChanged) return transaction;
  const folds = foldsOf(transaction.startState);
  if (folds.length === 0) return transaction;
  const { doc } = transaction.startState;
  // A press three times takes the line break after the hidden text too.
  const past = transaction.isUserEvent('select.pointer') ? 1 : 0;
  let moved = false;
  const ranges = selection.ranges.map((range) => {
    if (
      !range.empty &&
      range.from === 0 &&
      range.to === doc.length &&
      past === 0
    )
      return range;
    const at = folds.find(
      ({ from, to }) =>
        range.to >= to &&
        range.to <= to + (range.empty ? 0 : past) &&
        (range.empty ||
          (range.from <= from && range.from >= doc.lineAt(from).from)),
    );
    if (at === undefined) return range;
    moved = true;
    if (range.empty) return EditorSelection.cursor(at.from);
    return range.head === range.to
      ? EditorSelection.range(range.anchor, at.from)
      : EditorSelection.range(at.from, range.head);
  });
  return moved
    ? [
        transaction,
        {
          selection: EditorSelection.create(ranges, selection.mainIndex),
          sequential: true,
        },
      ]
    : transaction;
});

/**
 * A deletion or new words in place of a selection do not take a section that
 * nobody sees. The first try only opens the sections in the selection, and the
 * next one does the change. The whole note is an exception, but a note that is
 * one closed section is not: there, a selection of the heading line is the same
 * as a selection of the note.
 *
 * An input method is also an exception. A browser does not let a page cancel
 * its text, and a change that is refused in the middle of it can lose letters.
 */
const openBeforeDeletion = EditorState.transactionFilter.of((transaction) => {
  const { changes, docChanged, startState } = transaction;
  if (
    !docChanged ||
    transaction.isUserEvent('input.type.compose') ||
    !(transaction.isUserEvent('delete') || transaction.isUserEvent('input'))
  )
    return transaction;
  const { doc, selection } = startState;
  const selected = foldsOf(startState).filter(({ from, to }) =>
    selection.ranges.some(
      (range) =>
        range.from <= from &&
        range.to >= to &&
        !(
          range.from === 0 &&
          range.to === doc.length &&
          !(to === doc.length && doc.lineAt(from).from === 0)
        ),
    ),
  );
  let lost = false;
  changes.iterChanges((start, end) => {
    lost ||= selected.some(({ from, to }) => start <= from && end >= to);
  });
  return lost
    ? {
        effects: unfold.of((range) =>
          selected.some(({ from }) => from === range.from),
        ),
      }
    : transaction;
});

/** The text that a heading hides when it is folded, or null when it has none. */
function sectionBelow(
  state: EditorState,
  heading: SyntaxNode,
): PreviewRange | null {
  const level = headingLevel(heading.name);
  let last = heading;
  for (
    let next = heading.nextSibling;
    next !== null && (headingLevel(next.name) || 7) > level;
    next = next.nextSibling
  )
    last = next;
  if (last === heading) return null;
  const from = state.doc.lineAt(heading.to).to;
  const end = state.doc.lineAt(last.to);
  const to = end.from === last.to ? last.to - 1 : end.to;
  return to > from ? { from, to } : null;
}

/** The sections of a note, each with its heading. */
function sections(
  state: EditorState,
): readonly (PreviewRange & { readonly heading: number })[] {
  const tree =
    ensureSyntaxTree(state, state.doc.length, parseBudget) ?? syntaxTree(state);
  const found: (PreviewRange & { heading: number })[] = [];
  tree.iterate({
    enter: ({ name, node }) => {
      if (name === 'Document') return true;
      if (headingLevel(name) === 0) return false;
      const below = sectionBelow(state, node);
      if (below !== null) found.push({ ...below, heading: node.from });
      return false;
    },
  });
  return found;
}

/** The section whose heading is on the line of a position, or null. */
export function sectionOnLine(
  state: EditorState,
  position: number,
): PreviewRange | null {
  const line = state.doc.lineAt(position);
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.to, -1);
  while (node !== null && headingLevel(node.name) === 0) node = node.parent;
  return node?.parent?.name === 'Document' ? sectionBelow(state, node) : null;
}

/** Folds sections, and moves a caret out of the text that they hide. */
function foldSpec(
  state: EditorState,
  ranges: readonly PreviewRange[],
): TransactionSpec | null {
  const old = foldsOf(state);
  const added = ranges.filter(
    ({ from }) => !old.some((range) => range.from === from),
  );
  if (added.length === 0) return null;
  const { main } = state.selection;
  const around = added.find(
    ({ from, to }) =>
      (main.head > from && main.head <= to) ||
      (main.anchor > from && main.anchor <= to),
  );
  return {
    effects: fold.of(added),
    ...(around === undefined ? {} : { selection: { anchor: around.from } }),
  };
}

/** What a person can do with the sections of a note. */
export type FoldAction = 'section' | 'all' | 'open';

export function foldActionSpec(
  state: EditorState,
  action: FoldAction,
): TransactionSpec | null {
  if (action === 'open')
    return foldsOf(state).length === 0
      ? null
      : { effects: unfold.of(() => true) };
  if (action === 'all') return foldSpec(state, sections(state));
  const { head } = state.selection.main;
  const closed = foldsOf(state).map(({ from }) => from);
  const around = sections(state).findLast(
    ({ heading, from, to }) =>
      heading <= head && head <= to && !closed.includes(from),
  );
  return around === undefined ? null : foldSpec(state, [around]);
}

/** Folds or opens sections. Says no when there is nothing to do. */
export function runFoldAction(view: EditorView, action: FoldAction): boolean {
  const spec = foldActionSpec(view.state, action);
  if (spec === null) return false;
  view.dispatch(spec);
  return true;
}

/** The change that opens each fold over a position, or null. */
export function openFoldSpec(
  state: EditorState,
  position: number,
): TransactionSpec | null {
  const covers = ({ from, to }: PreviewRange): boolean =>
    position > from && position <= to;
  return foldsOf(state).some(covers) ? { effects: unfold.of(covers) } : null;
}

/** Shows a place of the note when a fold hides it. */
export function showHiddenText(view: EditorView, position: number): void {
  const spec = openFoldSpec(view.state, position);
  if (spec !== null) view.dispatch(spec);
}

/** Folds the section of a heading line, or opens it. */
export function toggleFoldOnLine(view: EditorView, position: number): void {
  const section = sectionOnLine(view.state, position);
  if (section === null) return;
  const isClosed = foldsOf(view.state).some(
    ({ from }) => from === section.from,
  );
  if (isClosed) showHiddenText(view, section.from + 1);
  else {
    const spec = foldSpec(view.state, [section]);
    if (spec !== null) view.dispatch(spec);
  }
}

const openOnLine: Command = (view) => {
  const { to } = view.state.doc.lineAt(view.state.selection.main.head);
  const spec = openFoldSpec(view.state, to + 1);
  if (spec === null) return false;
  view.dispatch(spec);
  return true;
};

const foldKeymap: readonly KeyBinding[] = [
  {
    key: 'Ctrl-Shift-[',
    mac: 'Cmd-Alt-[',
    run: (view) => runFoldAction(view, 'section'),
    preventDefault: true,
  },
  {
    key: 'Ctrl-Shift-]',
    mac: 'Cmd-Alt-]',
    run: openOnLine,
    preventDefault: true,
  },
];

const foldTheme = EditorView.baseTheme({
  '.cm-np-fold-mark': {
    position: 'relative',
    marginInlineStart: 'calc(var(--spacing) * 2)',
    border: '0',
    borderRadius: 'var(--radius-sm)',
    paddingInline: 'calc(var(--spacing) * 1)',
    font: 'inherit',
    fontSize: 'var(--text-secondary)',
    lineHeight: 'var(--text-secondary--line-height)',
    verticalAlign: 'middle',
    color: 'var(--notes-text-muted)',
    backgroundColor: 'var(--notes-surface-hover)',
    cursor: 'pointer',
  },
  '.cm-np-fold-mark:hover': { color: 'var(--notes-text-strong)' },
  '@media (pointer: coarse)': {
    '.cm-np-fold-mark::before': {
      content: '""',
      position: 'absolute',
      insetBlock: 'calc((100% - var(--spacing-touch-target)) / 2)',
      insetInline: 'calc((100% - var(--spacing-touch-target)) / 2)',
    },
  },
});

/** A print from the menu of the browser has the whole note. */
const openForPrint = ViewPlugin.define((view) => {
  const window = view.dom.ownerDocument.defaultView;
  let closed: { doc: Text; folds: readonly PreviewRange[] } | null = null;
  const open = (): void => {
    const folds = foldsOf(view.state);
    if (folds.length === 0) return;
    closed = { doc: view.state.doc, folds };
    view.dispatch({ effects: unfold.of(() => true) });
  };
  const close = (): void => {
    if (closed?.doc === view.state.doc)
      view.dispatch({ effects: fold.of(closed.folds) });
    closed = null;
  };
  window?.addEventListener('beforeprint', open);
  window?.addEventListener('afterprint', close);
  return {
    destroy: () => {
      window?.removeEventListener('beforeprint', open);
      window?.removeEventListener('afterprint', close);
    },
  };
});

export function foldedSections(): Extension {
  return [
    headingFolds,
    endOfFoldedHeading,
    openBeforeDeletion,
    openForPrint,
    keymap.of([...foldKeymap]),
    foldTheme,
  ];
}
