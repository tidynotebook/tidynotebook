/**
 * The blocks that the slash menu writes and that no format action makes.
 *
 * A block is a few lines of Markdown with `‸` where the caret goes. It stands
 * on lines of its own with a blank line on each side, inside the list item or
 * the quote of the caret.
 */
import { startCompletion } from '@codemirror/autocomplete';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import { codeLanguages, type AlertTone } from '@tidynotebook/markdown';
import { propertiesCommand } from './front-matter.ts';
import { continuationOf } from './keymaps.ts';
import { parseListLine } from './list-line.ts';
import { insideLiteral } from './literal-context.ts';
import type { SlashCommand } from './slash-menu.ts';

const caretMark = '‸';

/** The change that writes the lines of one block at the caret. */
export function insertBlockSpec(
  state: EditorState,
  block: readonly string[],
): TransactionSpec | null {
  // A selection keeps its text, and the block goes after it.
  const at = state.selection.main.to;
  const line = state.doc.lineAt(at);
  if (insideLiteral(state, at)) return null;
  const item = parseListLine(line.text);
  // The text of an item starts after its bullet, and a task box is text. The
  // white space of the item stays, because a tab is as wide as its place.
  const lead =
    item === null
      ? continuationOf(line.text)
      : `${item.indent}${' '.repeat(item.bullet.length)}${item.gap}`;
  const blankLead = lead.trimEnd();
  const before = line.text.slice(lead.length, at - line.from).trimEnd();
  const after = line.text.slice(at - line.from);
  const rest = after.trim();
  const above = line.number > 1 ? state.doc.line(line.number - 1).text : '';
  const below =
    line.number < state.doc.lines ? state.doc.line(line.number + 1).text : null;

  // An empty line of a quote is blank only for a block in that quote.
  const blank = lead.includes('>') ? /^[\s>]*$/ : /^\s*$/;
  const joins = before === '' && item === null && !blank.test(above);
  const from = joins
    ? line.from
    : Math.min(at, line.from + lead.length + before.length);
  const opening =
    before !== ''
      ? `\n${blankLead}\n${lead}`
      : joins
        ? `${blankLead}\n${lead}`
        : '';
  const closing =
    rest !== ''
      ? `\n${blankLead}\n${lead}`
      : below === null
        ? `\n${blankLead}`
        : blank.test(below)
          ? ''
          : `\n${blankLead}`;
  const lines = block
    .map((text) => (text === '' ? blankLead : `${lead}${text}`))
    .join('\n')
    .slice(lead.length);
  const text = `${opening}${lines}${closing}`;
  const caret = text.indexOf(caretMark);
  // The text after the caret stays in place and is not written again, so it
  // keeps the edits that another device makes in it.
  const to = rest === '' ? line.to : line.to - after.trimStart().length;
  return {
    changes: { from, to, insert: text.replace(caretMark, '') },
    selection: { anchor: from + caret },
  };
}

/** The change that writes text at the caret inside a line. */
function insertInlineSpec(state: EditorState, text: string): TransactionSpec {
  const at = state.selection.main.to;
  return {
    changes: { from: at, insert: text.replace(caretMark, '') },
    selection: { anchor: at + text.indexOf(caretMark) },
  };
}

/**
 * The change that writes the next footnote: its number at the caret, and its
 * text after the last text of the note, where the caret goes. It removes
 * nothing, so a line that another device adds at the end stays a line.
 */
export function insertFootnoteSpec(state: EditorState): TransactionSpec {
  const text = state.doc.toString();
  const highest = [...text.matchAll(/\[\^(\d{1,6})\]/g)].reduce(
    (most, [, label]) => Math.max(most, Number(label)),
    0,
  );
  const label = `[^${String(highest + 1)}]`;
  const at = state.selection.main.to;
  const end = text.trimEnd().length;
  const last = state.doc.lineAt(end).text;
  const gap = /^\[\^[^\]]+\]:/.test(last) ? '\n' : '\n\n';
  const definition = `${end === 0 || end < at ? '\n\n' : gap}${label}: `;
  const place = Math.max(at, end);
  return {
    changes: [
      { from: at, insert: label },
      { from: place, insert: definition },
    ],
    selection: { anchor: place + label.length + definition.length },
  };
}

function block(
  id: string,
  label: string,
  keywords: string,
  lines: readonly string[],
  quiet = false,
): SlashCommand {
  return {
    id,
    label,
    keywords,
    hint: null,
    group: 'Insert',
    quiet,
    spec: (state) => insertBlockSpec(state, lines),
  };
}

function box(
  tone: AlertTone,
  label: string,
  keywords: string,
  quiet = false,
): SlashCommand {
  return block(
    `box-${tone}`,
    label,
    `callout alert admonition ${keywords}`,
    [`> [!${tone.toUpperCase()}]`, `> ${caretMark}`],
    quiet,
  );
}

/** The blocks that have no tool in the row, in the order of the menu. */
export const insertCommands: readonly SlashCommand[] = [
  {
    // A person has the address on the clipboard, so the caret waits for it. A
    // card with no title has the name of its site.
    ...block('video', 'Video', 'youtube vimeo movie film clip embed', [
      `![](${caretMark})`,
    ]),
    hint: 'YouTube, Vimeo',
  },
  block('code-block', 'Code block', 'fence program snippet', [
    '```',
    caretMark,
    '```',
  ]),
  box('note', 'Note box', 'info'),
  box('tip', 'Tip box', 'hint'),
  box('warning', 'Warning box', 'attention'),
  box('important', 'Important box', '', true),
  box('caution', 'Caution box', 'danger', true),
  block('formula', 'Formula', 'math equation latex katex', [
    '$$',
    caretMark,
    '$$',
  ]),
  {
    id: 'inline-formula',
    label: 'Inline formula',
    keywords: 'math equation latex katex',
    hint: null,
    group: 'Insert',
    quiet: true,
    inline: true,
    spec: (state) => insertInlineSpec(state, `$${caretMark}$`),
  },
  block('diagram', 'Diagram', 'mermaid chart graph flow', [
    '```mermaid',
    'graph LR',
    `  Idea --> Draft --> Done${caretMark}`,
    '```',
  ]),
  propertiesCommand,
  block('divider', 'Divider', 'line rule separator hr break', [
    // `- ---` is a line and no item, so a line in an empty item needs this mark.
    '___',
    '',
    caretMark,
  ]),
  {
    id: 'footnote',
    label: 'Footnote',
    keywords: 'reference source citation',
    hint: null,
    group: 'Insert',
    spec: insertFootnoteSpec,
  },
  {
    id: 'note-link',
    label: 'Link to a note',
    keywords: 'wiki page reference mention',
    hint: '[[',
    group: 'Insert',
    inline: true,
    spec: (state) => insertInlineSpec(state, `[[${caretMark}`),
    after: startCompletion,
  },
];

/** One code block for each language, which a person finds by its name. */
export const codeCommands: readonly SlashCommand[] = codeLanguages.map(
  (language) =>
    block(
      `code-${language.name}`,
      `${language.label} code`,
      ['block', language.name, ...language.aliases].join(' '),
      [`\`\`\`${language.name}`, caretMark, '```'],
      true,
    ),
);
