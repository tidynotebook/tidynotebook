import assert from 'node:assert/strict';
import test from 'node:test';
import { history, undo } from '@codemirror/commands';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { toggleInlineSpec, type InlineMarker } from './inline-toggle.ts';
import { linkSpec } from './keymaps.ts';
import { noteMarkdownExtensions, parsedWhole } from './language.ts';

/** A parsed state from text that marks its selection with « and ». */
function stateOf(source: string): EditorState {
  return parsedWhole(
    EditorState.create({
      doc: source.replace(/[«»]/g, ''),
      selection: {
        anchor: source.indexOf('«'),
        head: source.indexOf('»') - 1,
      },
      extensions: [noteMarkdownExtensions({ headless: true }), history()],
    }),
  );
}

function after(state: EditorState, spec: TransactionSpec): EditorState {
  return parsedWhole(state.update(spec).state);
}

function shown({ doc, selection }: EditorState): string {
  const { from, to } = selection.main;
  const text = doc.toString();
  return `${text.slice(0, from)}«${text.slice(from, to)}»${text.slice(to)}`;
}

const toggled = (source: string, marker: InlineMarker = '**'): string => {
  const state = stateOf(source);
  return shown(after(state, toggleInlineSpec(state, marker)));
};

const linked = (source: string): string => {
  const state = stateOf(source);
  return after(state, linkSpec(state)).doc.toString();
};

for (const [name, source, expected] of [
  ['two list items', '«- one\n- two»', '«- **one**\n- **two**»'],
  [
    'a done check box and an item',
    '«- [x] one\n- two»',
    '«- [x] **one**\n- **two**»',
  ],
  ['numbers', '«1. one\n2. two»', '«1. **one**\n2. **two**»'],
  [
    'a quote',
    '«> one\n> two\n>\n> three»',
    '«> **one\n> two**\n>\n> **three**»',
  ],
  [
    'a list below an item',
    '«- one\n  - two\n\n    more»',
    '«- **one**\n  - **two**\n\n    **more**»',
  ],
  ['a footnote', '«[^1]: one\n\ntwo»', '«[^1]: **one**\n\n**two**»'],
  ['two paragraphs', 'a «b\n\nc» d', 'a **«b**\n\n**c»** d'],
  ['empty lines', '«one\n\n\n  \ntwo\n\n»', '«**one**\n\n\n  \n**two**\n\n»'],
  ['an empty item', '«- one\n- \n- two»', '«- **one**\n- \n- **two**»'],
] as const)
  await test(`bold goes around the text of ${name}`, () => {
    const withMark = toggled(source);
    assert.equal(withMark, expected);
    assert.equal(toggled(withMark), source);
  });

for (const [name, source, expected] of [
  ['one list item', '«- one»', '- **«one»**'],
  ['one check box', '«- [ ] one»', '- [ ] **«one»**'],
  ['a heading', '«## Title»', '## **«Title»**'],
  ['a closed heading', '«# Title #»\n', '# **«Title»** #\n'],
  ['a heading with a line below', '«Title\n===»', '**«Title»**\n==='],
  ['one number', '«1. one»', '1. **«one»**'],
  ['one quoted line', '«> one»', '> **«one»**'],
  ['an alert', '«> [!NOTE]\n> text»', '> [!NOTE]\n> **«text»**'],
  ['a line and the next start', '«one\n\n»two', '**«one»**\n\ntwo'],
] as const)
  await test(`bold and its selection go around the text of ${name}`, () => {
    const withMark = toggled(source);
    assert.equal(withMark, expected);
    assert.equal(toggled(withMark), expected.replaceAll('**', ''));
  });

for (const marker of ['**', '*', '`', '~~', '=='] as const)
  await test(`${marker} goes around each block and away again`, () => {
    const source = '«# one\n\n- two words\n- [ ] three»';
    const expected = `«# ${marker}one${marker}\n\n- ${marker}two words${marker}\n- [ ] ${marker}three${marker}»`;
    assert.equal(toggled(source, marker), expected);
    assert.equal(toggled(expected, marker), source);
  });

await test('a selection of all text goes around code, tables and other source', () => {
  const kept =
    '```js\ncode\n```\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n![a](b.png)\n\n---';
  assert.equal(
    toggled(`«---\nkey: a\n---\n\none\n\n${kept}\n\ntwo»`),
    `«---\nkey: a\n---\n\n**one**\n\n${kept}\n\n**two**»`,
  );
});

await test('a selection of only code or blank lines does not change', () => {
  for (const source of [
    '«```js\ncode\n```»',
    'one«\n\n»two',
    '«- »one',
    '«---»\n',
  ])
    assert.equal(toggled(source), source);
});

await test('a piece of code gets the mark at its ends, as before', () => {
  assert.equal(toggled('```\na «b» c\n```'), '```\na **«b»** c\n```');
});

await test('a table cell works as before, and more cells get one pair each', () => {
  const rows = (row: string) => `| a | b |\n| - | - |\n${row}`;
  assert.equal(toggled(rows('| «1» | 2 |')), rows('| **«1»** | 2 |'));
  assert.equal(toggled(rows('| **«1»** | 2 |')), rows('| «1» | 2 |'));
  assert.equal(toggled(rows('| «1 | 2» |')), rows('| **«1** | **2»** |'));
});

await test('the mark goes to the blocks that do not have it', () => {
  assert.equal(
    toggled('«- **one**\n- two\n- __three__»'),
    '«- **one**\n- **two**\n- __three__»',
  );
  assert.equal(
    toggled('«- **one** and **more**\n- two»'),
    '«- **one and more**\n- **two**»',
  );
});

await test('a selection that starts or ends in bold text makes that text longer', () => {
  assert.equal(toggled('- a **b«c** d\n- two»'), '- a **b«c d**\n- **two»**');
  assert.equal(toggled('«one\n\na **b» c**'), '**«one**\n\n**a b» c**');
  assert.equal(toggled('- **a «b**\n- two»'), '- **a «b**\n- **two»**');
});

await test('a piece of bold text loses the mark, and the text beside it keeps it', () => {
  assert.equal(toggled('**a «b» c**'), '**a** «b» **c**');
  assert.equal(toggled('**«a» b**'), '«a» **b**');
  assert.equal(toggled('**a «b»**'), '**a** «b»');
  assert.equal(toggled('- **a «b**\n- **c»**'), '- **a** «b\n- c»');
  assert.equal(toggled('«- **one**\n- **tw»o**'), '«- one\n- tw»**o**');
});

await test('italic and bold on the same text stay apart', () => {
  assert.equal(toggled('«- **one**\n- two»', '*'), '«- ***one***\n- *two*»');
  assert.equal(toggled('«- ***one***\n- *two*»', '*'), '«- **one**\n- two»');
  assert.equal(toggled('«- ***one***\n- **two**»'), '«- *one*\n- two»');
});

await test('the spaces at both ends stay outside of the marks', () => {
  assert.equal(toggled('«one »two'), '**«one»** two');
  assert.equal(toggled('**«one** »two'), '«one» two');
  assert.equal(toggled('one« two»'), 'one **«two»**');
  assert.equal(toggled('**«one »**two'), '«one »two');
});

await test('text typed after the mark leaves no mark behind', () => {
  for (const [source, expected] of [
    ['«- one\n- two»', 'x«»'],
    ['a «b\n\nc» d', 'a **x«»** d'],
    ['- a «one\n- two»', '- a **x«»**'],
    ['- a «one\n- two\n\n»', '- a x«»'],
    ['«- one\n- tw»o', 'x«»o'],
  ] as const) {
    const start = stateOf(source);
    const marked = after(start, toggleInlineSpec(start, '**'));
    assert.equal(toggled(shown(marked)), source);
    assert.equal(shown(after(marked, marked.replaceSelection('x'))), expected);
  }
});

await test('one undo restores all blocks', () => {
  const start = stateOf('«- one\n- two»');
  let state = after(start, toggleInlineSpec(start, '**'));
  undo({ state, dispatch: (transaction) => (state = transaction.state) });
  assert.equal(state.doc.toString(), start.doc.toString());
});

await test('a link holds the text of one block only', () => {
  assert.equal(linked('«- one»'), '- [one]()');
  assert.equal(linked('«- [ ] the plan »\n'), '- [ ] [the plan]() \n');
  assert.equal(linked('«## Title»'), '## [Title]()');
  for (const source of ['- one\n- two', 'one\n\ntwo', '# a\n\n```\nb\n```'])
    assert.equal(linked(`«${source}»`), source);
});
