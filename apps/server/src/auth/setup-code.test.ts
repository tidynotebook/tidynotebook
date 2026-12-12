import assert from 'node:assert/strict';
import test from 'node:test';
import {
  announceSetupCode,
  setupCodeLine,
  setupCodeMatches,
} from './setup-code.ts';

const code = '0123456789abcdef0123456789abcdef';

await test('only the exact setup code matches', () => {
  assert.equal(setupCodeMatches(code, code), true);
  for (const given of [
    undefined,
    '',
    code.slice(1),
    `${code}0`,
    code.toUpperCase(),
    ` ${code}`,
  ])
    assert.equal(setupCodeMatches(code, given), false, String(given));
});

await test('the code is printed once, and only while no account exists', async () => {
  const lines: string[] = [];
  await announceSetupCode(
    code,
    () => Promise.resolve(false),
    (line) => {
      lines.push(line);
    },
  );
  assert.deepEqual(lines, [setupCodeLine(code)]);
  assert.match(lines[0] ?? '', /setup code [0-9a-f]{32}\./);

  const after: string[] = [];
  await announceSetupCode(
    code,
    () => Promise.resolve(true),
    (line) => {
      after.push(line);
    },
  );
  assert.deepEqual(after, []);
});

await test('an installation with no setup code prints nothing and reads no account', async () => {
  const lines: string[] = [];
  await announceSetupCode(
    null,
    () => Promise.reject(new Error('the store must not be read')),
    (line) => {
      lines.push(line);
    },
  );
  assert.deepEqual(lines, []);
});
