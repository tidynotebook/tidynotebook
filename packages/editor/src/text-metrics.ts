/**
 * The measurement of a note whose text got another size, width or typeface.
 *
 * The editor keeps the place of each line. It measures again when its box or
 * its content gets another height, and a short note that gets larger text
 * changes neither: a click then goes to the wrong line. A new theme is the
 * one signal that makes CodeMirror measure in each case.
 */
import {
  Compartment,
  StateEffect,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view';

/** The custom properties of `packages/ui/src/theme.css` that a person sets. */
const noteTextProperties = ['--text-note', '--container-note', '--font-note'];

const textMeasured = new Compartment();
const textChanged = StateEffect.define<null>();

// Two empty themes take turns, because the document keeps the style of each
// theme that an editor had.
const turns = [EditorView.theme({}), EditorView.theme({})] as const;

/** The transaction that makes an editor measure its text again. */
export function measureTextAgain(state: EditorState): TransactionSpec {
  const next = textMeasured.get(state) === turns[0] ? turns[1] : turns[0];
  return { effects: [textMeasured.reconfigure(next), textChanged.of(null)] };
}

/** True when what stands in the note can have another width or height. */
export function textMoved(update: ViewUpdate): boolean {
  return (
    update.geometryChanged ||
    update.transactions.some(({ effects }) =>
      effects.some((effect) => effect.is(textChanged)),
    )
  );
}

/** The fonts of the page, where the browser tells that one arrived. */
export function pageFonts(): FontFaceSet | undefined {
  const fonts = 'fonts' in document ? document.fonts : undefined;
  return typeof fonts?.addEventListener === 'function' ? fonts : undefined;
}

function noteText(): string {
  const { style } = document.documentElement;
  return noteTextProperties.map((name) => style.getPropertyValue(name)).join();
}

/** Measures an open note again after a change of its text or of a font. */
export function textMetrics(): Extension {
  return [
    textMeasured.of(turns[0]),
    ViewPlugin.define((view) => {
      let shown = noteText();
      const measure = (): void => view.dispatch(measureTextAgain(view.state));
      const styles = new MutationObserver(() => {
        const next = noteText();
        if (next === shown) return;
        shown = next;
        measure();
      });
      styles.observe(document.documentElement, { attributeFilter: ['style'] });
      const fonts = pageFonts();
      fonts?.addEventListener('loadingdone', measure);
      return {
        destroy() {
          styles.disconnect();
          fonts?.removeEventListener('loadingdone', measure);
        },
      };
    }),
  ];
}
