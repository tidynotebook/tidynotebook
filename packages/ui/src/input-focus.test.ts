import assert from 'node:assert/strict';
import test from 'node:test';
import { inputSettings } from './input-focus.ts';

await test('an exact input shows its text, and the device leaves it alone', () => {
  assert.deepEqual(inputSettings('exact'), {
    type: 'text',
    autoComplete: 'off',
    autoCapitalize: 'none',
    autoCorrect: 'off',
    spellCheck: false,
  });
});

await test('every other input keeps its type and the settings of the browser', () => {
  assert.deepEqual(inputSettings('password'), { type: 'password' });
  assert.deepEqual(inputSettings(undefined), { type: 'text' });
});
