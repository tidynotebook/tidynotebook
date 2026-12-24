import assert from 'node:assert/strict';
import test from 'node:test';
import { holdsTag } from './find-tags.ts';

const files = (...texts: string[]) => texts.map((text) => ({ text }));

await test('one note with a tag is enough', async () => {
  assert.equal(await holdsTag(files('# Plan', 'a #plan'), () => false), true);
  assert.equal(
    await holdsTag(files('---\ntags: [plan]\n---\n'), () => false),
    true,
  );
});

await test('a heading, code and an address are no tag', async () => {
  assert.equal(
    await holdsTag(
      files('# Plan', '`#plan`', 'https://example.com/#plan'),
      () => false,
    ),
    false,
  );
});
