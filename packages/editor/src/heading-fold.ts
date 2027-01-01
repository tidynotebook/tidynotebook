/**
 * The sections of a note that a person folded: the heading stays and the text
 * below it is hidden, up to the next heading of the same level.
 *
 * A fold is a view on this device. It never changes the text, so a copy, a
 * print and a published page have all of it. A fold opens by itself when a
 * selection, a search result or a change of this person goes into it.
 */
import {
  ensureSyntaxTree,
  syntaxTree,
  syntaxTreeAvailable,
} from '@codemirror/language';
import {
  Annotation,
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
import type { SyntaxNode, Tree } from '@lezer/common';
import { focusOutline } from '@tidynotebook/ui';
import { isRemoteTransaction } from './document-binding.ts';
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
      const hasFocus = mark.ownerDocument.activeElement === mark;
      showHiddenText(view, view.posAtDOM(mark) + 1);
      if (hasFocus) view.focus();
    });
    return mark;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

/** The hidden text of a section, and the level of its heading. */
export type FoldedSection = PreviewRange & { readonly level: number };

/** One decoration for each level, so a fold knows the level of its heading. */
const folded = [1, 2, 3, 4, 5, 6].map(() =>
  Decoration.replace({ widget: new FoldMark() }),
);

const fold = StateEffect.define<readonly FoldedSection[]>();
export const unfold = StateEffect.define<(range: PreviewRange) => boolean>();

/** Whether a fold hides the place. The end of its heading is in view. */
const hides = ({ from, to }: PreviewRange, position: number): boolean =>
  position > from && position <= to;

function foldsIn(folds: DecorationSet): readonly FoldedSection[] {
  const found: FoldedSection[] = [];
  for (const cursor = folds.iter(); cursor.value !== null; cursor.next())
    found.push({
      from: cursor.from,
      to: cursor.to,
      level: folded.indexOf(cursor.value) + 1,
    });
  return found.sort((a, b) => a.from - b.from);
}

function foldSet(folds: readonly FoldedSection[]): DecorationSet {
  return Decoration.set(
    folds.flatMap(
      ({ from, to, level }) => folded[level - 1]?.range(from, to) ?? [],
    ),
    true,
  );
}

const headingLine = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|(?:=+|-+)[ \t]*$)/;

/**
 * One fold after a change, or nothing when the change opens it.
 *
 * A change of this person that touches the hidden text or its edges opens the
 * fold, except more words at the end of the heading. A change of another person
 * inside the hidden text keeps it closed, so a person can close a section while
 * somebody works in it. The fold then hides the new text of the section too.
 */
function foldAfter(
  section: FoldedSection,
  transaction: Transaction,
): readonly FoldedSection[] {
  const { changes, newDoc, state } = transaction;
  const isRemote = isRemoteTransaction(transaction);
  let opens = false;
  let isTouched = false;
  changes.iterChangedRanges((from, to, newFrom, newTo) => {
    if (to < section.from || from > section.to) return;
    if (to === section.from && newDoc.lineAt(newFrom).to >= newTo) return;
    isTouched = true;
    opens ||= !isRemote || from <= section.from || to > section.to;
  });
  if (opens) return [];
  const from = newDoc.lineAt(changes.mapPos(section.from, -1)).to;
  const to = changes.mapPos(section.to, isTouched ? 1 : -1);
  if (to <= from) return [];
  const next = { ...section, from, to };
  return isTouched ? withinSection(state, next) : [next];
}

/** Whether the tree of a state is complete up to a place. */
const isReadTo = (state: EditorState, position: number): boolean =>
  syntaxTreeAvailable(state, position) &&
  ensureSyntaxTree(state, position, 0) === syntaxTree(state);

/**
 * A fold up to the end of its section, or nothing when the section is gone.
 *
 * The parser stops early after a change when the note is long or the device is
 * slow. The fold then stays as it is until the parser comes to its end.
 */
function withinSection(
  state: EditorState,
  section: FoldedSection,
): readonly FoldedSection[] {
  const tree = ensureSyntaxTree(state, section.to, 0);
  if (tree === null) return [section];
  const below = sectionOnLine(state, section.from, tree);
  if (below === null) return [];
  return [below.to < section.to ? { ...section, to: below.to } : section];
}

/** Whether the line of a fold is a heading of the same level as before. */
function isHeadingStill(
  state: EditorState,
  { from, level }: FoldedSection,
): boolean {
  if (!syntaxTreeAvailable(state, from))
    return headingLine.test(state.doc.lineAt(from).text);
  const tree = ensureSyntaxTree(state, from, 0) ?? syntaxTree(state);
  const heading = headingOnLine(state, from, tree);
  return heading !== null && headingLevel(heading.name) === level;
}

const headingFolds = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, transaction) {
    const { docChanged, effects, selection, startState, state } = transaction;
    const isParsed =
      value.size > 0 && syntaxTree(state) !== syntaxTree(startState);
    if (
      !docChanged &&
      !isParsed &&
      selection === undefined &&
      !effects.some((effect) => effect.is(fold) || effect.is(unfold))
    )
      return value;
    const old = foldsIn(value);
    let folds = docChanged
      ? old.flatMap((section) => foldAfter(section, transaction))
      : old;
    for (const effect of effects)
      if (effect.is(unfold)) folds = folds.filter((at) => !effect.value(at));
      else if (effect.is(fold)) folds = [...folds, ...effect.value];
    if (isParsed && !old.every(({ to }) => isReadTo(startState, to)))
      folds = folds.flatMap((section) => withinSection(state, section));
    if (docChanged || isParsed)
      folds = folds.filter((section) => isHeadingStill(state, section));
    // A selection from before a fold to after it keeps the fold closed, and it
    // has all the hidden text.
    const ends = (selection?.ranges ?? []).flatMap((range) => [
      range.anchor,
      range.head,
    ]);
    folds = folds.filter(
      ({ from, to }) => !ends.some((end) => end > from && end < to),
    );
    return !docChanged &&
      folds.length === old.length &&
      folds.every((section, index) => section === old[index])
      ? value
      : foldSet(folds);
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The folds of a note, from its start to its end. */
export function foldsOf(state: EditorState): readonly FoldedSection[] {
  return foldsIn(state.field(headingFolds, false) ?? Decoration.none);
}

/**
 * The position that a person sees at a place of the pointer. The room after a
 * folded heading belongs to the last hidden line, and here it is the heading.
 */
export function shownPosition(state: EditorState, position: number): number {
  return (
    foldsOf(state).find((section) => hides(section, position))?.from ?? position
  );
}

/** Whether a fold hides a position. */
export function isHidden(state: EditorState, position: number): boolean {
  return shownPosition(state, position) !== position;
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

/** Marks a change that removes text which is safe in another note. */
export const textIsKept = Annotation.define<true>();

/**
 * A deletion or new words do not take a closed section that nobody sees, with a
 * selection or with a key such as "delete to the end of the line". The first try
 * only opens the sections, and the next one does the change. A selection of the
 * whole note is an exception, but not in a note that is one closed section:
 * there, a selection of the heading line is the same as one of the note.
 *
 * An input method is also an exception. A browser does not let a page cancel
 * its text, and a change that is refused in the middle of it can lose letters.
 */
const openBeforeDeletion = EditorState.transactionFilter.of((transaction) => {
  const { changes, docChanged, startState } = transaction;
  if (
    !docChanged ||
    transaction.annotation(textIsKept) === true ||
    transaction.isUserEvent('input.type.compose') ||
    !(transaction.isUserEvent('delete') || transaction.isUserEvent('input'))
  )
    return transaction;
  const { doc, selection } = startState;
  const { main } = selection;
  const isWhole = main.from === 0 && main.to === doc.length;
  const lost: number[] = [];
  const folds = foldsOf(startState);
  changes.iterChanges((start, end) => {
    for (const { from, to } of folds)
      if (
        start <= from &&
        end >= to &&
        !(isWhole && !(to === doc.length && doc.lineAt(from).from === 0))
      )
        lost.push(from);
  });
  return lost.length > 0
    ? { effects: unfold.of(({ from }) => lost.includes(from)) }
    : transaction;
});

/** The text that a heading hides when it is folded, or null when it has none. */
function sectionBelow(
  state: EditorState,
  heading: SyntaxNode,
): FoldedSection | null {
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
  return to > from ? { from, to, level } : null;
}

/** The sections of a note, each with its heading. */
export function sections(
  state: EditorState,
): readonly (FoldedSection & { readonly heading: number })[] {
  const tree =
    ensureSyntaxTree(state, state.doc.length, parseBudget) ?? syntaxTree(state);
  const found: (FoldedSection & { heading: number })[] = [];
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

function headingOnLine(
  state: EditorState,
  position: number,
  tree: Tree,
): SyntaxNode | null {
  const line = state.doc.lineAt(position);
  let node: SyntaxNode | null = tree.resolveInner(line.to, -1);
  while (node !== null && headingLevel(node.name) === 0) node = node.parent;
  return node?.parent?.name === 'Document' ? node : null;
}

/** The section whose heading is on the line of a position, or null. */
export function sectionOnLine(
  state: EditorState,
  position: number,
  tree: Tree = syntaxTree(state),
): FoldedSection | null {
  const heading = headingOnLine(state, position, tree);
  return heading === null ? null : sectionBelow(state, heading);
}

/** Folds sections, and moves a caret out of the text that they hide. */
export function foldSpec(
  state: EditorState,
  ranges: readonly FoldedSection[],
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

const foldActions = ['section', 'all', 'open'] as const;

/** What a person can do with the sections of a note. */
export type FoldAction = (typeof foldActions)[number];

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

/**
 * The actions that change something now. A long note that the parser did not
 * read to its end has all of them, because a wait would hold the palette.
 */
export const foldActionsOf = (state: EditorState): readonly FoldAction[] =>
  syntaxTreeAvailable(state, state.doc.length)
    ? foldActions.filter((action) => foldActionSpec(state, action) !== null)
    : foldActions;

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
  const covers = (range: PreviewRange): boolean => hides(range, position);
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
  let closed: { doc: Text; folds: readonly FoldedSection[] } | null = null;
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
