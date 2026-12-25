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
  completionStatus,
  currentCompletions,
  selectedCompletion,
  setSelectedCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import {
  Facet,
  EditorState,
  Prec,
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
  isPlainTagValue,
  readTag,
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

/**
 * Whether a click on a tag opens it. A click on a tag that the caret touches
 * places the caret, so a tag stays editable. A selection that no person sees,
 * in a note that they only read or that has no focus, does not count.
 */
export function opensOnClick(
  state: EditorState,
  focused: boolean,
  tag: PreviewRange,
): boolean {
  const { from, to } = state.selection.main;
  return !focused || state.readOnly || to < tag.from || from > tag.to;
}

function tagDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const opens = state.facet(tagSource).onOpenTag !== undefined;
  const marks: Range<Decoration>[] = tagsIn(state, view.visibleRanges).map(
    (tag) =>
      Decoration.mark({
        class:
          opens && opensOnClick(state, view.hasFocus, tag)
            ? 'cm-np-tag cm-np-tag-opens'
            : 'cm-np-tag',
        // A tag is a name and not a word of a language.
        attributes: { spellcheck: 'false' },
      }).range(tag.from, tag.to),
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
        update.focusChanged ||
        update.startState.readOnly !== update.state.readOnly ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      )
        this.decorations = tagDecorations(update.view);
    }
  },
  { decorations: (value) => value.decorations },
);

const tagTheme = EditorView.baseTheme({
  '.cm-np-tag': { color: 'var(--notes-accent-text)' },
  // The syntax colors of the properties stand inside the mark of the tag.
  '.cm-np-tag *': { color: 'inherit' },
  '.cm-np-tag-opens': { cursor: 'pointer' },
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
function matchingTags(
  choices: readonly TagChoice[],
  typed: string,
): readonly TagChoice[] {
  const query = tagKey(typed);
  const ranked = choices.flatMap((choice) => {
    const score = rank(tagKey(choice.name), query);
    return score === null ? [] : [{ choice, score }];
  });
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

function tagRow(text: string, detail: string): Completion {
  return { label: text, detail, type: 'text' };
}

function noteCount(notes: number): string {
  return `${notes.toLocaleString('en')} ${notes === 1 ? 'note' : 'notes'}`;
}

/** The place of the tag at the caret, also its part after the caret. */
type TagPlace = PreviewRange & {
  /** What stands before the name: `#` in the text, nothing in a property. */
  readonly mark: '#' | '';
  /** Whether a name in this place is a tag. YAML reads `null` as no value. */
  readonly accepts: (name: string) => boolean;
  /** The name up to the caret. */
  readonly typed: string;
  /** The full name that stands there. */
  readonly name: string;
};

function tagPlace(state: EditorState, pos: number): TagPlace | null {
  const front = propertiesIn(state, { from: pos, to: pos });
  if (front !== null) {
    const word = frontMatterTagAt(front.text, pos - front.from);
    if (word === null) return null;
    const from = front.from + word.from;
    const to = front.from + word.to;
    const quoted = /["'#]/.test(state.sliceDoc(from - 1, from));
    return {
      from,
      to,
      mark: '',
      accepts: (name) => quoted || isPlainTagValue(name),
      typed: state.sliceDoc(from, pos),
      name: state.sliceDoc(from, to),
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
    accepts: () => true,
    typed: typed.query,
    name: `${typed.query}${rest}`,
  };
}

/**
 * Offers the tags of the notes after a `#`, and in the property `tags`.
 *
 * The first row is the tag that stands in the text, so Enter keeps it, and a
 * person moves to another row to take that one. Text that is no tag, such as
 * `#1`, opens no list by itself. The list also waits for the first letter in
 * three places: at the start of a line, where a `#` starts a heading as often
 * as a tag, before a word, where a person makes a tag of that word, and in a
 * property, where no `#` asks for a tag.
 */
export async function tagCompletion(
  context: CompletionContext,
): Promise<CompletionResult | null> {
  const { state, pos } = context;
  const { choices } = state.facet(tagSource);
  const place = choices === undefined ? null : tagPlace(state, pos);
  if (choices === undefined || place === null) return null;
  const { from, to, mark, accepts, typed, name } = place;
  const waits =
    typed === ''
      ? mark === '' || name !== '' || from === state.doc.lineAt(pos).from
      : readTag(typed) === null;
  if (waits && !context.explicit) return null;
  const known = await choices();
  if (context.aborted) return null;
  const key = tagKey(name);
  const others = matchingTags(known, typed).filter(
    (choice) => tagKey(choice.name) !== key && accepts(choice.name),
  );
  if (others.length === 0) return null;
  const same = known.find((choice) => tagKey(choice.name) === key);
  const rows = others.map((choice) =>
    tagRow(`${mark}${choice.name}`, noteCount(choice.notes)),
  );
  if (readTag(name) !== null && accepts(name))
    rows.unshift(
      tagRow(
        `${mark}${name}`,
        same === undefined ? 'New tag' : noteCount(same.notes),
      ),
    );
  return { from, to, options: rows, filter: false };
}

/** Whether the text at the caret is no tag, so no row of a list stands for it. */
export function standsForNoRow(state: EditorState): boolean {
  const place = tagPlace(state, state.selection.main.head);
  return (
    place !== null &&
    (readTag(place.name) === null || !place.accepts(place.name))
  );
}

/**
 * Selects no row when the list opens and no row stands for the text, so Enter
 * takes a row only after a person moved to it.
 */
const noRowForNoTag = EditorState.transactionExtender.of(
  ({ docChanged, startState }) =>
    !docChanged &&
    completionStatus(startState) !== null &&
    currentCompletions(startState).length === 0 &&
    standsForNoRow(startState)
      ? { effects: setSelectedCompletion(-1) }
      : null,
);

/** Whether the tag at the caret is already the text of a row. */
export function isTypedInFull(state: EditorState, label: string): boolean {
  const { empty, head } = state.selection.main;
  const place = empty ? tagPlace(state, head) : null;
  return place !== null && state.sliceDoc(place.from, place.to) === label;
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

/** The furthest that a pointer moves in a click, in pixels. */
const clickReach = 4;

type Point = { readonly clientX: number; readonly clientY: number };

/** Whether a press that ends here is a click and no selection of text. */
export function isClick(press: Point, end: Point): boolean {
  return (
    Math.hypot(end.clientX - press.clientX, end.clientY - press.clientY) <=
    clickReach
  );
}

/**
 * Opens the tag that a plain click or tap hits, as a link opens.
 *
 * The press decides which tag that is, because it moves the caret into the
 * tag. The tag opens at the end of the press, so a drag from a tag selects
 * text. A tap leaves the caret and the keyboard of a phone as they are.
 */
const openTagOnClick = ViewPlugin.fromClass(
  class {
    press: (Point & { readonly key: string }) | null = null;
    touch = false;
  },
  {
    eventHandlers: {
      pointerdown(event): void {
        this.touch = event.pointerType === 'touch';
      },
      mousedown(event, view): boolean {
        this.press = null;
        if (
          event.button !== 0 ||
          event.shiftKey ||
          !(event.target instanceof Element) ||
          event.target.closest('.cm-np-tag-opens') === null
        )
          return false;
        const { clientX, clientY } = event;
        const position = view.posAtCoords({ x: clientX, y: clientY });
        const tag = position === null ? null : tagAt(view.state, position);
        if (tag === null) return false;
        this.press = { clientX, clientY, key: tag.key };
        if (this.touch) event.preventDefault();
        return this.touch;
      },
      // The press gives the note the focus and draws the tag again, and a
      // browser sends no `click` for an element that is gone.
      mouseup(event, view): boolean {
        const { press } = this;
        this.press = null;
        const { onOpenTag } = view.state.facet(tagSource);
        if (press === null || onOpenTag === undefined || !isClick(press, event))
          return false;
        event.preventDefault();
        onOpenTag(press.key);
        return true;
      },
    },
  },
);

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
    noRowForNoTag,
    openTagOnClick,
    openTagAtCaret,
  ];
}
