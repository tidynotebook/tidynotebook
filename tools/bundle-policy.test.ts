import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  firstScreenBudgetBytes,
  firstScreenCeilingBytes,
  firstScreenGzipBytes,
  withinFirstScreenBudget,
} from './performance/bundle-policy.ts';
await test('the budget keeps 561 bytes of room over the normalized main build', () => {
  // Main measured 304591 bytes once the hash names were one constant.
  assert.equal(firstScreenBudgetBytes, 305_152);
  assert.equal(firstScreenBudgetBytes - 304_591, 561);
  assert.ok(firstScreenBudgetBytes < 321_024);
  assert.equal(firstScreenCeilingBytes, Math.floor(0.62 * 1024 * 1024));
});
await test('the limit accepts its boundary and refuses larger or invalid samples', () => {
  assert.equal(withinFirstScreenBudget(firstScreenBudgetBytes), true);
  for (const sample of [firstScreenBudgetBytes + 1, NaN, Infinity, -1])
    assert.equal(withinFirstScreenBudget(sample), false);
});
await test('two builds that differ only in hash names measure the same', () => {
  const build = (hashes: readonly string[]): Uint8Array =>
    Buffer.from(
      hashes
        .map(
          (hash, index) =>
            `const m${String(index)}=()=>import("./chunk${String(index)}-${hash}.js");` +
            `const s${String(index)}="assets/style${String(index)}-${hash}.css";`,
        )
        .join(''),
    );
  const first = build(['DFcm-144', 'B5L4WOjy', 'Dhnxuo3_', 'a1b2c3d4']);
  const second = build(['CLW0k20N', 'DwuoZtxw', 'DiSxrPLx', 'Zz9_-Yx8']);
  // Raw gzip differs, so the constant is what makes the two equal.
  assert.notEqual(
    gzipSync(first, { level: 9 }).byteLength,
    gzipSync(second, { level: 9 }).byteLength,
  );
  assert.equal(firstScreenGzipBytes(first), firstScreenGzipBytes(second));
});
await test('a change of code still changes the measurement', () => {
  const before = Buffer.from('const a=()=>import("./x-DFcm-144.js");');
  const after = Buffer.from(
    'const a=()=>import("./x-CLW0k20N.js");const b="Sign-ups are paused.";',
  );
  assert.ok(firstScreenGzipBytes(after) > firstScreenGzipBytes(before));
});
