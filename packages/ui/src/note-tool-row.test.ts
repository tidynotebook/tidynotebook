import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NoteSourceText, NoteToolRow } from './note-tool-row.tsx';

await test('the row above a note has its height with and without a message', () => {
  const empty = renderToStaticMarkup(createElement(NoteToolRow));
  const full = renderToStaticMarkup(createElement(NoteToolRow, null, 'Wait'));
  assert.match(empty, /class="h-compact-control coarse:h-touch-target"/);
  assert.equal(full.replace('Wait', ''), empty);
});

await test('the saved text keeps each character and gives a heading its size', () => {
  const source =
    'Start\n# One <b>\n\n### Three\ntext # no heading\n#tag\n## Two';
  const markup = renderToStaticMarkup(
    createElement(NoteSourceText, { children: source }),
  );
  assert.equal(
    markup.replace(/<[^>]*>/g, '').replace('&lt;b&gt;', '<b>'),
    source,
  );
  assert.deepEqual(
    [...markup.matchAll(/text-note-h(\d)">([^<\n]*)/g)].map((found) => [
      found[1],
      found[2],
    ]),
    [
      ['1', '# One &lt;b&gt;'],
      ['3', '### Three'],
      ['2', '## Two'],
    ],
  );
});
