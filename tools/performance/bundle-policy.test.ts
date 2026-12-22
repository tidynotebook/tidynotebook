import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';
import {
  firstScreenBudgetBytes,
  firstScreenCeilingBytes,
  firstScreenGzipBytes,
  withinFirstScreenBudget,
} from './bundle-policy.ts';

await test('the budget has no room for the note document engine', () => {
  const measuredBytes = 262_997;
  const documentEngineBytes = 26_465;
  assert.ok(withinFirstScreenBudget(measuredBytes));
  assert.ok(!withinFirstScreenBudget(measuredBytes + documentEngineBytes));
  assert.ok(firstScreenBudgetBytes < firstScreenCeilingBytes);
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
