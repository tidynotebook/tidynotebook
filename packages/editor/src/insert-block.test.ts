import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import {
  encodeDocumentDelta,
  openDocumentSession,
  startDocument,
} from '@tidynotebook/note-document';
import { editorBinding } from '@tidynotebook/note-document/editor-bridge';
import {
  codeCommands,
  insertBlockSpec,
  insertCommands,
  insertFootnoteSpec,
} from './insert-block.ts';
import type { TransactionSpec } from '@codemirror/state';
import { noteMarkdown, parsedWhole } from './language.ts';
import { slashChoiceSpec } from './slash-menu.ts';
import { tableSpec } from './table-insert.ts';

function stateOf(text: string): EditorState {
  return parsedWhole(
    EditorState.create({
      doc: text.replace('‸', ''),
      selection: { anchor: text.indexOf('‸') },
      extensions: [noteMarkdown()],
    }),
  );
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
    ['- a\n\t- b ‸', '- a\n\t- b\n\n\t  ```\n\t  ‸\n\t  ```\n'],
    ['-\ta ‸', '-\ta\n\n \t```\n \t‸\n \t```\n'],
    ['> a\n>\n‸', '> a\n>\n\n```\n‸\n```\n'],
    ['‸\n>\n> a', '```\n‸\n```\n\n>\n> a'],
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

await test('a block goes after a code block of a list', () => {
  const list = '- a\n\n  ```\n  b\n  ```\n\n';
  assert.equal(
    applied(`${list}‸`, (state) => insertBlockSpec(state, code)),
    `${list}\`\`\`\n‸\n\`\`\`\n`,
  );
});

await test('a table is written everywhere but in code and math blocks', () => {
  for (const text of ['```\n‸\n```', 'a\n\n```\nb\n‸', 'a\n\n$$\nx\n‸'])
    assert.equal(tableSpec(stateOf(text)), null, text);
  for (const text of [
    'See [a l‸ink](https://a.example)',
    'Some `co‸de` here',
    '- a\n\n  ```\n  b\n  ```\n\n‸',
    '```\na\n```\n‸',
  ])
    assert.notEqual(tableSpec(stateOf(text)), null, text);
});

await test('a divider keeps the empty item of the caret', () => {
  const divider = insertCommands.find(({ id }) => id === 'divider');
  assert.equal(
    applied('- ‸', (state) => divider?.spec?.(state) ?? null),
    '- ___\n\n  ‸\n',
  );
});

/**
 * The text after one choice of the slash menu on this device and one insertion
 * of another device, which did not see each other.
 */
function withOtherDevice(
  text: string,
  id: string,
  other: { readonly before: string; readonly insert: string },
): string {
  const state = stateOf(text);
  const doc = state.doc.toString();
  const here = openDocumentSession(startDocument(doc));
  const there = openDocumentSession(here.encode());
  const at = other.before === '' ? doc.length : doc.indexOf(other.before);
  editorBinding(there).text.insert(at, other.insert);
  const command = [...insertCommands, ...codeCommands].find(
    (candidate) => candidate.id === id,
  );
  assert.ok(command !== undefined);
  const caret = state.selection.main.head;
  const { changes } = state.update(
    slashChoiceSpec(state, doc.lastIndexOf('/', caret), caret, command),
  );
  let shift = 0;
  changes.iterChanges((from, to, _newFrom, _newTo, insert) => {
    const written = editorBinding(here).text;
    written.delete(from + shift, to - from);
    written.insert(from + shift, insert.toString());
    shift += insert.length - (to - from);
  });
  const merged = here.applyRemote(
    encodeDocumentDelta(there.encode(), here.stateVector()),
  );
  assert.equal(merged.ok, true);
  const result = here.text();
  here.destroy();
  there.destroy();
  return result;
}

await test('a block keeps the edit of another device in the text after it', () => {
  assert.equal(
    withOtherDevice('Before /co‸ after it', 'code-block', {
      before: 'it',
      insert: 'all of ',
    }),
    'Before\n\n```\n\n```\n\nafter all of it',
  );
});

await test('a footnote keeps the line that another device adds at the end', () => {
  assert.equal(
    withOtherDevice('A /foo‸ b.\n', 'footnote', {
      before: '',
      insert: 'New line\n',
    }),
    'A [^1] b.\n\n[^1]: \nNew line\n',
  );
});

await test('a footnote takes the next number and writes at the end', () => {
  assert.equal(applied('A‸ b.\n', insertFootnoteSpec), 'A[^1] b.\n\n[^1]: ‸\n');
  assert.equal(
    applied('A[^4] b‸.\n\n[^4]: Source\n', insertFootnoteSpec),
    'A[^4] b[^5].\n\n[^4]: Source\n[^5]: ‸\n',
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

await test('a video stands on its own line, and the caret waits for the address', () => {
  const video = insertCommands.find(({ id }) => id === 'video');
  assert.ok(video?.spec);
  for (const [text, expected] of [
    ['‸', '![](‸)\n'],
    ['Text ‸', 'Text\n\n![](‸)\n'],
    ['- ‸\n- b', '- ![](‸)\n\n- b'],
  ] as const)
    assert.equal(applied(text, video.spec), expected, text);
});
