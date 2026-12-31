/**
 * Which part of the selection shows the source of a drawn construct.
 *
 * A caret in a construct shows its source, and so does a range that starts or
 * ends inside it, because the person then works on a part of that source. A
 * range that covers the whole construct keeps it drawn: a person who selects
 * all of a note, or drags over some lines, still reads the same note.
 *
 * A pointer drag changes nothing until it ends. A source that shows moves the
 * text under the pointer, so the next step of the drag could land outside the
 * construct, hide the source, and land inside it again.
 */
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Transaction,
} from '@codemirror/state';
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view';

/** The two ends of a selection. They are one place for a caret. */
export type RevealRange = { readonly from: number; readonly to: number };

/** Whether `selection` shows the source of the construct at `from` to `to`. */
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

const releaseReveal = StateEffect.define<null>();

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

const heldSelection = StateField.define<RevealRange>({
  create: ({ selection }) => selection.main,
  update(held, transaction) {
    const { main } = transaction.state.selection;
    // The handles of a selection on a touch screen move it with no pointer
    // event, so such a change looks the same as one from a key.
    const dragged = transaction.startState.field(touchInput, false)
      ? 'select'
      : 'select.pointer';
    if (
      transaction.docChanged ||
      transaction.effects.some((effect) => effect.is(releaseReveal))
    )
      return main;
    if (transaction.selection === undefined) return held;
    return transaction.isUserEvent(dragged) && !main.empty ? held : main;
  },
});

/** The selection that the drawing of `state` follows. */
export function revealSelection(state: EditorState): RevealRange {
  return state.field(heldSelection, false) ?? state.selection.main;
}

/** Whether the drawing has to follow the selection after `transaction`. */
export function revealMoved({ startState, state }: Transaction): boolean {
  return revealSelection(startState) !== revealSelection(state);
}

/**
 * How long a range rests before the drawing follows it when no button is down.
 * The handles of a selection on a touch screen send no event at their release.
 */
const restMs = 250;

const releaseAtEnd = ViewPlugin.fromClass(
  class {
    private readonly view: EditorView;
    private readonly page: Window;
    private pressed = false;
    private timer: ReturnType<typeof setTimeout> | undefined;

    constructor(view: EditorView) {
      this.view = view;
      this.page = view.dom.ownerDocument.defaultView ?? window;
      view.dom.addEventListener('mousedown', this.press, true);
      view.dom.addEventListener('pointerdown', this.point, true);
      view.dom.addEventListener('keydown', this.key, true);
      this.page.addEventListener('mouseup', this.release, true);
      this.page.addEventListener('dragend', this.release, true);
      this.page.addEventListener('blur', this.release);
    }

    update({ state, selectionSet }: ViewUpdate): void {
      if (!selectionSet) return;
      clearTimeout(this.timer);
      if (!this.pressed && revealSelection(state) !== state.selection.main)
        this.settle(restMs);
    }

    destroy(): void {
      clearTimeout(this.timer);
      this.view.dom.removeEventListener('mousedown', this.press, true);
      this.view.dom.removeEventListener('pointerdown', this.point, true);
      this.view.dom.removeEventListener('keydown', this.key, true);
      this.page.removeEventListener('mouseup', this.release, true);
      this.page.removeEventListener('dragend', this.release, true);
      this.page.removeEventListener('blur', this.release);
    }

    private setTouch(touch: boolean): void {
      if (this.view.state.field(touchInput) !== touch)
        this.view.dispatch({ effects: setTouchInput.of(touch) });
    }

    private readonly point = (event: PointerEvent): void => {
      this.setTouch(event.pointerType === 'touch');
    };

    // Only a key with a modifier selects. The keys of a keyboard on the
    // screen have none, and the handles stay in use between them.
    private readonly key = (event: KeyboardEvent): void => {
      if (event.shiftKey || event.ctrlKey || event.metaKey)
        this.setTouch(false);
    };

    private readonly press = (): void => {
      this.pressed = true;
    };

    private readonly release = (): void => {
      if (!this.pressed) return;
      this.pressed = false;
      this.settle(0);
    };

    private settle(delay: number): void {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        const { state } = this.view;
        if (revealSelection(state) !== state.selection.main)
          this.view.dispatch({ effects: releaseReveal.of(null) });
      }, delay);
    }
  },
);

/** Holds the drawing still while a pointer selects. */
export const revealHold: Extension = [touchInput, heldSelection, releaseAtEnd];
