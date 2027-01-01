/**
 * Which part of the selection shows the source of a drawn construct.
 *
 * A caret in a construct shows its source. What a range shows depends on the
 * construct:
 *
 * - The marker of a block hangs beside the text (`hanging-source-theme.ts`), so
 *   a range that starts or ends inside the block shows it. A range that covers
 *   the whole block keeps it drawn.
 * - The marks of an inline construct push the words after them, so a range
 *   opens no such construct. One that the caret opened before the range began
 *   stays open until the range is a caret again, so a person can select its
 *   marks. A range from a search or a command that ends inside the hidden marks
 *   opens them, because nobody could see it.
 *
 * A note shows no source until a person puts the caret in its text, moves the
 * caret or writes. A note that opens has a caret at its start or at its last
 * place, and the application can give it the focus, but the person only reads.
 * From then on a lost focus changes nothing, so no text moves and no sign
 * blinks when the person uses a menu or another window.
 *
 * A pointer changes nothing until it ends. A source that shows moves the text
 * under the pointer, so the next step of a drag, or the second press of a
 * double click, would land on another character.
 */
import {
  Prec,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Transaction,
} from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { isRemoteTransaction } from './document-binding.ts';
import { isWriting } from './focus-mode.ts';

/** Two offsets of the note. They are one place for a caret. */
type Span = { readonly from: number; readonly to: number };

/** The two ends of a selection. */
export type RevealRange = Span & {
  /** The last caret before a range, whose inline constructs stay open. */
  readonly caret?: number | null;
};

/** Whether `selection` shows the source of the block at `from` to `to`. */
export function showsSource(
  selection: RevealRange,
  from: number,
  to: number,
): boolean {
  if (selection.from === selection.to)
    return selection.from >= from && selection.from <= to;
  return (
    (selection.from > from && selection.from < to) ||
    (selection.to > from && selection.to < to)
  );
}

/** The caret that opens the inline constructs around it, or `null`. */
export const revealCaret = ({ from, to, caret }: RevealRange): number | null =>
  from === to ? from : (caret ?? null);

/** The part of the note in which `selection` can show a source. */
export function revealSpan(selection: RevealRange): Span {
  const { from, to } = selection;
  const caret = revealCaret(selection) ?? from;
  return { from: Math.min(from, caret), to: Math.max(to, caret) };
}

/** Whether two selections show the same sources. */
export const sameReveal = (a: RevealRange, b: RevealRange): boolean =>
  a.from === b.from && a.to === b.to && revealCaret(a) === revealCaret(b);

/** Whether a range ends in hidden text, or has only hidden text. */
const endsInHidden = (range: Span, { from, to }: Span): boolean =>
  range.from < range.to &&
  ((range.from > from && range.from < to) ||
    (range.to > from && range.to < to) ||
    (range.from >= from && range.to <= to));

/**
 * Whether `selection` shows the marks of the inline construct at `from` to
 * `to`, which hides its text in `hidden`.
 */
export function showsMarks(
  selection: RevealRange,
  { from, to }: Span,
  hidden: readonly Span[],
): boolean {
  const caret = revealCaret(selection);
  return (
    (caret !== null && caret >= from && caret <= to) ||
    hidden.some((span) => endsInHidden(selection, span))
  );
}

const releaseReveal = StateEffect.define<null>();

/** Shows the source at the caret, also in a note that a person only reads. */
export const showSourceAtCaret = releaseReveal.of(null);

/** Says whether a finger, and not a mouse or a key, made the last input. */
export const setTouchInput = StateEffect.define<boolean>();

const touchInput = StateField.define<boolean>({
  create: () => false,
  update: (touch, { effects }) =>
    effects.reduce(
      (last, effect) => (effect.is(setTouchInput) ? effect.value : last),
      touch,
    ),
});

/** The same places of the note after a change. */
function mapped(held: RevealRange, { changes }: Transaction): RevealRange {
  const { from, to, caret } = held;
  return {
    from: changes.mapPos(from),
    to: changes.mapPos(to),
    ...(caret == null ? {} : { caret: changes.mapPos(caret) }),
  };
}

/** The place of the last caret after a change, which a range keeps. */
function caretAfter(
  held: RevealRange,
  transaction: Transaction,
): number | null {
  const caret = held === reading ? null : revealCaret(held);
  if (caret === null || !transaction.docChanged) return caret;
  // A command that changes the text under a range, such as Bold, makes a new
  // construct. The caret from before it opened nothing there.
  return isRemoteTransaction(transaction)
    ? transaction.changes.mapPos(caret)
    : null;
}

/** The place of a note that a person only reads, which is in no construct. */
const reading: RevealRange = { from: -1, to: -1 };

const isReading = (state: EditorState): boolean =>
  revealSelection(state) === reading;

/** Whether a person, and not the application, moves the caret or writes. */
const worksInText = (transaction: Transaction): boolean =>
  (transaction.selection !== undefined && transaction.isUserEvent('select')) ||
  isWriting(transaction);

const heldSelection = StateField.define<RevealRange>({
  create: () => reading,
  update(held, transaction) {
    const { from, to, empty } = transaction.state.selection.main;
    const isReleased = transaction.effects.some((effect) =>
      effect.is(releaseReveal),
    );
    if (held === reading && !isReleased && !worksInText(transaction))
      return held;
    if (!transaction.docChanged && !isReleased) {
      if (transaction.selection === undefined) return held;
      // The handles of a selection on a touch screen move it with no pointer
      // event, so such a change looks the same as one from a key.
      const pointed = transaction.startState.field(touchInput, false)
        ? 'select'
        : 'select.pointer';
      if (transaction.isUserEvent(pointed)) return held;
    }
    // An edit of another person ends no drag.
    if (
      !isReleased &&
      waits(transaction.startState) &&
      isRemoteTransaction(transaction)
    )
      return mapped(held, transaction);
    return empty
      ? { from, to }
      : { from, to, caret: caretAfter(held, transaction) };
  },
});

/** The selection that the drawing of `state` follows. */
export function revealSelection(state: EditorState): RevealRange {
  return state.field(heldSelection, false) ?? state.selection.main;
}

/** Whether the drawing has to follow the selection after `transaction`. */
export function revealMoved({
  startState,
  state,
}: Pick<Transaction, 'startState' | 'state'>): boolean {
  return revealSelection(startState) !== revealSelection(state);
}

/** Whether the drawing still waits for the end of a pointer. */
function waits(state: EditorState): boolean {
  const { from, to } = revealSelection(state);
  const { main } = state.selection;
  return from !== main.from || to !== main.to;
}

/**
 * How long a selection rests before the drawing follows it. A second press in
 * this time selects a word, and it lands on the text that the first one met.
 * The handles of a selection on a touch screen send no event at their release.
 */
const restMs = 250;

/** The code of a key that goes to an input method. */
const composingKey = 229;

/** Whether a key moves the caret or writes, and is no command of the page. */
const worksAtCaret = ({ key, ctrlKey, metaKey }: KeyboardEvent): boolean =>
  key.length === 1
    ? !ctrlKey && !metaKey
    : /^(Arrow|Page|Home$|End$|Enter$|Backspace$|Delete$|Process$|Dead$|Unidentified$)/.test(
        key,
      );

const releaseAtEnd = ViewPlugin.fromClass(
  class {
    private readonly view: EditorView;
    private readonly page: Window;
    private pressed = false;
    /** Whether the person put the caret in the text. */
    private placed = false;
    /** The caret of the page before a touch, until the page tells of a move. */
    private touched: { readonly node: Node | null; offset: number } | null =
      null;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(view: EditorView) {
      this.view = view;
      this.page = view.dom.ownerDocument.defaultView ?? window;
      view.dom.addEventListener('mousedown', this.press, true);
      view.dom.addEventListener('pointerdown', this.point, true);
      view.dom.addEventListener('keydown', this.key, true);
      view.contentDOM.addEventListener('click', this.tap);
      view.contentDOM.addEventListener('focus', this.followPage);
      view.dom.ownerDocument.addEventListener('selectionchange', this.told);
      this.page.addEventListener('mouseup', this.release, true);
      this.page.addEventListener('dragend', this.release, true);
      this.page.addEventListener('blur', this.release);
    }

    update({ selectionSet, transactions }: ViewUpdate): void {
      this.placed ||= transactions.some(worksInText);
      this.followPage();
      if (!selectionSet) return;
      clearTimeout(this.timer);
      if (!this.pressed && this.mayFollow()) this.settle(restMs);
    }

    /** Hears a press that the editor takes as a place for the caret. */
    place(): void {
      this.placed = true;
    }

    private mayFollow(): boolean {
      const { state } = this.view;
      return waits(state) && (this.placed || !isReading(state));
    }

    destroy(): void {
      clearTimeout(this.timer);
      this.view.dom.removeEventListener('mousedown', this.press, true);
      this.view.dom.removeEventListener('pointerdown', this.point, true);
      this.view.dom.removeEventListener('keydown', this.key, true);
      this.view.contentDOM.removeEventListener('click', this.tap);
      this.view.contentDOM.removeEventListener('focus', this.followPage);
      this.view.dom.ownerDocument.removeEventListener(
        'selectionchange',
        this.told,
      );
      this.page.removeEventListener('mouseup', this.release, true);
      this.page.removeEventListener('dragend', this.release, true);
      this.page.removeEventListener('blur', this.release);
    }

    private setTouch(touch: boolean): void {
      if (this.view.state.field(touchInput) !== touch)
        this.view.dispatch({ effects: setTouchInput.of(touch) });
    }

    private readonly point = (event: PointerEvent): void => {
      const isTouch = event.pointerType === 'touch';
      this.setTouch(isTouch);
      this.touched = isTouch ? this.pageCaret() : null;
    };

    // The editor puts its own caret on the page at the end of an update and of
    // a focus, and that is no tap. A caret that stays there can be of a tap.
    private readonly followPage = (): void => {
      if (this.touched === null) return;
      const before = this.pageCaret();
      queueMicrotask(() => {
        const now = this.pageCaret();
        const moved = now.node !== before.node || now.offset !== before.offset;
        if (this.touched !== null && moved) this.touched = now;
      });
    };

    private pageCaret(): NonNullable<typeof this.touched> {
      const { focusNode = null, focusOffset = 0 } =
        this.page.getSelection() ?? {};
      return { node: focusNode, offset: focusOffset };
    }

    // Only a key with a modifier selects. The keys of a keyboard on the
    // screen have none, and the handles stay in use between them.
    private readonly key = (event: KeyboardEvent): void => {
      if (event.shiftKey || event.ctrlKey || event.metaKey)
        this.setTouch(false);
      // A key acts on what the person sees after the wait. Without this, a
      // delete key beside a formula takes the drawn formula as one character.
      if (isReading(this.view.state)) {
        // No text is composed yet, so a key of an input method opens it too.
        if (
          event.target !== this.view.contentDOM ||
          this.view.state.readOnly ||
          !worksAtCaret(event)
        )
          return;
        this.placed = true;
        this.readTap();
        this.settleNow();
        return;
      }
      const isModifier = /^(Shift|Control|Alt|Meta)$/.test(event.key);
      if (!isModifier && event.keyCode !== composingKey) this.settleNow();
    };

    /**
     * Takes the caret of a tap that the browser did not tell of yet. A key or
     * an update can come between the two and put the old caret back. Only a
     * caret that moved since the touch counts: one in hidden text stands at the
     * edge of that text on the page, which is another place of the note.
     */
    private readTap(): void {
      const { touched, view } = this;
      const now = this.page.getSelection();
      if (touched === null || now === null) return;
      const { anchorNode, anchorOffset, focusNode, focusOffset } = now;
      if (
        (focusNode === touched.node && focusOffset === touched.offset) ||
        !view.contentDOM.contains(anchorNode) ||
        !view.contentDOM.contains(focusNode) ||
        anchorNode === null ||
        focusNode === null
      )
        return;
      this.touched = null;
      const anchor = view.posAtDOM(anchorNode, anchorOffset);
      const head = view.posAtDOM(focusNode, focusOffset);
      const { main } = view.state.selection;
      if (anchor !== main.anchor || head !== main.head)
        view.dispatch({
          selection: { anchor, head },
          userEvent: 'select.pointer',
        });
    }

    private readonly told = (): void => {
      this.touched = null;
    };

    private readonly press = (): void => {
      this.pressed = true;
    };

    // A tap at the place of the caret moves no selection. The editor leaves a
    // touch to the browser, which gives the focus only to a tap on text.
    private readonly tap = (): void => {
      if (!this.view.hasFocus || !this.view.state.field(touchInput)) return;
      this.readTap();
      if (!isReading(this.view.state)) return;
      this.placed = true;
      this.settle(restMs);
    };

    private readonly release = (): void => {
      if (!this.pressed) return;
      this.pressed = false;
      this.settle(this.view.state.selection.main.empty ? restMs : 0);
    };

    private settle(delay: number): void {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.settleNow();
      }, delay);
    }

    private settleNow(): void {
      if (this.mayFollow())
        this.view.dispatch({ effects: releaseReveal.of(null) });
    }
  },
);

/** Holds the drawing still while a pointer selects. */
export const revealHold: Extension = [
  touchInput,
  heldSelection,
  releaseAtEnd,
  // The editor asks for a style only when a press is no click on a control.
  Prec.highest(
    EditorView.mouseSelectionStyle.of((view, { button }) => {
      if (button === 0) view.plugin(releaseAtEnd)?.place();
      return null;
    }),
  ),
];
