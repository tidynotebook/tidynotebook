import assert from 'node:assert/strict';
import test from 'node:test';
import { extractTags } from '@tidynotebook/markdown';
import { tagList } from '@tidynotebook/sync';
import { findTag } from './find-tag.ts';
import { tagAddress, tagTextOfHash } from './tags.ts';

await test('the address of each tag in the list opens that tag', () => {
  const tags = tagList(
    [
      '#2024/q1 #a-/b #fff/x #Area/Topic #\u6771\u4eac/\u99c5 #caf\u00e9',
      '---\ntags: [fff, ffcc, foo-, 100%]\n---\n',
    ].map((text, at) => ({ fileId: String(at), tags: extractTags(text) })),
  );
  const keys = tags.map(({ key }) => key);
  for (const key of ['2024', '2024/q1', 'a-', 'fff', 'fff/x', 'ffcc', 'foo-'])
    assert.ok(keys.includes(key), key);
  for (const tag of tags) {
    const address = tagAddress('w1', tag.key);
    const text = tagTextOfHash(address.slice(address.indexOf('#')));
    assert.equal(findTag(tags, text ?? ''), tag, tag.key);
  }
});

await test('an address in another case opens the same tag', () => {
  const tags = tagList([{ fileId: 'a', tags: extractTags('#Area') }]);
  assert.equal(findTag(tags, 'AREA'), tags[0]);
  assert.equal(findTag(tags, 'other'), undefined);
});
