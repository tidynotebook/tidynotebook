import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import {
  applyDocumentUpdate,
  loadDocument,
  noteTextRoot,
  replaceDocumentText,
  startDocument,
} from './document.ts';
import { textChanges, type TextChange } from './text-changes.ts';

/** A source of numbers from 0 up to `below` that gives the same row each run. */
function numbersFrom(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}

const words = 'note plan server table index merge device sync line store'.split(
  ' ',
);

/** Lines of words, about `length` characters long. */
function prose(length: number, next: (below: number) => number): string {
  let text = '';
  while (text.length < length) {
    const count = 4 + next(16);
    for (let index = 0; index < count; index += 1)
      text += `${words[next(words.length)] ?? ''} `;
    text += next(4) === 0 ? '.\n\n' : '.\n';
  }
  return text;
}

/** The text after the changes, which must be in order and apart. */
function changed(before: string, changes: readonly TextChange[]): string {
  let text = '';
  let at = 0;
  for (const change of changes) {
    assert.ok(change.offset >= at);
    text += before.slice(at, change.offset) + change.text;
    at = change.offset + change.length;
  }
  return text + before.slice(at);
}

/** The text of a note after a rewrite joins an insertion made elsewhere. */
function joinedText(
  before: string,
  after: string,
  offset: number,
  inserted: string,
): string {
  const base = startDocument(before);
  const other = loadDocument(base);
  other.getText(noteTextRoot).insert(offset, inserted);
  const rewritten = replaceDocumentText(base, after);
  assert.ok(rewritten.ok);
  assert.equal(rewritten.value.text, after);
  const joined = applyDocumentUpdate(
    rewritten.value.document,
    Y.encodeStateAsUpdate(other, Y.encodeStateVector(loadDocument(base))),
  );
  assert.ok(joined.ok);
  return joined.value.text;
}

await test('the changes give the exact new text', () => {
  const next = numbersFrom(7);
  const pieces = ['a', 'b', ' ', '\n', '\r\n', 'é', '\u{1F600}', '\u{1F601}'];
  const random = (most: number): string =>
    Array.from(
      { length: next(most) },
      () => pieces[next(pieces.length)] ?? '',
    ).join('');
  for (let round = 0; round < 2_012; round += 1) {
    // The last rounds are past the limit of the exact comparison.
    const most = round < 2_000 ? 60 : 8_000;
    const before = random(most);
    const after = random(most);
    const changes = textChanges(before, after);
    assert.equal(changed(before, changes), after);
    for (const change of changes) assert.ok(change.text.isWellFormed());
  }
});

await test('a large rewrite is exact and has a bounded cost', () => {
  const next = numbersFrom(11);
  for (const length of [20_000, 1_000_000]) {
    const before = prose(length, next);
    for (const after of [
      prose(length, next),
      before.split('\n').toSorted().join('\n'),
      before.replaceAll('\n', ' '),
      'ab'.repeat(length / 2),
    ]) {
      const started = performance.now();
      const changes = textChanges(before, after);
      assert.ok(performance.now() - started < 5_000);
      assert.equal(changed(before, changes), after);
    }
  }
});

await test('a large note of short lines has a bounded number of changes', () => {
  const next = numbersFrom(23);
  const letter = (): string => String.fromCharCode(97 + next(26));
  const kinds = [
    () => `${letter()}\n`,
    () => `abc${letter()}${letter()}fghi\n`,
    () => `| ${letter()} | \u{1F600} | ${letter()} |\r\n`,
  ];
  for (const kind of kinds) {
    const make = (): string => {
      let text = '';
      while (text.length < 1_000_000) text += kind();
      return text;
    };
    const before = make();
    const after = make();
    const changes = textChanges(before, after);
    assert.ok(changes.length <= 2_000);
    assert.equal(changed(before, changes), after);
    for (const change of changes) assert.ok(change.text.isWellFormed());
    const document = startDocument(before);
    const started = performance.now();
    const written = replaceDocumentText(document, after);
    assert.ok(performance.now() - started < 10_000);
    assert.ok(written.ok);
    assert.equal(written.value.text, after);
    assert.ok(written.value.document.byteLength < 2 * document.byteLength);
  }
});

await test('a large rewrite keeps the lines that did not change', () => {
  const next = numbersFrom(13);
  const kept = '- [ ] Call the bank ^task\n';
  const before = prose(20_000, next) + kept + prose(20_000, next);
  const after = prose(20_000, next) + kept + prose(20_000, next);
  const offset = before.indexOf('bank');
  assert.ok(
    joinedText(before, after, offset, 'new ').includes(
      '- [ ] Call the new bank ^task\n',
    ),
  );
});

await test('an insertion made elsewhere keeps its place in a line that changed', () => {
  const next = numbersFrom(17);
  const before = prose(20_000, next);
  const listed = before.replaceAll(/^/gm, '- ');
  const offset = before.indexOf(' ', 10_000) + 1;
  const line = before.slice(
    before.lastIndexOf('\n', offset) + 1,
    before.indexOf('\n', offset),
  );
  const at = offset - before.lastIndexOf('\n', offset) - 1;
  const expected = `\n- ${line.slice(0, at)}elsewhere ${line.slice(at)}\n`;
  // The count of the lines stays, and then it changes too.
  for (const after of [listed, `# Title\n${listed}`])
    assert.ok(
      joinedText(before, after, offset, 'elsewhere ').includes(expected),
    );
});

await test('an insertion made elsewhere stays when all of the text is replaced', () => {
  const next = numbersFrom(19);
  const before = prose(200_000, next);
  const after = 'x'.repeat(200_000);
  const joined = joinedText(before, after, 100_000, 'elsewhere');
  assert.equal(joined.replace('elsewhere', ''), after);
});
