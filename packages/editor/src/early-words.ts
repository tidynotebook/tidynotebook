/**
 * The words that a person typed before the note was open.
 *
 * They go to the caret. A note with text that opens at its start is the
 * exception: words in front of a heading or of the properties break them, so
 * there the words are a new paragraph at the end.
 */
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { editingTransaction, wholeBlocksEvent } from './commands.ts';
import { unfold } from './heading-fold.ts';
import { mathBlockNode, mathMarkNode } from './math-syntax.ts';

/** What goes between the end of a note and a new block. */
export function blockBreakAfter(text: string): string {
  if (text.trim() === '') return '';
  return text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
}

/** The line that closes a block that runs to the end of the note. */
function closingLine(state: EditorState): string {
  const top = ensureSyntaxTree(state, state.doc.length, 1000)?.topNode;
  // The text after the properties is a document of its own in the tree.
  const last = (top?.getChild('Document') ?? top)?.lastChild;
  const source =
    last == null ? '' : state.sliceDoc(last.from, last.to).toLowerCase();
  const tag = /^\s*<(pre|script|style|textarea)\b/.exec(source)?.[1];
  const htmlEnd =
    last?.name === 'CommentBlock'
      ? '-->'
      : last?.name === 'HTMLBlock' && tag !== undefined
        ? `</${tag}>`
        : null;
  const lineBreak = state.doc.lineAt(state.doc.length).length === 0 ? '' : '\n';
  if (htmlEnd !== null)
    return source.includes(htmlEnd) ? '' : `${lineBreak}${htmlEnd}`;
  const markName =
    last?.name === 'FencedCode'
      ? 'CodeMark'
      : last?.name === mathBlockNode
        ? mathMarkNode
        : null;
  if (last == null || markName === null) return '';
  const [open, close] = last.getChildren(markName);
  if (open === undefined || close !== undefined) return '';
  return `${lineBreak}${state.sliceDoc(open.from, open.to)}`;
}

/**
 * Writes the words, and puts the caret after them. `atEnd` makes them a new
 * paragraph at the end.
 */
export function earlyWordsSpec(
  state: EditorState,
  words: string,
  atEnd = opensAtTextStart(state),
): TransactionSpec {
  const { doc, selection } = state;
  const text = doc.toString();
  const from = atEnd ? doc.length : selection.main.head;
  const closing = atEnd ? closingLine(state) : '';
  const insert = state.toText(
    `${closing}${atEnd ? blockBreakAfter(`${text}${closing}`) : ''}${words}`,
  );
  return editingTransaction({
    changes: { from, insert },
    selection: { anchor: from + insert.length },
    effects: atEnd ? unfold.of(({ to }) => to >= doc.length) : [],
    userEvent: atEnd ? wholeBlocksEvent : 'input',
  });
}

/** Whether a note opened at its start and has text there. */
export function opensAtTextStart({ doc, selection }: EditorState): boolean {
  return selection.main.head === 0 && doc.toString().trim() !== '';
}

export function typeEarlyWords(view: EditorView, words: string): void {
  view.dispatch(view.state.update(earlyWordsSpec(view.state, words)));
}

/** Adds the text as a new block at the end, and gives the note the focus. */
export function appendText(view: EditorView, text: string): void {
  view.dispatch(view.state.update(earlyWordsSpec(view.state, text, true)));
  view.focus();
}
