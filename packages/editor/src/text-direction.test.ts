/** The direction of lines and cells, and notes that need none. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { Direction } from '@codemirror/view';
import { noteMarkdown, parsedWhole } from './language.ts';
import { isDirected } from './live-preview/cells.ts';
import { buildPreview } from './live-preview.ts';
import { beforeStart, rightToLeftLines } from './text-direction.ts';

const stateOf = (doc: string): EditorState =>
  parsedWhole(
    EditorState.create({ doc, extensions: [noteMarkdown({ headless: true })] }),
  );

/** The numbers of the lines that run from right to left. */
function linesOf(doc: string): readonly number[] {
  const state = stateOf(doc);
  return rightToLeftLines(state, [{ from: 0, to: doc.length }]).map(
    (start) => state.doc.lineAt(start).number,
  );
}

for (const [name, line] of [
  ['an Arabic paragraph', 'مرحبا world'],
  ['a Hebrew paragraph', 'שלום world'],
  ['a heading', '## عنوان'],
  ['a list item', '- خبز'],
  ['a checked box', '- [x] خبز'],
  ['a number', '12. خبز'],
  ['bold text', '**خبز** and more'],
  ['a link', '[خبز](https://example.com/page)'],
  ['an address before the text', '<https://example.com> خبز'],
  ['code before the text', '`npm` خبز'],
  ['an HTML tag before the text', '<b>خبز</b>'],
  ['a footnote', '[^note]: خبز'],
  ['digits before the text', '2026: خبز'],
] as const)
  await test(`${name} runs from right to left`, () => {
    assert.deepEqual(linesOf(line), [1]);
  });

for (const [name, doc] of [
  ['a line that starts in English', 'Bread is خبز'],
  ['a line with no letter', 'خبز\n\n2026-12-26\n\n---'.slice(3)],
  ['a code block', '```js\n// خبز\nخبز\n```'],
  ['front matter', '---\ntitle: x\nخبز: y\n---\n\nText'],
  ['a math block', '$$\nخبز\n$$'],
  ['the lines of a table', '| خبز | Qty |\n| --- | --- |\n| خبز | 2 |'],
] as const)
  await test(`${name} has no direction`, () => {
    assert.deepEqual(linesOf(doc), []);
  });

await test('each line of a paragraph and of a list has its own direction', () => {
  assert.deepEqual(linesOf('One\nخبز\n\n- خبز\n- Two\n  - خبز'), [2, 4, 6]);
});

await test('all lines of a quote take the direction of its first letter', () => {
  assert.deepEqual(
    linesOf('> [!NOTE]\n> خبز\n>\n> Two\n> > خبز\n\nThree'),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(linesOf('> One\n>\n> خبز'), []);
});

await test('only the marker that opens an alert is no text of its quote', () => {
  assert.deepEqual(linesOf('> 123\n>\n> [!NOTE]\n> خبز'), []);
  assert.deepEqual(linesOf('>\n> [!NOTE]\n> خبز'), [1, 2, 3]);
  assert.deepEqual(linesOf('> 123\n>\n> > [!NOTE]\n> > خبز'), [1, 2, 3, 4]);
});

await test('no line of a table or of code takes the direction of its quote', () => {
  const quote = '> خبز\n>\n';
  assert.deepEqual(
    linesOf(`${quote}> | Name | Qty |\n> | --- | --- |\n> | Milk | 2 |`),
    [1, 2],
  );
  assert.deepEqual(linesOf(`${quote}> \`\`\`js\n> a\n>\n> \`\`\``), [1, 2]);
  assert.deepEqual(
    linesOf('- | خبز | Qty |\n  | --- | --- |\n  | خبز | 2 |'),
    [],
  );
});

await test('a block keeps its direction when its first letter is out of view', () => {
  const quote = `> خبز\n${'> English words\n'.repeat(20)}`;
  const from = quote.indexOf('> English', 100);
  const to = from + 32;
  const linesFrom = (doc: string): number =>
    rightToLeftLines(stateOf(doc), [{ from, to }]).length;
  assert.equal(linesFrom(quote), 3);
  assert.equal(linesFrom(quote.replace('خبز', 'One')), 0);
  const line = `خبز ${'English words '.repeat(20)}`;
  assert.deepEqual(
    rightToLeftLines(stateOf(line), [{ from: 100, to: 200 }]),
    [0],
  );
});

/** The direction of each cell of a table, in the order of the text. */
function cellsOf(doc: string): readonly (string | null)[] {
  const { layout, directed } = buildPreview(
    stateOf(doc),
    [{ from: 0, to: doc.length }],
    { from: -1, to: -1 },
  );
  const found: (string | null)[] = [];
  for (const at = layout.iter(); at.value !== null; at.next()) {
    const style: unknown = at.value.spec.attributes?.style;
    if (style === undefined) continue;
    const direction: unknown = at.value.spec.attributes.dir;
    const isolate: unknown = at.value.spec.bidiIsolate;
    found.push(
      isDirected(at.value)
        ? `${direction === 'rtl' ? 'rtl' : ''}${isolate === Direction.RTL ? '<' : '>'}`
        : null,
    );
  }
  assert.equal(directed.size, found.filter((cell) => cell !== null).length);
  return found;
}

await test('a cell states its direction only beside text from right to left', () => {
  assert.deepEqual(
    cellsOf('| خبز | Qty |\n| --- | --- |\n| Milk | 2 |\n| Tea | شاي |'),
    ['rtl<', '>', null, null, '>', 'rtl<'],
  );
});

await test('a note with no such letter gets no direction at all', () => {
  const doc =
    '# Café\n\n- [ ] 日本語\n- Ελλάδα\n\n> Привет\n\n| a | b |\n| - | - |\n| 1 | 2 |';
  assert.deepEqual(linesOf(doc), []);
  assert.deepEqual(cellsOf(doc), [null, null, null, null]);
});

await test('a control stands before the side where the text starts', () => {
  const edge = { top: 0, bottom: 20, x: 300 };
  assert.equal(beforeStart({ ...edge, isRightToLeft: false }, 16), 284);
  assert.equal(beforeStart({ ...edge, isRightToLeft: true }, 16), 300);
});
