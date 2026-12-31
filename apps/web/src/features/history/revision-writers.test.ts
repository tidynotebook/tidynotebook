import assert from 'node:assert/strict';
import test from 'node:test';
import type { HistoryRevisionItem } from '@tidynotebook/api-client';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RevisionWriters } from './revision-writers.tsx';

const base: HistoryRevisionItem = {
  revisionId: 'one',
  fileId: 'file',
  path: 'Note.md',
  deleted: false,
  parents: [],
  digest: 'digest',
  size: 1,
  actorAccountId: 'a',
  clientTime: '2026-12-31T10:00:00Z',
  serverTime: '2026-12-31T10:00:00Z',
  message: null,
  isCheckpoint: false,
  checkpointName: null,
  restoredFrom: null,
  text: null,
  objectId: null,
  merged: false,
};
const person = {
  accountId: 'a',
  displayName: 'Owner',
  colorSlot: 0,
  formerMember: false,
};

function read(revision: Partial<HistoryRevisionItem>): string {
  return renderToStaticMarkup(
    createElement(RevisionWriters, {
      reading: 'First version',
      revision: { ...base, ...revision },
      expanded: false,
    }),
  );
}

await test('a separator ends a part, so no line starts with it', () => {
  const both = read({ contributors: [person], app: { name: 'Reader' } });
  assert.match(
    both,
    /^<span[^>]*>First version<span[^>]*>\u00a0·<\/span><\/span>/,
  );
  assert.equal(both.split('·').length, 3);
  assert.doesNotMatch(both, /<\/span><span aria-hidden="true">·/);
});

await test('the last of many people keeps the separator before the app', () => {
  const people = ['Ada', 'Ben', 'Cy'].map((displayName) => ({
    ...person,
    accountId: displayName,
    displayName,
  }));
  const written = read({ contributors: people, app: { name: 'Reader' } });
  assert.match(
    written,
    /Cy<\/span><span aria-hidden="true">\u00a0·<\/span><\/span>/,
  );
  assert.equal(written.split('·').length, 3);
});

await test('a version with no writer has no separator', () => {
  assert.doesNotMatch(read({}), /·/);
});

await test('a version of the server says that it updated links', () => {
  assert.match(read({ contributors: [] }), /·.*Links updated/);
});
