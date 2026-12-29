import type { Extension } from '@codemirror/state';
import { EditorView, keymap, type KeyBinding } from '@codemirror/view';

/** The way of one arrow key, as a browser scrolls a page. */
const lineStep = 40;
/** The part of the visible text that one page key moves. */
const pagePart = 0.875;

/** The box that scrolls the text: the editor itself, or a box around it. */
function scrollerOf(view: EditorView): HTMLElement {
  for (
    let box: HTMLElement | null = view.scrollDOM;
    box !== null;
    box = box.parentElement
  )
    if (
      box.scrollHeight > box.clientHeight &&
      /auto|scroll/.test(getComputedStyle(box).overflowY)
    )
      return box;
  return view.scrollDOM;
}

const scrollBy =
  (way: (box: HTMLElement) => number) =>
  (view: EditorView): boolean => {
    const box = scrollerOf(view);
    box.scrollTop += way(box);
    return true;
  };

const line = (sign: 1 | -1) => scrollBy(() => sign * lineStep);
const page = (sign: 1 | -1) =>
  scrollBy((box) => sign * box.clientHeight * pagePart);

const readerBindings: readonly KeyBinding[] = [
  { key: 'ArrowUp', run: line(-1) },
  { key: 'ArrowDown', run: line(1) },
  { key: 'PageUp', run: page(-1) },
  { key: 'PageDown', run: page(1) },
  { key: 'Space', run: page(1), shift: page(-1) },
  {
    key: 'Home',
    run: scrollBy((box) => -box.scrollTop),
  },
  {
    key: 'End',
    run: (view) => {
      // The text below the screen has no measured height yet, so the editor
      // finds the end. The margin shows the space under the last line too.
      const end = view.state.doc.length;
      const { paddingBottom } = getComputedStyle(view.contentDOM);
      const yMargin = Number.parseFloat(paddingBottom) || 0;
      view.dispatch({
        effects: EditorView.scrollIntoView(end, { y: 'end', yMargin }),
      });
      return true;
    },
  },
];

/**
 * A text that a person can only read takes the focus, so the keyboard reaches
 * it and "Select all" takes the whole note, also the part that is not drawn.
 * It shows no caret, so the keys scroll it as they scroll a page. The focus
 * ring stands on the edge of the visible text.
 */
export const readerKeys: Extension = [
  EditorView.contentAttributes.of({ tabindex: '0', 'aria-readonly': 'true' }),
  keymap.of(readerBindings),
  EditorView.theme({
    "[data-focus-ring='visible'] &.cm-focused": {
      outline: '1.5px solid var(--notes-focus)',
      outlineOffset: '-1.5px',
    },
  }),
];
