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

const loadedFaces = (fonts: FontFaceSet): readonly string[] =>
  Array.from(fonts)
    .filter(({ status }) => status === 'loaded')
    .map(({ family, style, weight, unicodeRange }) =>
      [family, style, weight, unicodeRange].join(),
    );

/** How often a page that loads fonts is asked for a new one. */
const loadingFontsMs = 100;

/**
 * Calls `loaded` after a font loads for the first time, until the answer runs.
 *
 * Safari sends no `loadingdone` event, and its `ready` promise ends before the
 * load. So this looks at the fonts while the page loads some. Safari also sends
 * `loading` for each new style of the page, with no new font. An answer to that
 * one would never end, because a measurement gives the page a new style.
 */
export function watchFonts(loaded: () => void): () => void {
  const fonts = 'fonts' in document ? document.fonts : undefined;
  if (typeof fonts?.addEventListener !== 'function') return () => {};
  const known = new Set(loadedFaces(fonts));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const look = (): void => {
    clearTimeout(timer);
    if (fonts.status === 'loading') timer = setTimeout(look, loadingFontsMs);
    const added = loadedFaces(fonts).filter((face) => !known.has(face));
    added.forEach((face) => known.add(face));
    if (added.length > 0) loaded();
  };
  const events = ['loading', 'loadingdone'];
  events.forEach((name) => fonts.addEventListener(name, look));
  look();
  return () => {
    clearTimeout(timer);
    events.forEach((name) => fonts.removeEventListener(name, look));
  };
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
      const stopFonts = watchFonts(measure);
      return {
        destroy() {
          styles.disconnect();
          stopFonts();
        },
      };
    }),
  ];
}
