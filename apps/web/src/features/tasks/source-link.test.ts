import assert from 'node:assert/strict';
import test from 'node:test';
import { sourceAddress, sourceHost } from './source-link.ts';

await test('a source link opens only a web address', () => {
  assert.equal(
    sourceAddress(' https://github.com/a/b ')?.href,
    'https://github.com/a/b',
  );
  assert.equal(sourceAddress('http://example.com')?.hostname, 'example.com');
  assert.equal(sourceAddress('javascript:alert(1)'), null);
  assert.equal(sourceAddress('mailto:me@example.com'), null);
  assert.equal(sourceAddress('not a link'), null);
  assert.equal(sourceAddress(''), null);
  assert.equal(sourceAddress(null), null);
});

await test('the source host leaves out www', () => {
  for (const [link, host] of [
    ['https://www.example.com/x', 'example.com'],
    ['https://mail.google.com/', 'mail.google.com'],
  ] as const) {
    const address = sourceAddress(link);
    assert.ok(address);
    assert.equal(sourceHost(address), host);
  }
});
