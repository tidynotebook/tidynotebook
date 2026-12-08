import assert from 'node:assert/strict';
import test from 'node:test';
import { closesDetails } from './details-dismiss.ts';

function element(ancestors: readonly string[]) {
  const target: Parameters<typeof closesDetails>[0] = {
    closest(selector: string) {
      return selector
        .split(',')
        .map((part) => part.trim())
        .some((part) => ancestors.includes(part))
        ? {}
        : null;
    },
  };
  return target;
}

await test('a press on the empty page closes the details', () => {
  assert.equal(closesDetails(element(['main'])), true);
});

await test('a press on a row, a control or a popup keeps the details', () => {
  for (const kept of [
    '[data-task-row]',
    'button',
    'a',
    'form',
    '[role="menu"]',
  ])
    assert.equal(closesDetails(element(['main', kept])), false, kept);
});

await test('a press outside the page keeps the details', () => {
  assert.equal(closesDetails(element([])), false);
});
