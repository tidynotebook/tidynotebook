import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NoteToolRow } from './note-tool-row.tsx';

await test('the row above a note has its height with and without a message', () => {
  const empty = renderToStaticMarkup(createElement(NoteToolRow));
  const full = renderToStaticMarkup(createElement(NoteToolRow, null, 'Wait'));
  assert.match(empty, /class="h-compact-control coarse:h-touch-target"/);
  assert.equal(full.replace('Wait', ''), empty);
});
