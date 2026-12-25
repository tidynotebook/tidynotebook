/**
 * The language that the opening fence of a code block names.
 *
 * The bar of a block asks the application for a menu (`code-controls.ts`), and
 * a chosen language changes only the first word after the fence marks.
 */
import { syntaxTree } from '@codemirror/language';
import {
  Facet,
  MapMode,
  type EditorState,
  type TransactionSpec,
} from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { codeLanguageOf } from '@tidynotebook/markdown';
import { editingTransaction } from './commands.ts';
import type { ScreenRect } from './table-menu-request.ts';

/** The name of the language control and of its menu. */
export const codeLanguageLabel = 'Language of the code';

/** The language of a fence, or the place where its name goes. */
type FenceLanguage = {
  readonly from: number;
  readonly to: number;
  /** The word after the fence marks, or nothing. */
  readonly word: string;
  /** Whether the fence line has more words after the language. */
  readonly more: boolean;
};

function fenceLanguageAt(state: EditorState, at: number): FenceLanguage | null {
  let node = syntaxTree(state).resolveInner(at, 1);
  while (node.name !== 'FencedCode') {
    if (node.parent === null) return null;
    node = node.parent;
  }
  if (node.from !== at) return null;
  const mark = node.getChild('CodeMark');
  if (mark === null) return null;
  const info = node.getChild('CodeInfo');
  if (info === null)
    return { from: mark.to, to: mark.to, word: '', more: false };
  const text = state.sliceDoc(info.from, info.to);
  const word = /^\S+/.exec(text)?.[0] ?? '';
  return {
    from: info.from,
    to: info.from + word.length,
    word,
    more: word.length < text.length,
  };
}

/** What the bar of a block asks for: the menu of its languages. */
export type CodeLanguageRequest = {
  /** The start of the block in the text as it is now, or null when it is gone. */
  readonly pos: () => number | null;
  /** The control, where the menu opens. */
  readonly anchor: ScreenRect;
  /** The name of the listed language of the block, or null. */
  readonly current: string | null;
  /** Whether the block names no language. */
  readonly plain: boolean;
  /** Tells the editor that the menu closed. */
  readonly onClose: () => void;
};

/** Opens the menu of the languages. The application renders it. */
export type CodeLanguageOpener = (request: CodeLanguageRequest) => void;

export const codeLanguageOpener = Facet.define<
  CodeLanguageOpener,
  CodeLanguageOpener | null
>({ combine: (values) => values.at(-1) ?? null });

/** What the menu of the block at a position shows as chosen, or null. */
export function codeLanguageChoice(
  state: EditorState,
  at: number,
): Pick<CodeLanguageRequest, 'current' | 'plain'> | null {
  const language = fenceLanguageAt(state, at);
  return language === null
    ? null
    : {
        current: codeLanguageOf(language.word)?.name ?? null,
        plain: language.word === '',
      };
}

/**
 * The change that gives the block at a position a language, or plain text for
 * null. The word `text` stands for plain text when more words follow, because
 * the next word would be the language without it.
 */
export function codeLanguageSpec(
  state: EditorState,
  at: number,
  name: string | null,
): TransactionSpec | null {
  const fence = fenceLanguageAt(state, at);
  if (fence === null) return null;
  const { from, to, word, more } = fence;
  if (name === (word === '' ? null : (codeLanguageOf(word)?.name ?? word)))
    return null;
  return editingTransaction({
    changes: { from, to, insert: name ?? (more ? 'text' : '') },
    scrollIntoView: false,
  });
}

/** Gives the code block at a position a language, or plain text for null. */
export function setCodeLanguage(
  view: EditorView,
  at: number,
  name: string | null,
): void {
  if (view.state.readOnly) return;
  const spec = codeLanguageSpec(view.state, at, name);
  if (spec !== null) view.dispatch(spec);
}

/** Where a block that starts at `at` starts after some changes. */
export const blockAfter = (
  at: number | null,
  changes: { mapPos(pos: number, assoc: number, mode: MapMode): number | null },
): number | null =>
  at === null ? null : changes.mapPos(at, 1, MapMode.TrackAfter);
