/**
 * The closed sections of a note, from one opening to the next.
 *
 * A section is known by the key of its heading link: the level, a short hash
 * of the heading and its number among equal headings. So the memory holds no
 * words of the note, and a heading that another device changed is open.
 */
import type {
  EditorState,
  Extension,
  TransactionSpec,
} from '@codemirror/state';
import { ViewPlugin, type ViewUpdate } from '@codemirror/view';
import { headingLinkPrefix, headingLinks } from '@tidynotebook/markdown';
import { foldSpec, foldsOf, sections } from './heading-fold.ts';
import { outlineOf } from './outline.ts';

/** Where the application keeps what this device knows of one note. */
export type NoteMemory = {
  readonly read: () => readonly string[];
  readonly keep: (keys: readonly string[]) => void;
};

/** The headings of a note, each with its key. */
const keyedHeadings = (state: EditorState) =>
  headingLinks(outlineOf(state)).map(({ heading, fragment }) => ({
    heading,
    key: fragment.slice(headingLinkPrefix.length),
  }));

/** The keys of the closed sections. */
export function closedSections(state: EditorState): readonly string[] {
  const closed = new Set(foldsOf(state).map(({ from }) => from));
  return closed.size === 0
    ? []
    : keyedHeadings(state)
        .filter(({ heading }) => closed.has(state.doc.lineAt(heading.to).to))
        .map(({ key }) => key);
}

/** The change that closes the sections with these keys, or null. */
export function closeSectionsSpec(
  state: EditorState,
  keys: readonly string[],
): TransactionSpec | null {
  if (keys.length === 0) return null;
  const kept = new Set(keys);
  const starts = new Set(
    keyedHeadings(state)
      .filter(({ key }) => kept.has(key))
      .map(({ heading }) => heading.from),
  );
  return starts.size === 0
    ? null
    : foldSpec(
        state,
        sections(state).filter(({ heading }) => starts.has(heading)),
      );
}

/**
 * Tells the application each change of the closed sections.
 *
 * New words in a closed heading change its key, so the memory is also brought
 * up to date when the page hides and when the editor closes. A view that
 * changed nothing writes nothing: a note that this device has only in part does
 * not lose its memory.
 */
export function foldMemory(memory: NoteMemory): Extension {
  return ViewPlugin.define((view) => {
    const page = view.dom.ownerDocument;
    let last = closedSections(view.state).join();
    const keep = (state: EditorState): void => {
      const closed = closedSections(state);
      if (closed.join() === last) return;
      last = closed.join();
      memory.keep(closed);
    };
    const onHide = (): void => {
      if (page.visibilityState === 'hidden') keep(view.state);
    };
    page.addEventListener('visibilitychange', onHide);
    return {
      update({ startState, state }: ViewUpdate): void {
        if (foldsOf(startState).length !== foldsOf(state).length) keep(state);
      },
      destroy(): void {
        page.removeEventListener('visibilitychange', onHide);
        keep(view.state);
      },
    };
  });
}
