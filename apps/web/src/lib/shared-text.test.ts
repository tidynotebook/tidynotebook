import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeTextFile,
  nameOfFile,
  sharedMarkdown,
  sharedName,
  storableName,
} from './shared-text.ts';

const none = { title: '', text: '', url: '' };
const page = 'https://www.example.com/a?b=1';

await test('a shared page becomes one link with its title', () => {
  const link = `[A page](${page})`;
  assert.equal(sharedMarkdown({ title: 'A page', text: '', url: page }), link);
  // Android apps put the address into the text.
  assert.equal(
    sharedMarkdown({ title: 'A page', text: `${page}\n`, url: '' }),
    link,
  );
  assert.equal(sharedMarkdown({ ...none, text: page }), page);
});

await test('shared words keep every character, and the address comes once', () => {
  assert.equal(
    sharedMarkdown({ title: 'T', text: 'one\r\ntwo', url: '' }),
    'one\ntwo',
  );
  assert.equal(
    sharedMarkdown({ title: 'T', text: 'words', url: page }),
    `words\n\n[T](${page})`,
  );
  const holds = `words ${page}`;
  assert.equal(sharedMarkdown({ title: 'T', text: holds, url: page }), holds);
});

await test('a title and an address cannot end their link', () => {
  assert.equal(
    sharedMarkdown({ title: 'a', text: '', url: 'https://a.example/b_(c)' }),
    '[a](<https://a.example/b_(c)>)',
  );
  assert.equal(
    sharedMarkdown({ title: 'a](x) [b', text: '', url: page }),
    `[a\\](x) \\[b](${page})`,
  );
});

await test('a name comes from the title, the first line, or the site', () => {
  assert.equal(sharedName({ title: ' A/B\n', text: 'x', url: '' }), 'A-B');
  assert.equal(sharedName({ ...none, text: '\n## Plan\nmore' }), 'Plan');
  assert.equal(sharedName({ ...none, text: page }), 'example.com');
  assert.equal(sharedName({ ...none, url: page }), 'example.com');
  assert.equal(sharedName(none), 'Shared note');
});

await test('a name is always one that the workspace stores', () => {
  assert.equal(storableName('..'), null);
  assert.equal(storableName('\u0000 '), null);
  assert.equal(storableName('../../etc'), '..-..-etc');
  assert.ok((storableName('word '.repeat(40)) ?? '').length <= 60);
});

await test('a text file gives its name and its text in each common encoding', () => {
  assert.equal(nameOfFile('My plan.markdown'), 'My plan');
  assert.equal(nameOfFile('.txt'), 'Shared note');
  const bytes = (...values: number[]) => new Uint8Array(values).buffer;
  assert.equal(
    decodeTextFile(bytes(0xef, 0xbb, 0xbf, 0x61, 0x0d, 0x0a)),
    'a\n',
  );
  assert.equal(decodeTextFile(bytes(0x63, 0xe9)), 'c\u00e9');
  assert.equal(decodeTextFile(bytes(0xff, 0xfe, 0xe9, 0x00)), '\u00e9');
});
