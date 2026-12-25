/**
 * Moves the block at the caret, or the selected blocks, out of a note.
 *
 * The application writes the text to its new place first and then calls
 * `replace`, so the text is never only in memory. A note that is not the same any
 * more keeps its text.
 */
import { ensureSyntaxTree } from '@codemirror/language';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { Tree } from '@lezer/common';
import { footnoteIdentifier } from '@tidynotebook/markdown';
import {
  blockUnitAt,
  type BlockNoun,
  type BlockUnit,
} from './block-actions.ts';
import { parseMs } from './block-move.ts';
import { editingTransaction, wholeBlocksEvent } from './commands.ts';
import {
  footnoteDefinitionNode,
  footnoteLabelNode,
  footnoteReferenceNode,
} from './footnote-syntax.ts';
import { textIsKept } from './heading-fold.ts';
import { asOwnStep } from './move-by-one.ts';
import { referenceKey } from './widgets.ts';

export type MovingText = {
  readonly noun: BlockNoun;
  /** The Markdown of the new place, with the definitions that it uses. */
  readonly text: string;
  /** Puts a link in place of the text, or answers false and changes nothing. */
  readonly replace: (link: string) => boolean;
};

type Named = { readonly key: string; readonly from: number };
type Definition = Named & { readonly to: number };

/** The definitions of links and footnotes of a note, and what uses them. */
function definitionsOf(
  state: EditorState,
  tree: Tree,
): {
  readonly definitions: readonly Definition[];
  readonly uses: readonly Named[];
} {
  const definitions: Definition[] = [];
  const uses: Named[] = [];
  tree.iterate({
    enter: ({ name, from, to, node }) => {
      const words = (label: { from: number; to: number } | null): string =>
        label === null ? '' : state.doc.sliceString(label.from, label.to);
      if (name === footnoteDefinitionNode || name === footnoteReferenceNode) {
        const key = `^${footnoteIdentifier(words(node.getChild(footnoteLabelNode)))}`;
        if (name === footnoteReferenceNode) uses.push({ key, from });
        else definitions.push({ key, from, to });
        return true;
      }
      if (name !== 'LinkReference' && name !== 'Link' && name !== 'Image')
        return true;
      const label = words(node.getChild('LinkLabel')).slice(1, -1);
      if (name === 'LinkReference') {
        definitions.push({ key: referenceKey(label), from, to });
        return false;
      }
      if (node.getChild('URL') === null)
        uses.push({
          key: referenceKey(
            label || words(node).replace(/^!?\[|\](?:\[\])?$/g, ''),
          ),
          from,
        });
      return true;
    },
  });
  return { definitions, uses };
}

/** The text of each definition that one part of a note uses and does not have. */
function missingDefinitions(
  state: EditorState,
  { definitions, uses }: ReturnType<typeof definitionsOf>,
  isInPart: (at: number) => boolean,
): readonly string[] {
  const missing = new Set<Definition>();
  const need = (used: readonly Named[]): void => {
    for (const { key } of used) {
      const definition = definitions.find((one) => one.key === key);
      if (
        definition === undefined ||
        isInPart(definition.from) ||
        missing.has(definition)
      )
        continue;
      missing.add(definition);
      need(
        uses.filter(
          ({ from }) => from >= definition.from && from < definition.to,
        ),
      );
    }
  };
  need(uses.filter(({ from }) => isInPart(from)));
  return [...missing].map(({ from, to }) =>
    state.doc.sliceString(from, to).trimEnd(),
  );
}

/** The change that puts a link in place of whole blocks or items. */
function linkSpec(
  { doc }: EditorState,
  { from, to, mark }: BlockUnit,
  link: string,
  definitions: readonly string[],
): TransactionSpec {
  const first = doc.lineAt(from).number;
  const last = doc.lineAt(to).number;
  const isText = (line: number): boolean =>
    mark === '' &&
    line > 0 &&
    line <= doc.lines &&
    doc.line(line).text.trim() !== '';
  const start = `${isText(first - 1) ? '\n' : ''}${mark}${link}`;
  return {
    changes: [
      { from, to, insert: start + (isText(last + 1) ? '\n' : '') },
      definitions.length === 0
        ? []
        : { from: doc.length, insert: `\n\n${definitions.join('\n\n')}\n` },
    ],
    selection: { anchor: from + start.length },
  };
}

/**
 * What a move takes, and the change that puts a link there, or null. The parser
 * must have read the full note: a definition can be at its end.
 */
export function moveOutOf(state: EditorState): {
  readonly noun: BlockNoun;
  readonly text: string;
  readonly specOf: (link: string) => TransactionSpec;
} | null {
  const unit = blockUnitAt(state);
  const tree = ensureSyntaxTree(state, state.doc.length, parseMs);
  if (unit === null || tree === null) return null;
  const isMoving = (at: number): boolean => at >= unit.from && at < unit.to;
  const found = definitionsOf(state, tree);
  const kept = missingDefinitions(state, found, (at) => !isMoving(at));
  const text = [unit.text, ...missingDefinitions(state, found, isMoving)].join(
    '\n\n',
  );
  return {
    noun: unit.noun,
    // Three dashes that start a note open its front matter.
    text: /^---[ \t]*(?:\n|$)/.test(text) ? `\n${text}` : text,
    specOf: (link) => linkSpec(state, unit, link, kept),
  };
}

/** The text that can leave the note where the caret stands now, or null. */
export function textToMove(
  view: Pick<EditorView, 'composing' | 'state' | 'focus'> & {
    readonly dispatch: (spec: TransactionSpec) => void;
  },
): MovingText | null {
  if (view.composing || view.state.readOnly) return null;
  const { doc } = view.state;
  const move = moveOutOf(view.state);
  if (move === null) return null;
  return {
    noun: move.noun,
    text: move.text,
    replace: (link) => {
      const { state } = view;
      if (view.composing || state.readOnly) return false;
      const now = state.doc.eq(doc) ? move : moveOutOf(state);
      if (now === null || now.text !== move.text) return false;
      asOwnStep(state, () =>
        view.dispatch(
          editingTransaction({
            ...now.specOf(link),
            annotations: textIsKept.of(true),
            userEvent: wholeBlocksEvent,
          }),
        ),
      );
      view.focus();
      return !view.state.doc.eq(state.doc);
    },
  };
}
