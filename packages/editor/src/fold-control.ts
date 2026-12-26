/**
 * The button that folds the section of the heading under the pointer.
 *
 * It stands in the room of the list grip, in one layer over the text as the
 * grip does (`list-controls.ts`), and shows only for a mouse or a pen. A key
 * and the palette fold a section on each device, and the mark after a folded
 * heading opens it.
 */
import type { Extension } from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { chevronDownParts, glyph } from '@tidynotebook/ui';
import { gripPointerQuery } from './editor-theme.ts';
import {
  foldsOf,
  sectionOnLine,
  shownPosition,
  toggleFoldOnLine,
} from './heading-fold.ts';
import { beforeStart, startEdge } from './text-direction.ts';

/** The names of the button. */
export const foldControlLabels = {
  fold: 'Fold this section',
  open: 'Open this section',
} as const;

type ButtonPlace = {
  readonly top: number;
  readonly left: number;
  readonly isClosed: boolean;
};

class FoldControl {
  private readonly layer: HTMLElement;
  private readonly button: HTMLButtonElement;
  private readonly media: MediaQueryList | null;
  /** The start of the line under the pointer, or null. */
  private hovered: number | null = null;
  private readonly view: EditorView;

  constructor(view: EditorView) {
    this.view = view;
    this.layer = document.createElement('div');
    this.layer.className = 'cm-np-fold-control';
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.tabIndex = -1;
    this.button.append(glyph('cm-np-fold-chevron', chevronDownParts));
    this.layer.append(this.button);
    view.scrollDOM.append(this.layer);
    this.media =
      view.dom.ownerDocument.defaultView?.matchMedia(gripPointerQuery) ?? null;
    // A press keeps the focus and the selection in the editor.
    this.button.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    this.button.addEventListener('click', () => {
      if (this.hovered !== null) toggleFoldOnLine(this.view, this.hovered);
    });
    view.dom.addEventListener('pointermove', this.follow);
    view.dom.addEventListener('pointerleave', this.leave);
  }

  update(update: ViewUpdate): void {
    if (update.docChanged && this.hovered !== null)
      this.hovered = update.changes.mapPos(this.hovered);
    if (this.hovered !== null) this.schedule();
  }

  destroy(): void {
    this.view.dom.removeEventListener('pointermove', this.follow);
    this.view.dom.removeEventListener('pointerleave', this.leave);
    this.layer.remove();
  }

  private readonly follow = (event: PointerEvent): void => {
    const { target } = event;
    if (target instanceof Node && this.layer.contains(target)) return;
    const position =
      event.pointerType === 'touch'
        ? null
        : this.view.posAtCoords({ x: event.clientX, y: event.clientY });
    const { state } = this.view;
    const line =
      position === null
        ? null
        : state.doc.lineAt(shownPosition(state, position)).from;
    if (line === this.hovered) return;
    this.hovered = line;
    this.schedule();
  };

  private readonly leave = (): void => {
    this.hovered = null;
    this.schedule();
  };

  private schedule(): void {
    this.view.requestMeasure({
      key: this,
      read: (view): ButtonPlace | null => {
        if (this.hovered === null || this.media?.matches !== true) return null;
        const section = sectionOnLine(view.state, this.hovered);
        const text = section && startEdge(view, this.hovered);
        if (section === null || text === null) return null;
        const scroller = view.scrollDOM.getBoundingClientRect();
        const middle = (text.top + text.bottom) / 2;
        return {
          top:
            middle -
            this.button.offsetHeight / 2 -
            scroller.top +
            view.scrollDOM.scrollTop,
          left:
            beforeStart(text, this.button.offsetWidth) -
            scroller.left +
            view.scrollDOM.scrollLeft,
          isClosed: foldsOf(view.state).some(
            ({ from }) => from === section.from,
          ),
        };
      },
      write: (place): void => {
        this.layer.classList.toggle('cm-np-fold-control-shown', place !== null);
        if (place === null) return;
        const label = foldControlLabels[place.isClosed ? 'open' : 'fold'];
        this.button.setAttribute('aria-label', label);
        this.button.setAttribute('aria-expanded', String(!place.isClosed));
        this.button.dataset['tooltip'] = label;
        this.button.style.top = `${String(place.top)}px`;
        this.button.style.left = `${String(place.left)}px`;
      },
    });
  }
}

const controlTheme = EditorView.baseTheme({
  '.cm-np-fold-control': {
    position: 'absolute',
    top: '0',
    left: '0',
    width: '0',
    height: '0',
    zIndex: '2',
  },
  '.cm-np-fold-control > button': {
    position: 'absolute',
    display: 'flex',
    visibility: 'hidden',
    margin: '0',
    border: '0',
    borderRadius: 'var(--radius-sm)',
    padding: 'calc(var(--spacing) * 0.5) 0',
    color: 'var(--notes-text-muted)',
    backgroundColor: 'transparent',
    cursor: 'pointer',
  },
  '.cm-np-fold-control-shown > button': { visibility: 'visible' },
  '.cm-np-fold-control > button:hover': {
    color: 'var(--notes-text-strong)',
    backgroundColor: 'var(--notes-surface-hover)',
  },
  '.cm-np-fold-control > button[aria-expanded="false"] > svg': {
    transform: 'rotate(-90deg)',
  },
  '.cm-np-fold-chevron': {
    width: 'calc(var(--spacing) * 4)',
    height: 'calc(var(--spacing) * 4)',
  },
});

export function foldControl(): Extension {
  return [ViewPlugin.fromClass(FoldControl), controlTheme];
}
