import assert from 'node:assert/strict';
import test from 'node:test';
import { headingLinkPosition, headingLinks } from './heading-link.ts';

const first = { level: 2, text: 'Équipe Notes', from: 12, to: 28 };
const second = { ...first, from: 80, to: 96 };

await test('heading links distinguish headings with the same text', () => {
  const headings = [first, second];
  const fragments = headingLinks(headings).map((entry) => entry.fragment);
  assert.notEqual(fragments[0], fragments[1]);
  assert.deepEqual(
    fragments.map((fragment) => headingLinkPosition(fragment, headings)),
    [12, 80],
  );
  assert.ok(
    fragments.every((fragment) => /^#heading-[a-z0-9-]+$/.test(fragment)),
  );
});

await test('heading links survive changes in case, spacing and punctuation', () => {
  const links = headingLinks([first]);
  const fragment = links[0]?.fragment ?? '';
  const moved = { ...first, text: 'ÉQUIPE   Notes!', from: 55, to: 73 };
  assert.equal(headingLinkPosition(fragment, [moved]), 55);
  assert.equal(headingLinkPosition(fragment, [{ ...moved, text: 'Other' }]), 0);
  assert.equal(headingLinkPosition(fragment, []), 0);
  assert.equal(headingLinkPosition('#another-fragment', [moved]), null);
});
