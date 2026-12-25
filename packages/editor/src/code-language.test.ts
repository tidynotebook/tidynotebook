import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import {
  blockAfter,
  codeLanguageChoice,
  codeLanguageSpec,
} from './code-language.ts';
import { noteMarkdown, parsedWhole } from './language.ts';

const stateOf = (doc: string): EditorState =>
  parsedWhole(
    EditorState.create({ doc, extensions: [noteMarkdown({ headless: true })] }),
  );

/** The note after a choice for its first code block, or null for no change. */
function chosen(doc: string, name: string | null): string | null {
  const state = stateOf(doc);
  const spec = codeLanguageSpec(state, doc.search(/```|~~~/), name);
  return spec === null ? null : state.update(spec).state.doc.toString();
}

await test('a language changes only the first word of the fence', () => {
  assert.equal(chosen('```\na\n```', 'python'), '```python\na\n```');
  assert.equal(chosen('```js\na\n```', 'python'), '```python\na\n```');
  assert.equal(
    chosen('A\n\n~~~~ js  title="b"\na\n~~~~', 'css'),
    'A\n\n~~~~ css  title="b"\na\n~~~~',
  );
  assert.equal(chosen('> ```js\n> a\n> ```', 'css'), '> ```css\n> a\n> ```');
  assert.equal(chosen('- ```\n  a\n  ```', 'css'), '- ```css\n  a\n  ```');
});

await test('plain text takes the language out and keeps the other words', () => {
  assert.equal(chosen('```js\na\n```', null), '```\na\n```');
  assert.equal(chosen('```js one\na\n```', null), '```text one\na\n```');
});

await test('the language of the block again changes nothing', () => {
  assert.equal(chosen('```js\na\n```', 'javascript'), null);
  assert.equal(chosen('```\na\n```', null), null);
});

await test('only the start of a fenced block has a language', () => {
  assert.equal(codeLanguageSpec(stateOf('Text'), 0, 'css'), null);
  assert.equal(codeLanguageSpec(stateOf('    code'), 4, 'css'), null);
  assert.equal(codeLanguageSpec(stateOf('```js\na\n```'), 6, 'css'), null);
});

await test('the menu marks the listed language, plain text or nothing', () => {
  const choice = (doc: string) => codeLanguageChoice(stateOf(doc), 0);
  assert.deepEqual(choice('```JS\na\n```'), {
    current: 'javascript',
    plain: false,
  });
  assert.deepEqual(choice('```\na\n```'), { current: null, plain: true });
  assert.deepEqual(choice('```cobol\na\n```'), { current: null, plain: false });
});

await test('the menu follows its block and stops when the block is gone', () => {
  const state = stateOf('A\n\n```js\na\n```');
  const before = state.changes({ from: 0, insert: 'New\n' });
  assert.equal(blockAfter(3, before), 7);
  assert.equal(blockAfter(3, state.changes({ from: 2, to: 8 })), null);
  assert.equal(blockAfter(null, before), null);
});
