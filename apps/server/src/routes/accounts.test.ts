import assert from 'node:assert/strict';
import test from 'node:test';
import { secretDigest } from '../auth/publication-secrets.ts';
import { newApiKey } from './accounts.ts';

await test('a new key can only read when the request asks for it, and the store gets the digest of the secret', () => {
  const made = (body: object) => {
    const { keyId, ...key } = newApiKey({ name: 'Backup', ...body }, 'secret');
    assert.match(keyId, /^[0-9a-f-]{36}$/u);
    return key;
  };
  const key = {
    name: 'Backup',
    tokenDigest: secretDigest.digest('secret'),
    expiresInDays: 90,
    readOnly: false,
  };
  assert.deepEqual(made({}), key);
  assert.deepEqual(made({ readOnly: false }), key);
  assert.deepEqual(made({ readOnly: true, expiresInDays: 7 }), {
    ...key,
    expiresInDays: 7,
    readOnly: true,
  });
});
