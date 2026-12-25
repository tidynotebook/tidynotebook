import assert from 'node:assert/strict';
import test from 'node:test';
import { imageInsert, imageMarkdown } from './image-place.ts';

/** The text after an image at `|`, with the next place as `|`. */
function added(marked: string): string {
  const offset = marked.indexOf('|');
  const text = marked.replace('|', '');
  const insert = imageInsert(text, offset === -1 ? null : offset, 'IMG');
  const written =
    text.slice(0, insert.offset) + insert.text + text.slice(insert.offset);
  const next = insert.offset + insert.end;
  return `${written.slice(0, next)}|${written.slice(next)}`;
}

await test('an image in plain text puts the caret in the line below', () => {
  for (const [before, after] of [
    ['|', 'IMG\n|'],
    ['words|', 'wordsIMG\n|'],
    ['words|\n\nmore', 'wordsIMG\n|\nmore'],
    ['words|\nmore', 'wordsIMG\n|\nmore'],
    ['words|\n', 'wordsIMG\n|'],
    ['one\n\n|\n\ntwo', 'one\n\nIMG\n|\ntwo'],
    ['|words', 'IMG\n|words'],
    ['# Title|', '# TitleIMG\n|'],
    ['\n|', '\nIMG\n|'],
  ] as const)
    assert.equal(added(before), after);
});

await test('an image gets no line break in a list, a table, a quote or a line', () => {
  for (const [before, after] of [
    ['- one|\n- two', '- oneIMG|\n- two'],
    ['- |', '- IMG|'],
    ['1. one|', '1. oneIMG|'],
    ['- [ ] one|', '- [ ] oneIMG|'],
    ['- one\n  more|', '- one\n  moreIMG|'],
    ['- one\n|\n- two', '- one\nIMG|\n- two'],
    ['> [!tip]\n> one|', '> [!tip]\n> oneIMG|'],
    ['one |two', 'one IMG|two'],
  ] as const)
    assert.equal(added(before), after);
  const table = '| a | b |\n| - | - |\n| c | d |';
  const { text } = imageInsert(table, table.indexOf('c') + 1, 'IMG');
  assert.equal(text, 'IMG');
});

await test('an image with no place goes to the end as a block of its own', () => {
  assert.equal(added('- one'), '- one\n\nIMG\n|');
  assert.equal(added(''), 'IMG\n|');
});

await test('the link of an image starts at the folder of the note', () => {
  const image = { name: 'a.png', path: 'attachments/1-a.png' };
  assert.equal(
    imageMarkdown('Plan.md', image),
    '![a.png](attachments/1-a.png)',
  );
  assert.equal(
    imageMarkdown('Work/Plan.md', image),
    '![a.png](../attachments/1-a.png)',
  );
});
