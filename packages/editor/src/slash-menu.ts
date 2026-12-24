/**
 * The slash menu: a list of blocks at the caret (issue 259).
 *
 * A person who types `/` at the start of a line, or after a space, gets a
 * list of what they can insert, and the words after the slash narrow it. The
 * list is the completion list of CodeMirror, which the typed adapter draws as
 * a menu of the design: an accessible listbox whose row the arrow keys move,
 * which Enter and Tab choose and Escape closes, and which a pointer chooses
 * with one press. Choosing a row removes the typed slash and its words and
 * makes the change of that row. The two are one transaction, so one undo
 * takes the choice back whole, and a choice during an IME composition does
 * nothing, as a tool does.
 *
 * The bare slash shows the rows of the last choices first and then every row
 * that is not quiet. A quiet row, such as a language of a code block, shows
 * only for words that find it, so the menu stays short.
 *
 * The note screen gives the rows through `slashCommands`: the block tools of
 * the row of tools, the blocks of `insert-block.ts`, and what only the
 * application can insert, such as an image or a template. A slash inside code,
 * math, HTML, a link address or a word is text, and inside a table only a row
 * that writes inside a line applies.
 */
import type {
  CompletionContext,
  CompletionResult,
  CompletionSource,
} from '@codemirror/autocomplete';
import {
  Facet,
  type EditorState,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { editingTransaction } from './commands.ts';
import { insideLiteral } from './literal-context.ts';
import { inTableCell } from './table-grid.ts';

/** One row of the slash menu. */
export type SlashCommand = {
  readonly id: string;
  /** What a person reads on the row, in sentence case. */
  readonly label: string;
  /** Other words that find the row, in lower case. */
  readonly keywords: string;
  /** The key of the action as this device writes it, or `null`. */
  readonly hint: string | null;
  /** The heading above the row in the menu of a bare slash. */
  readonly group: string;
  /** Shows only for words that find it. */
  readonly quiet?: boolean;
  /** Writes inside a line, so it also applies in a table cell. */
  readonly inline?: boolean;
  /** The change of the row, or null for a row that only runs `after`. */
  readonly spec: ((state: EditorState) => TransactionSpec | null) | null;
  /** Runs after the change, such as the choice of an image. */
  readonly after?: (view: EditorView) => unknown;
};

/** What the slash menu offers, and the choices that this device keeps. */
export type SlashMenu = {
  /** Read each time that the menu opens. */
  readonly commands: () => readonly SlashCommand[];
  /** The ids of the last choices, the newest first. */
  readonly recent?: () => readonly string[];
  readonly onChoose?: (command: SlashCommand) => void;
};

const noMenu: SlashMenu = { commands: () => [] };

/** The slash menu of the editor. The last value given wins. */
const slashMenuFacet = Facet.define<SlashMenu, SlashMenu>({
  combine: (values) => values.at(-1) ?? noMenu,
});

/** The extension that gives the editor its slash menu. */
export function slashMenu(menu: SlashMenu): Extension {
  return slashMenuFacet.of(menu);
}

/** The slash and the words after it, up to the caret. */
const typedCommand = /\/[\p{L}\p{N}-]*$/u;

/** How well the typed words find one row, the best first, or null for not. */
export function slashRank(command: SlashCommand, typed: string): number | null {
  const query = typed.toLowerCase();
  const label = command.label.toLowerCase();
  if (label.startsWith(query)) return 0;
  const starts = (text: string): boolean => {
    const words = text.split(/[\s-]+/);
    return (
      words.some((word) => word.startsWith(query)) ||
      words.join('').startsWith(query)
    );
  };
  if (starts(label)) return 1;
  return starts(command.keywords) ? 2 : null;
}

/** The most choices that the menu of a bare slash repeats at its start. */
const maxRecent = 3;

/** One row that the menu shows, with the heading of its group or none. */
export type SlashRow = {
  readonly command: SlashCommand;
  readonly group: string | null;
};

/**
 * The rows that the slash before `pos` offers, or `null` for no menu.
 *
 * The slash stands at the start of its line or after a space, so `a/b` and
 * an address stay text.
 */
export function slashMenuAt(
  state: EditorState,
  pos: number,
): { readonly from: number; readonly rows: readonly SlashRow[] } | null {
  const line = state.doc.lineAt(pos);
  const before = state.doc.sliceString(line.from, pos);
  const found = typedCommand.exec(before);
  if (found === null) return null;
  const from = line.from + found.index;
  const previous = found.index === 0 ? '' : (before[found.index - 1] ?? '');
  if (previous !== '' && !/\s/.test(previous)) return null;
  if (insideLiteral(state, from)) return null;
  const typed = found[0].slice(1);
  const menu = state.facet(slashMenuFacet);
  const table = inTableCell(state, pos);
  const commands = menu
    .commands()
    .filter((command) => !table || command.inline === true);
  const rows: SlashRow[] = [];
  if (typed === '') {
    for (const id of (menu.recent?.() ?? []).slice(0, maxRecent)) {
      const command = commands.find((candidate) => candidate.id === id);
      if (command !== undefined) rows.push({ command, group: 'Recent' });
    }
    for (const command of commands)
      if (command.quiet !== true) rows.push({ command, group: command.group });
  } else {
    const ranked = commands.flatMap((command) => {
      const rank = slashRank(command, typed);
      return rank === null ? [] : [{ command, rank }];
    });
    ranked.sort((left, right) => left.rank - right.rank);
    for (const { command } of ranked) rows.push({ command, group: null });
  }
  return rows.length === 0 ? null : { from, rows };
}

/**
 * The one transaction of a choice in the slash menu: the typed slash and its
 * words from `from` to `to` leave, and the block takes its line.
 *
 * The change of the block is made on the state without the slash, and both
 * changes go out as one, so the history holds one step. A block whose change
 * does not apply there only removes the slash.
 */
export function slashChoiceSpec(
  state: EditorState,
  from: number,
  to: number,
  command: SlashCommand,
): TransactionSpec {
  const removal = state.update({ changes: { from, to, insert: '' } });
  const block = command.spec?.(removal.state) ?? null;
  if (block === null) return editingTransaction({ changes: removal.changes });
  const made = removal.state.update(block);
  return editingTransaction({
    changes: removal.changes.compose(made.changes),
    selection: made.newSelection,
    effects: made.effects,
  });
}

/** What a choice in the slash menu needs of the view. */
export type SlashView = Pick<
  EditorView,
  'composing' | 'state' | 'dispatch' | 'focus'
>;

/**
 * Makes one choice of the slash menu on the view, and answers whether it ran.
 *
 * A change inside an IME composition loses the composed characters, so the
 * choice checks the composition first and waits for it to end.
 */
export function chooseSlashBlock(
  view: SlashView,
  from: number,
  to: number,
  command: SlashCommand,
): boolean {
  if (view.composing || view.state.readOnly) return false;
  view.dispatch(slashChoiceSpec(view.state, from, to, command));
  view.focus();
  view.state.facet(slashMenuFacet).onChoose?.(command);
  return true;
}

/** The completion source of the slash menu. */
export const slashMenuCompletion: CompletionSource = (
  context: CompletionContext,
): CompletionResult | null => {
  const menu = slashMenuAt(context.state, context.pos);
  if (menu === null) return null;
  const groups = [...new Set(menu.rows.map((row) => row.group))];
  return {
    from: menu.from,
    to: context.pos,
    filter: false,
    options: menu.rows.map(({ command, group }) => ({
      label: command.label,
      ...(command.hint === null ? {} : { detail: command.hint }),
      ...(group === null
        ? {}
        : { section: { name: group, rank: groups.indexOf(group) } }),
      type: 'text',
      apply: (view, _completion, from, to): void => {
        if (chooseSlashBlock(view, from, to, command)) command.after?.(view);
      },
    })),
  };
};
