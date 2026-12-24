import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import {
  codeCommands,
  insertBlockSpec,
  insertCommands,
  insertFootnoteSpec,
} from './insert-block.ts';
import type { TransactionSpec } from '@codemirror/state';

function stateOf(text: string): EditorState {
  return EditorState.create({
    doc: text.replace('‸', ''),
    selection: { anchor: text.indexOf('‸') },
  });
}

function applied(
  text: string,
  spec: (state: EditorState) => TransactionSpec | null,
): string {
  const start = stateOf(text);
  const change = spec(start);
  assert.notEqual(change, null);
  const { doc, selection } = start.update(change ?? {}).state;
  const at = selection.main.head;
  return `${doc.sliceString(0, at)}‸${doc.sliceString(at)}`;
}

const code = ['```', '‸', '```'];

await test('a block stands on lines of its own', () => {
  for (const [text, expected] of [
    ['‸', '```\n‸\n```\n'],
    ['Text\n‸', 'Text\n\n```\n‸\n```\n'],
    ['Text\n\n‸\n\nMore', 'Text\n\n```\n‸\n```\n\nMore'],
    ['Text\n\n‸\nMore', 'Text\n\n```\n‸\n```\n\nMore'],
    ['Before ‸ after', 'Before\n\n```\n‸\n```\n\nafter'],
  ] as const)
    assert.equal(
      applied(text, (state) => insertBlockSpec(state, code)),
      expected,
      text,
    );
});

await test('a block stays in the list item or the quote of the caret', () => {
  for (const [text, expected] of [
    ['- ‸\n- b', '- ```\n  ‸\n  ```\n\n- b'],
    ['- [ ] a ‸', '- [ ] a\n\n  ```\n  ‸\n  ```\n'],
    ['- [ ] ‸', '- [ ]\n\n  ```\n  ‸\n  ```\n'],
    ['> a\n> ‸', '> a\n>\n> ```\n> ‸\n> ```\n>'],
  ] as const)
    assert.equal(
      applied(text, (state) => insertBlockSpec(state, code)),
      expected,
      text,
    );
});

await test('a block is not written inside a code block', () => {
  assert.equal(insertBlockSpec(stateOf('```\n‸\n```'), code), null);
});

await test('a footnote takes the next number and writes at the end', () => {
  assert.equal(applied('A‸ b.\n', insertFootnoteSpec), 'A[^1] b.\n\n[^1]: ‸');
  assert.equal(
    applied('A[^4] b‸.\n\n[^4]: Source\n', insertFootnoteSpec),
    'A[^4] b[^5].\n\n[^4]: Source\n[^5]: ‸',
  );
  assert.equal(applied('A‸', insertFootnoteSpec), 'A[^1]\n\n[^1]: ‸');
});

await test('each row has its own id and writes a caret', () => {
  const commands = [...insertCommands, ...codeCommands];
  assert.equal(new Set(commands.map(({ id }) => id)).size, commands.length);
  for (const { spec } of commands) {
    const { selection } = stateOf('Text\n\n‸').update(
      spec?.(stateOf('Text\n\n‸')) ?? {},
    ).state;
    assert.ok(selection.main.head > 6);
  }
});
