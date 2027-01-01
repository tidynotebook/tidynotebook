import assert from 'node:assert/strict';
import test from 'node:test';
import { pageVersion, serverVersion } from './platform-versions.mjs';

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
      serverInfo: { name: 'tidy notebook', version: '0.39.0+f42ca30f' },
    },
  });
  assert.equal(serverVersion(body), '0.39.0+f42ca30f');
  assert.equal(
    serverVersion(`event: message\ndata: ${body}\n\n`),
    '0.39.0+f42ca30f',
  );
});
