/**
 * The tags in the text of a note: their look, the list that completes one, and
 * the click that opens one.
 *
 * `scanTags` of `@tidynotebook/markdown` decides what a tag is, for this
 * editor and for each list of tags. It reads one line and knows no block, so
 * this module leaves out a mark in code, in a link or in another literal part.
 *
 * The package never reads the notes of a workspace. The note screen gives the
 * tags that exist and hears the tag that a person opens.
 */
import {
  closeCompletion,
  selectedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import {
  Facet,
  Prec,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import {
  frontMatterTagAt,
  frontMatterTags,
  restOfTag,
  scanTags,
  tagBeingTyped,
  tagKey,
  type TagMark,
} from '@tidynotebook/markdown';
import { frontMatterRange } from './front-matter.ts';
import type { PreviewRange } from './live-preview/canvas.ts';
import { insideLiteral } from './literal-context.ts';

/** One tag that the notes hold. */
export type TagChoice = {
  /** The tag as a person wrote it, without `#`. */
  readonly name: string;
  /** How many notes hold it. */
  readonly notes: number;
};

/** What the editor needs of the tags of the workspace. */
export type NoteTagSource = {
  /** The tags of the notes. The editor asks only while a person types a tag. */
  readonly choices?: (() => Promise<readonly TagChoice[]>) | undefined;
  /** Opens the notes with one tag, by its key. */
  readonly onOpenTag?: ((key: string) => void) | undefined;
};

const tagSource = Facet.define<NoteTagSource, NoteTagSource>({
  combine: (values) => values.at(-1) ?? {},
});

/** The longest properties that the editor reads for tags. */
const maxPropertiesLength = 16_384;

/** The properties of the note when they touch a range, or null. */
function propertiesIn(
  state: EditorState,
  { from, to }: PreviewRange,
): { readonly from: number; readonly text: string } | null {
  const front = frontMatterRange(state);
  return front === null ||
    from >= front.to ||
    to < front.from ||
    front.to - front.from > maxPropertiesLength
    ? null
    : { from: front.from, text: state.sliceDoc(front.from, front.to) };
}

/**
 * The tags on the lines of the given ranges, in order and each one time.
 * The range of a tag in the properties has no `#`, because none stands there.
 */
export function tagsIn(
  state: EditorState,
  ranges: readonly PreviewRange[],
): readonly TagMark[] {
  const found: TagMark[] = [];
  const [first] = ranges;
  const front = first === undefined ? null : propertiesIn(state, first);
  if (first !== undefined && front !== null)
    for (const mark of frontMatterTags(front.text)) {
      const from = front.from + mark.from;
      const to = front.from + mark.to;
      if (from <= first.to && to >= first.from)
        found.push({ ...mark, from, to });
    }
  let read = -1;
  for (const { from, to } of ranges)
    for (let at = Math.max(from, read + 1); at <= to;) {
      const line = state.doc.lineAt(at);
      for (const mark of line.text.includes('#') ? scanTags(line.text) : []) {
        const start = line.from + mark.from;
        if (!insideLiteral(state, start + 1))
          found.push({ ...mark, from: start, to: line.from + mark.to });
      }
      read = line.to;
      at = line.to + 1;
    }
  return found;
}

/** The tag at a position, its two edges included, or null. */
export function tagAt(state: EditorState, position: number): TagMark | null {
  return (
    tagsIn(state, [{ from: position, to: position }]).find(
      ({ from, to }) => from <= position && position <= to,
    ) ?? null
  );
}

function tagDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const { from: start, to: end } = state.selection.main;
  const opens = state.facet(tagSource).onOpenTag !== undefined;
  const marks: Range<Decoration>[] = tagsIn(state, view.visibleRanges).map(
    ({ from, to }) =>
      Decoration.mark({
        class:
          opens && (end < from || start > to)
            ? 'cm-np-tag cm-np-tag-opens'
            : 'cm-np-tag',
        // A tag is a name and not a word of a language.
        attributes: { spellcheck: 'false' },
      }).range(from, to),
  );
  return Decoration.set(marks);
}

const tagMarks = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = tagDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (
        update.docChanged ||
        update.selectionSet ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = tagDecorations(update.view);
    }
  },
  { decorations: (value) => value.decorations },
);

const tagTheme = EditorView.baseTheme({
  '.cm-np-tag': { color: 'var(--notes-accent-text)' },
  '.cm-np-tag-opens': { cursor: 'pointer' },
  '.cm-np-tag-opens:hover': {
    textDecorationLine: 'underline',
    textUnderlineOffset: '3px',
  },
});

/** The most tags that the list shows. */
const maxTagChoices = 50;

/** How well a tag matches the typed text. Lower is better, null is no match. */
function rank(key: string, typed: string): number | null {
  if (key === typed) return 0;
  if (key.startsWith(typed)) return 1;
  if (key.includes(`/${typed}`)) return 2;
  return key.includes(typed) ? 3 : null;
}

/** The tags that match the typed text, the best and most used first. */
export function matchingTags(
  choices: readonly TagChoice[],
  typed: string,
): readonly TagChoice[] {
  const query = tagKey(typed);
  const ranked = choices.flatMap((choice) => {
    const score = rank(tagKey(choice.name), query);
    return score === null ? [] : [{ choice, score }];
  });
  // A list with only the word that stands there already offers nothing.
  if (ranked.every(({ score }) => score === 0)) return [];
  return ranked
    .sort(
      (left, right) =>
        left.score - right.score ||
        right.choice.notes - left.choice.notes ||
        left.choice.name.localeCompare(right.choice.name),
    )
    .slice(0, maxTagChoices)
    .map(({ choice }) => choice);
}

function tagOption({ name, notes }: TagChoice, mark: string): Completion {
  return {
    label: `${mark}${name}`,
    detail: `${notes.toLocaleString('en')} ${notes === 1 ? 'note' : 'notes'}`,
    type: 'text',
  };
}

/** A place where a person can write a tag. */
type TagPlace = PreviewRange & {
  /** What stands before the name: `#` in the text, nothing in a property. */
  readonly mark: '#' | '';
  /** Whether the list waits for the first letter, or for its key. */
  readonly waits: boolean;
};

/**
 * The place of the tag at the caret, also its part after the caret.
 *
 * The list waits for the first letter in three places: at the start of a line,
 * where a `#` starts a heading as often as a tag, before a word, where a person
 * makes a tag of that word and Enter must not replace it, and in a property,
 * where no `#` asks for a tag.
 */
function tagPlace(state: EditorState, pos: number): TagPlace | null {
  const front = propertiesIn(state, { from: pos, to: pos });
  if (front !== null) {
    const word = frontMatterTagAt(front.text, pos - front.from);
    return word === null
      ? null
      : {
          from: front.from + word.from,
          to: front.from + word.to,
          mark: '',
          waits: front.from + word.from === pos,
        };
  }
  const line = state.doc.lineAt(pos);
  const typed = tagBeingTyped(line.text.slice(0, pos - line.from));
  if (typed === null) return null;
  const from = line.from + typed.from;
  if (insideLiteral(state, from + 1)) return null;
  const rest = restOfTag(line.text.slice(pos - line.from));
  return {
    from,
    to: pos + rest.length,
    mark: '#',
    waits: typed.query === '' && (typed.from === 0 || rest !== ''),
  };
}

/**
 * Offers the tags of the notes after a `#`, and in the property `tags`. A
 * choice replaces the whole tag at the caret.
 */
export async function tagCompletion(
  context: CompletionContext,
): Promise<CompletionResult | null> {
  const { state, pos } = context;
  const { choices } = state.facet(tagSource);
  if (choices === undefined) return null;
  const place = tagPlace(state, pos);
  if (place === null) return null;
  const { from, to, mark } = place;
  if (place.waits && !context.explicit) return null;
  const typed = state.sliceDoc(from + mark.length, pos);
  const options = matchingTags(await choices(), typed).map((choice) =>
    tagOption(choice, mark),
  );
  if (context.aborted || options.length === 0) return null;
  return { from, to, options, filter: false };
}

/** Whether the text before the caret is already the tag of a choice. */
export function isTypedInFull(state: EditorState, label: string): boolean {
  const { empty, head } = state.selection.main;
  const tag = empty ? tagAt(state, head) : null;
  return tag?.to === head && state.sliceDoc(tag.from, tag.to) === label;
}

/**
 * Enter after a tag typed in full makes a new line. The list would take the
 * key for a choice that changes nothing. This keymap stands before the one of
 * the list, and it leaves the key to the next keymap.
 */
export const enterAfterFullTag = Prec.highest(
  keymap.of([
    {
      key: 'Enter',
      run: (view): boolean => {
        const choice = selectedCompletion(view.state);
        if (choice !== null && isTypedInFull(view.state, choice.label))
          closeCompletion(view);
        return false;
      },
    },
  ]),
);

/**
 * Opens the tag that a plain click or tap hits, as a link opens. A click on a
 * tag that the selection touches places the caret, so a tag stays editable.
 */
const openTagOnClick = EditorView.domEventHandlers({
  mousedown: (event, view): boolean => {
    const { onOpenTag } = view.state.facet(tagSource);
    if (onOpenTag === undefined || event.button !== 0 || event.shiftKey)
      return false;
    if (
      !(event.target instanceof Element) ||
      event.target.closest('.cm-np-tag-opens') === null
    )
      return false;
    const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
    const tag = position === null ? null : tagAt(view.state, position);
    if (tag === null) return false;
    onOpenTag(tag.key);
    event.preventDefault();
    return true;
  },
});

const openTagAtCaret = keymap.of([
  {
    key: 'Alt-Enter',
    run: ({ state }): boolean => {
      const { onOpenTag } = state.facet(tagSource);
      const tag = tagAt(state, state.selection.main.head);
      if (onOpenTag === undefined || tag === null) return false;
      onOpenTag(tag.key);
      return true;
    },
  },
]);

/** The tags of a note. With no source they have their look and no action. */
export function noteTags(source: NoteTagSource = {}): Extension {
  return [
    tagSource.of(source),
    tagMarks,
    tagTheme,
    openTagOnClick,
    openTagAtCaret,
  ];
}
