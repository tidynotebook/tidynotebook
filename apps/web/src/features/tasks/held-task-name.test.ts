import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { Window } from 'happy-dom';
import {
  holdComingTaskName,
  holdTaskName,
  isTaskNameComing,
  takeComingTaskName,
} from './held-task-name.ts';

const page = new Window({ url: 'https://notes.example' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  HTMLElement: page.HTMLElement,
  HTMLInputElement: page.HTMLInputElement,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

afterEach(() => {
  takeComingTaskName()?.end();
  page.document.body.innerHTML = '';
});

function type(text: string) {
  const field = page.document.activeElement;
  assert.ok(field instanceof page.HTMLInputElement);
  field.value += text;
}

function press(key: string, repeat = false) {
  const event = new page.KeyboardEvent('keydown', {
    key,
    repeat,
    bubbles: true,
    cancelable: true,
  });
  page.document.activeElement?.dispatchEvent(event);
}

/** A row of the list, which has keys of its own. */
function rowOfList() {
  const row = page.document.createElement('button');
  page.document.body.append(row);
  row.focus();
  return row;
}

await test('Enter ends one task of the held text', () => {
  const name = holdTaskName(() => {});
  type('Buy milk');
  press('Enter');
  press('Enter', true);
  type('Call');
  assert.equal(name.end(), 'Buy milk\nCall');
});

await test('a menu that closes does not take the keys, a press does', () => {
  const row = rowOfList();
  const name = holdTaskName(() => {});
  row.focus();
  type('Plan');
  row.dispatchEvent(new page.PointerEvent('pointerdown', { bubbles: true }));
  row.focus();
  assert.equal(page.document.activeElement, row);
  row.dispatchEvent(new page.MouseEvent('click', { bubbles: true, detail: 2 }));
  type('s');
  assert.equal(name.end(), 'Plans');
  assert.equal(page.document.activeElement, row);
});

await test('the add line takes over the keys of a command', () => {
  holdComingTaskName(() => {});
  type('Buy');
  assert.equal(isTaskNameComing(), true);
  let cancelled = 0;
  const name = holdTaskName(() => {
    cancelled += 1;
  });
  assert.equal(isTaskNameComing(), false);
  type(' milk');
  press('Escape');
  assert.equal(cancelled, 1);
  assert.equal(name.end(), 'Buy milk');
  assert.equal(page.document.querySelectorAll('input').length, 0);
});

await test('Escape before the add line gives the focus back', () => {
  const row = rowOfList();
  holdComingTaskName(() => {});
  press('Escape');
  assert.equal(isTaskNameComing(), false);
  assert.equal(page.document.activeElement, row);
});

await test('a command uses the open add line', () => {
  const field = page.document.createElement('textarea');
  field.id = 'task-title';
  page.document.body.append(field);
  holdComingTaskName(() => {});
  assert.equal(isTaskNameComing(), false);
  assert.equal(page.document.activeElement, field);
});
