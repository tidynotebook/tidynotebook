import assert from 'node:assert/strict';
import test from 'node:test';
import { outcome, pageVersion, serverVersion } from './platform-versions.mjs';

await test('the version of the live app comes from its document', () => {
  assert.equal(
    pageVersion(
      '<!doctype html>\n<html\n  lang="en"\n  data-version="0.39.0+f42ca30f"\n  data-commit="x"\n>',
    ),
    '0.39.0+f42ca30f',
  );
  assert.equal(pageVersion('<html lang="en"><p data-version="1">'), null);
});

await test('the version of the live MCP server comes from both answer forms', () => {
  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: {
      serverInfo: { version: '0.39.0+f42ca30f' },
    },
  });
  assert.equal(serverVersion(body), '0.39.0+f42ca30f');
  assert.equal(
    serverVersion(`event: message\ndata: ${body}\n\n`),
    '0.39.0+f42ca30f',
  );
});

await test('a place passes only with the expected number', async () => {
  /** @param {string | null} version */
  const of = (version) => outcome(() => version, '0.39.0', 'a hint');
  assert.deepEqual(await of('0.39.0+f42ca30f'), {
    text: '0.39.0+f42ca30f',
    same: true,
  });
  assert.deepEqual(await of('0.1.0'), { text: '0.1.0 (a hint)', same: false });
  for (const missing of [null, ''])
    assert.deepEqual(await of(missing), { text: 'no version', same: false });
  for (const other of ['development', 'unknown', '0.39.0, 0.38.40'])
    assert.equal((await of(other)).same, false, other);
});

await test('a place that does not answer shows the reason and does not pass', async () => {
  const cause = Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });
  const read = () => Promise.reject(new TypeError('fetch failed', { cause }));
  assert.deepEqual(await outcome(read, '0.39.0'), {
    text: 'not read: fetch failed (ECONNREFUSED)',
    same: false,
  });
});
