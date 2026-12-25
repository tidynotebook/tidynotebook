import assert from 'node:assert/strict';
import test from 'node:test';
import {
  doubleTapMs,
  rowClickEdits,
  rowDoubleClickEdits,
  rowPressOpens,
  rowClickPicks,
  taskCheckLabel,
} from './row-press.ts';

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

await test('a mouse click selects and does not edit', () => {
  assert.equal(rowClickEdits(false, 0, true), false);
  assert.equal(rowClickEdits(false, Infinity, true), false);
});

await test('a mouse double click edits an editable task only', () => {
  assert.equal(rowDoubleClickEdits(false, true), true);
  assert.equal(rowDoubleClickEdits(false, false), false);
});

await test('a single tap selects and a quick second tap edits', () => {
  assert.equal(rowClickEdits(true, Infinity, true), false);
  assert.equal(rowClickEdits(true, doubleTapMs + 1, true), false);
  assert.equal(rowClickEdits(true, doubleTapMs, true), true);
  assert.equal(rowClickEdits(true, 100, false), false);
});

await test('a touch double click does not edit a second time', () => {
  assert.equal(rowDoubleClickEdits(true, true), false);
});

await test('a click picks with a key, and with no key while rows are picked', () => {
  const none = { shiftKey: false, ctrlKey: false, metaKey: false };
  assert.equal(rowClickPicks(none, false, true), null);
  assert.equal(rowClickPicks(none, true, true), 'toggle');
  assert.equal(rowClickPicks({ ...none, ctrlKey: true }, false, true), 'add');
  assert.equal(rowClickPicks({ ...none, metaKey: true }, false, true), 'add');
  assert.equal(rowClickPicks({ ...none, shiftKey: true }, true, true), 'range');
});

await test('a click with a key opens a row that nobody can pick', () => {
  const keys = { shiftKey: true, ctrlKey: true, metaKey: true };
  assert.equal(rowClickPicks(keys, false, false), null);
  assert.equal(rowClickPicks(keys, true, false), 'range');
});

await test('the check says that it picks its task while a person picks rows', () => {
  assert.equal(taskCheckLabel('Buy milk', false, false), 'Complete Buy milk');
  assert.equal(taskCheckLabel('Buy milk', true, false), 'Reopen Buy milk');
  assert.equal(taskCheckLabel('Buy milk', false, true), 'Select Buy milk');
});
