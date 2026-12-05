import assert from 'node:assert/strict';
import test from 'node:test';
import { priceUsd, storagePressure } from './hosted-plan.ts';

await test('prices display dollars from the catalog amount in cents', () => {
  assert.equal(priceUsd(1000), '$10');
  assert.equal(priceUsd(550), '$5.50');
});

await test('the storage notice has one threshold and stops at the limit', () => {
  const limitBytes = 250_000_000;
  assert.equal(
    storagePressure({ limitBytes, usedBytes: 199_999_999 }),
    'below',
  );
  assert.equal(storagePressure({ limitBytes, usedBytes: 200_000_000 }), 'near');
  assert.equal(storagePressure({ limitBytes, usedBytes: 249_999_999 }), 'near');
  assert.equal(storagePressure({ limitBytes, usedBytes: 250_000_000 }), 'full');
  assert.equal(storagePressure({ limitBytes: 0, usedBytes: 0 }), 'below');
});
