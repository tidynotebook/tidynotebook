/**
 * What asks for the preview of a link: a pointer that rests on it, a long
 * press of a finger, or Alt+Shift+Enter with the caret in it.
 *
 * The package knows no note, so it only says which link a person means. The
 * note screen shows the card, or nothing for a link that names no note.
 */
import {
  EditorView,
  keymap,
  ViewPlugin,
  type PluginValue,
} from '@codemirror/view';
import type { Extension } from '@codemirror/state';
import { linkSpanAt, type LinkTarget } from './commands.ts';

export type LinkPreviewRequest = {
  readonly target: LinkTarget;
  /** The drawn link, which the card stands beside. */
  readonly element: HTMLElement;
  readonly by: 'pointer' | 'touch' | 'key';
};

export type LinkPreviewOpener = (request: LinkPreviewRequest) => void;

/** How long a pointer rests on a link before its preview. */
const restMs = 500;

/** A long press, shorter than the one of the browser that selects a word. */
const pressMs = 420;

/** How far a finger can move in a press that is not a scroll. */
const pressSlop = 10;

function linkElementOf(target: EventTarget | null): HTMLElement | null {
  const link = target instanceof Element ? target.closest('.cm-np-link') : null;
  // A link that shows its source is the text that a person edits now.
  return link instanceof HTMLElement &&
    !link.classList.contains('cm-np-link-open')
    ? link
    : null;
}

function linkTargetOf(
  view: EditorView,
  element: HTMLElement,
): LinkTarget | null {
  if (!element.isConnected || !view.contentDOM.contains(element)) return null;
  return linkSpanAt(view.state, view.posAtDOM(element))?.target ?? null;
}

/** Waits for a rest or a press on one link, and swallows the end of a press. */
class LinkRest implements PluginValue {
  private timer: number | undefined;
  private element: HTMLElement | null = null;
  private start = { x: 0, y: 0 };
  private pressed = false;
  private readonly view: EditorView;
  private readonly open: LinkPreviewOpener;

  constructor(view: EditorView, open: LinkPreviewOpener) {
    this.view = view;
    this.open = open;
  }

  update(): void {}

  destroy(): void {
    this.cancel();
  }

  cancel(): void {
    window.clearTimeout(this.timer);
    this.element = null;
  }

  private wait(element: HTMLElement, by: 'pointer' | 'touch'): void {
    this.cancel();
    this.element = element;
    this.timer = window.setTimeout(
      () => {
        const target = linkTargetOf(this.view, element);
        if (target === null) return;
        this.pressed = by === 'touch';
        this.open({ target, element, by });
      },
      by === 'touch' ? pressMs : restMs,
    );
  }

  move(event: PointerEvent): void {
    if (event.pointerType === 'touch') {
      const { x, y } = this.start;
      if (Math.hypot(event.clientX - x, event.clientY - y) > pressSlop)
        this.cancel();
      return;
    }
    const element = event.buttons === 0 ? linkElementOf(event.target) : null;
    if (element === null) this.cancel();
    else if (element !== this.element) this.wait(element, 'pointer');
  }

  down(event: PointerEvent): void {
    this.cancel();
    this.pressed = false;
    this.start = { x: event.clientX, y: event.clientY };
    const element = linkElementOf(event.target);
    if (event.pointerType === 'touch' && event.isPrimary && element !== null)
      this.wait(element, 'touch');
  }

  /** Whether the event ends a press that opened a preview. */
  ends(event: Event): boolean {
    if (!this.pressed) return false;
    event.preventDefault();
    return true;
  }
}

/** The caret in a link previews it, and the card takes the focus. */
function previewAtCaret(view: EditorView, open: LinkPreviewOpener): boolean {
  const link = linkSpanAt(view.state, view.state.selection.main.head);
  if (link === null) return false;
  const element = Array.from(
    view.contentDOM.querySelectorAll<HTMLElement>('.cm-np-link'),
  ).find((drawn) => {
    const at = view.posAtDOM(drawn);
    return link.from <= at && at < link.to;
  });
  if (element === undefined) return false;
  open({ target: link.target, element, by: 'key' });
  return true;
}

export function linkPreview(open: LinkPreviewOpener): Extension {
  return [
    ViewPlugin.define((view) => new LinkRest(view, open), {
      eventHandlers: {
        pointermove(event) {
          this.move(event);
        },
        pointerdown(event) {
          this.down(event);
        },
        pointerup() {
          this.cancel();
        },
        pointercancel() {
          this.cancel();
        },
        pointerleave() {
          this.cancel();
        },
        keydown() {
          this.cancel();
        },
        // A press must not also select a word, open a menu or follow the link.
        contextmenu(event) {
          return this.ends(event);
        },
        mousedown(event) {
          return this.ends(event);
        },
      },
    }),
    keymap.of([
      { key: 'Alt-Shift-Enter', run: (view) => previewAtCaret(view, open) },
    ]),
  ];
}
