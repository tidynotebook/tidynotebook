import assert from 'node:assert/strict';
import test from 'node:test';
import { rowPressOpens } from './row-press.ts';

type Fake = { closest(selector: string): unknown };

function element(controls: readonly string[], inside = true) {
  const self: Fake = {
    closest: (selector: string) =>
      controls.some((tag) => selector.split(', ').includes(tag)) ? {} : null,
  };
  const row = { contains: (other: Fake) => inside && other === self };
  return { self, row };
}

await test('a press on the text of a row opens it', () => {
  const { self, row } = element([]);
  assert.equal(rowPressOpens(self, row), true);
});

await test('a press on the check, a mark, the menu or a link keeps it closed', () => {
  for (const control of ['button', 'a', '[role="menu"]', '[role="menuitem"]']) {
    const { self, row } = element([control]);
    assert.equal(rowPressOpens(self, row), false, control);
  }
});

await test('a press in a portal outside the row keeps it closed', () => {
  const { self, row } = element([], false);
  assert.equal(rowPressOpens(self, row), false);
  assert.equal(rowPressOpens(null, row), false);
});
