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

/** Shows a preview, and answers `false` for a link that has none. */
export type LinkPreviewOpener = (request: LinkPreviewRequest) => boolean;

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

type PointerAt = Pick<
  PointerEvent,
  'pointerType' | 'isPrimary' | 'buttons' | 'clientX' | 'clientY'
>;

/** Waits for a rest or a press on one link, and swallows the end of a press. */
export class LinkRest<Link> {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private link: Link | null = null;
  private start = { x: 0, y: 0 };
  private pressed = false;
  private readonly open: (link: Link, by: 'pointer' | 'touch') => boolean;

  /** `open` answers whether the link has a preview. */
  constructor(open: (link: Link, by: 'pointer' | 'touch') => boolean) {
    this.open = open;
  }

  cancel(): void {
    clearTimeout(this.timer);
    this.link = null;
  }

  private wait(link: Link, by: 'pointer' | 'touch'): void {
    this.cancel();
    this.link = link;
    this.timer = setTimeout(
      () => {
        // A press on a link with no preview keeps what the browser does.
        this.pressed = this.open(link, by) && by === 'touch';
      },
      by === 'touch' ? pressMs : restMs,
    );
  }

  move(at: PointerAt, link: Link | null): void {
    if (at.pointerType === 'touch') {
      const { x, y } = this.start;
      if (Math.hypot(at.clientX - x, at.clientY - y) > pressSlop) this.cancel();
      return;
    }
    if (link === null || at.buttons !== 0) this.cancel();
    else if (link !== this.link) this.wait(link, 'pointer');
  }

  down(at: PointerAt, link: Link | null): void {
    this.cancel();
    this.pressed = false;
    this.start = { x: at.clientX, y: at.clientY };
    if (at.pointerType === 'touch' && at.isPrimary && link !== null)
      this.wait(link, 'touch');
  }

  /** Whether the event ends a press that opened a preview. */
  ends(event: Pick<Event, 'preventDefault'>): boolean {
    if (!this.pressed) return false;
    event.preventDefault();
    return true;
  }
}

class LinkRestPlugin implements PluginValue {
  readonly rest: LinkRest<HTMLElement>;

  constructor(view: EditorView, open: LinkPreviewOpener) {
    this.rest = new LinkRest((element, by) => {
      const target = linkTargetOf(view, element);
      return target !== null && open({ target, element, by });
    });
  }

  destroy(): void {
    this.rest.cancel();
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
    ViewPlugin.define((view) => new LinkRestPlugin(view, open), {
      eventHandlers: {
        pointermove(event) {
          this.rest.move(event, linkElementOf(event.target));
        },
        pointerdown(event) {
          this.rest.down(event, linkElementOf(event.target));
        },
        pointerup() {
          this.rest.cancel();
        },
        pointercancel() {
          this.rest.cancel();
        },
        pointerleave() {
          this.rest.cancel();
        },
        keydown() {
          this.rest.cancel();
        },
        // A press must not also select a word, open a menu or follow the link.
        contextmenu(event) {
          return this.rest.ends(event);
        },
        mousedown(event) {
          return this.rest.ends(event);
        },
      },
    }),
    keymap.of([
      { key: 'Alt-Shift-Enter', run: (view) => previewAtCaret(view, open) },
    ]),
  ];
}
