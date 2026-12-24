import assert from 'node:assert/strict';
import test from 'node:test';
import { relatedNotice, relatedReason } from './related-words.ts';

const note = { fileId: 'a', path: 'a.md', tags: [], words: [], links: [] };

await test('a related note says what it shares', () => {
  assert.equal(
    relatedReason({
      ...note,
      tags: ['garden'],
      words: ['tomatoes', 'river', 'market', 'seeds'],
    }),
    'Shares #garden, tomatoes, river, market',
  );
  assert.equal(
    relatedReason({ ...note, links: ['Home/Plan.md'], words: ['seeds'] }),
    'Also links to Plan. Shares seeds',
  );
});

await test('an empty list says when a note can lack', () => {
  assert.equal(relatedNotice({ rows: 2, missing: 0 }), '');
  assert.equal(relatedNotice({ rows: 0, missing: 0 }), 'No related notes.');
  assert.match(relatedNotice({ rows: 0, missing: 1 }), /not on it yet/);
  assert.match(relatedNotice({ rows: 2, missing: 1 }), /not on this device/);
});
