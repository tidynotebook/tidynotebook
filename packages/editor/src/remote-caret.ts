import { EditorView, ViewPlugin } from '@codemirror/view';
import type { EditorBinding } from '@tidynotebook/note-document/editor-bridge';
import type { EditorState, Extension } from '@codemirror/state';
import { ySyncFacet } from 'y-codemirror.next';
import { showHiddenText } from './heading-fold.ts';

const showForMs = 3000;
const labelSelector = '.cm-ySelectionCaret > .cm-ySelectionInfo';

const theme = EditorView.theme({
  [labelSelector]: {
    top: 'auto',
    bottom: '100%',
    boxSizing: 'border-box',
    width: 'max-content',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    marginLeft: 'var(--remote-label-shift, 0px)',
    borderRadius: 'var(--radius-sm)',
    padding: 'var(--spacing-hairline) var(--spacing)',
    fontFamily: 'var(--font-sans)',
    fontSize: 'var(--text-secondary)',
    fontWeight: 'var(--text-secondary--font-weight)',
    lineHeight: 'var(--text-secondary--line-height)',
    color: 'var(--color-live-ink)',
  },
  [`${labelSelector}[data-below="true"]`]: { top: '100%', bottom: 'auto' },
  [`${labelSelector}[data-active="true"]`]: { opacity: '1' },
  '@media (prefers-reduced-motion: reduce)': {
    [labelSelector]: { transition: 'none' },
  },
});

export function remoteLabelShift(
  label: { left: number; right: number },
  clip: { left: number; right: number },
  previous: number,
): number {
  return Math.max(
    clip.left - label.left + previous,
    Math.min(0, clip.right - label.right + previous),
  );
}

/** Where the caret of another person stands, or null when it is not here. */
function remoteCaret(state: EditorState, cursor: unknown): number | null {
  if (typeof cursor !== 'object' || cursor === null || !('head' in cursor))
    return null;
  try {
    const { pos } = state.facet(ySyncFacet).fromYPos(cursor.head);
    return Math.min(pos, state.doc.length);
  } catch {
    return null;
  }
}

export function remoteCaretLabels(
  awareness: EditorBinding['awareness'],
): Extension {
  return [
    theme,
    ViewPlugin.define((view) => {
      const window = view.dom.ownerDocument.defaultView;
      if (window === null) return {};
      const active = new Map<
        number,
        { name: string; slot: number; timer: number }
      >();
      const carets = new Map<number, string>();
      let frame: number | null = null;
      const shifts = new WeakMap<HTMLElement, number>();

      const paint = (): void => {
        if (frame !== null) return;
        frame = window.requestAnimationFrame(() => {
          frame = null;
          const scroller = view.scrollDOM;
          const scrollBox = scroller.getBoundingClientRect();
          const scrollLeft = scrollBox.left + scroller.clientLeft;
          const left = Math.max(0, scrollLeft);
          const right = Math.min(
            window.innerWidth,
            scrollLeft + scroller.clientWidth,
          );
          const top = Math.max(0, scrollBox.top);
          const maxWidth = `${Math.max(0, right - left)}px`;
          for (const label of view.contentDOM.querySelectorAll<HTMLElement>(
            labelSelector,
          )) {
            const caret = label.parentElement;
            const visible = [...active.values()].some(
              ({ name, slot }) =>
                name === label.textContent &&
                caret?.style.backgroundColor === `var(--color-live-${slot})`,
            );
            if (caret !== null) {
              if (label.style.maxWidth !== maxWidth)
                label.style.maxWidth = maxWidth;
              const box = label.getBoundingClientRect();
              const previous = shifts.get(label) ?? 0;
              const shift = remoteLabelShift(box, { left, right }, previous);
              if (shift !== previous) {
                label.style.setProperty('--remote-label-shift', `${shift}px`);
                shifts.set(label, shift);
              }
              label.dataset['below'] = String(
                caret.getBoundingClientRect().top - label.offsetHeight < top,
              );
            }
            label.setAttribute('data-active', String(visible));
          }
        });
      };

      const clear = (id: number): void => {
        const current = active.get(id);
        if (current !== undefined) window.clearTimeout(current.timer);
        active.delete(id);
      };
      const change = ({
        added,
        updated,
        removed,
      }: {
        added: number[];
        updated: number[];
        removed: number[];
      }): void => {
        for (const id of removed) {
          clear(id);
          carets.delete(id);
        }
        for (const id of [...added, ...updated]) {
          if (id === awareness.clientID) continue;
          const state: unknown = awareness.getStates().get(id);
          clear(id);
          if (
            state === null ||
            typeof state !== 'object' ||
            !('displayName' in state) ||
            typeof state.displayName !== 'string' ||
            !('slot' in state) ||
            typeof state.slot !== 'number' ||
            !('cursor' in state) ||
            state.cursor == null ||
            ('idle' in state && state.idle === true)
          )
            continue;
          const place = JSON.stringify(state.cursor);
          if (carets.get(id) !== place) {
            carets.set(id, place);
            const caret = remoteCaret(view.state, state.cursor);
            if (caret !== null) showHiddenText(view, caret);
          }
          const timer = window.setTimeout(() => {
            active.delete(id);
            paint();
          }, showForMs);
          active.set(id, { name: state.displayName, slot: state.slot, timer });
        }
        paint();
      };
      awareness.on('change', change);
      view.scrollDOM.addEventListener('scroll', paint, { passive: true });
      window.addEventListener('resize', paint);
      const resize = new window.ResizeObserver(paint);
      resize.observe(view.scrollDOM);

      return {
        update: paint,
        destroy() {
          awareness.off('change', change);
          view.scrollDOM.removeEventListener('scroll', paint);
          window.removeEventListener('resize', paint);
          resize.disconnect();
          if (frame !== null) window.cancelAnimationFrame(frame);
          for (const id of active.keys()) clear(id);
        },
      };
    }),
  ];
}
