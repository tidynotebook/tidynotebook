import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorSelection, EditorState } from '@codemirror/state';
import { noteMarkdown, parsedWhole } from './language.ts';
import { taskLines } from './task-lines.ts';

function linesOf(doc: string, from: string, to = ''): readonly string[] {
  const start = doc.indexOf(from);
  const end = to === '' ? start : doc.indexOf(to) + to.length;
  const state = parsedWhole(
    EditorState.create({
      doc,
      selection: EditorSelection.single(start, end),
      extensions: [noteMarkdown()],
    }),
  );
  return taskLines(state).map(({ text }) => text);
}

await test('the line at the cursor gives its words without Markdown marks', () => {
  for (const [line, text] of [
    ['Call Bo', 'Call Bo'],
    ['- [ ] Call Bo tomorrow', 'Call Bo tomorrow'],
    ['  * Call **Bo** about `x`', 'Call Bo about x'],
    ['12. Call [Bo](https://example.com)', 'Call Bo'],
    ['> - [ ] Call Bo', 'Call Bo'],
    ['## Call Bo', 'Call Bo'],
    ['Call [[Bo]]', 'Call Bo'],
    ['Call ==Bo==', 'Call Bo'],
    ['-5 degrees', '-5 degrees'],
  ] as const)
    assert.deepEqual(linesOf(`Before\n\n${line}\n\nAfter`, line), [text], line);
});

await test('a line without open text gives no task', () => {
  for (const line of ['- [ ] ', '- [x] Call Bo', '---', '- '])
    assert.deepEqual(linesOf(`Before\n\n${line}\n`, line), [], line);
});

await test('selected words in one line are the text', () => {
  const doc = '- [ ] Ask Bo to call the bank';
  assert.deepEqual(linesOf(doc, 'call', 'bank'), ['call the bank']);
  assert.deepEqual(linesOf(doc, '- [ ]', 'Bo'), ['Ask Bo']);
});

await test('selected lines give their open check boxes, or else their items', () => {
  const doc = '# Plan\n\nNotes\n\n- [ ] One\n- [x] Two\n- [ ] Three\n\nEnd\n';
  assert.deepEqual(linesOf(doc, '# Plan', 'End'), ['One', 'Three']);
  assert.deepEqual(linesOf(doc, '- [ ] One', '- [x] Two\n'), ['One']);
  assert.deepEqual(linesOf('# Plan\n\n- One\n- Two\n', '# Plan', 'Two'), [
    'One',
    'Two',
  ]);
  assert.deepEqual(linesOf('One\n\nTwo\n', 'One', 'Two'), ['One', 'Two']);
});

await test('a completed check box between the items hides none of them', () => {
  assert.deepEqual(linesOf('- One\n- [x] Two\n- Three\n', '- One', 'Three'), [
    'One',
    'Three',
  ]);
});

await test('a bar outside a table keeps its text', () => {
  assert.deepEqual(linesOf('Run `a \\| b`\n', 'Run'), ['Run a \\| b']);
});

await test('a table row gives the words of its cells, and the header nothing', () => {
  const doc =
    'Plan\n\n| What | When |\n| --- | --- |\n| Call **Bo** | Friday |\n| Pay \\| rent | |\n';
  assert.deepEqual(linesOf(doc, 'Call'), ['Call Bo Friday']);
  assert.deepEqual(linesOf(doc, 'What'), []);
  assert.deepEqual(linesOf(doc, 'What', 'rent'), [
    'Call Bo Friday',
    'Pay | rent',
  ]);
  assert.deepEqual(linesOf(doc, 'Friday', 'Friday'), ['Friday']);
});
