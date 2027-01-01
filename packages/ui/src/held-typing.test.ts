import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { holdTyping } from './held-typing.ts';

class Element extends EventTarget {
  value = '';
  className = '';
  readonly style = {};
  type = '';
  autocomplete = '';
  isConnected = true;
  setAttribute(): void {}
  focus(): void {
    page.activeElement = this;
  }
  remove(): void {
    page.fields.delete(this);
    if (page.activeElement === this) page.activeElement = null;
  }
}

const page: {
  activeElement: Element | null;
  readonly fields: Set<Element>;
  readonly createElement: () => Element;
  readonly body: { readonly append: (field: Element) => void };
} = {
  activeElement: null,
  fields: new Set<Element>(),
  createElement: () => new Element(),
  body: { append: (field: Element) => page.fields.add(field) },
};
const known = ['document', 'HTMLElement'] as const;
const before = known.map((name) =>
  Object.getOwnPropertyDescriptor(globalThis, name),
);

beforeEach(() => {
  page.activeElement = null;
  page.fields.clear();
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: page,
  });
  Object.defineProperty(globalThis, 'HTMLElement', {
    configurable: true,
    value: Element,
  });
});
afterEach(() => {
  for (const [index, name] of known.entries()) {
    const old = before[index];
    if (old === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, old);
  }
});

const send = (name: string): unknown =>
  page.activeElement?.dispatchEvent(new Event(name));

function press(key: string, isComposing = false): boolean {
  const event = new Event('keydown', { cancelable: true });
  page.activeElement?.dispatchEvent(Object.assign(event, { key, isComposing }));
  return event.defaultPrevented;
}

await test('the keys leave the note at once, and the focus comes back', () => {
  const note = new Element();
  note.focus();
  const held = holdTyping('Search', () => assert.fail('nobody pressed Escape'));
  assert.notEqual(page.activeElement, note);
  if (page.activeElement !== null) page.activeElement.value = 'garden';
  assert.equal(press('g'), false);
  assert.equal(press('Tab'), true);
  assert.equal(held.end(), 'garden');
  assert.equal(page.activeElement, note);
  assert.equal(page.fields.size, 0);
});

await test('a person who went to another place keeps the focus there', () => {
  new Element().focus();
  const held = holdTyping('Search', () => {});
  const other = new Element();
  other.focus();
  held.end();
  assert.equal(page.activeElement, other);
});

await test('Escape stops the opening, but not while an input method is open', () => {
  let stopped = 0;
  holdTyping('Search', () => {
    stopped += 1;
  });
  press('Escape', true);
  assert.equal(stopped, 0);
  press('Escape');
  assert.equal(stopped, 1);
});

await test('the focus comes back to the note after a second try', () => {
  const note = new Element();
  note.focus();
  const held = holdTyping('Search', () => {});
  const field = page.activeElement;
  new Element().focus();
  held.focus();
  assert.equal(page.activeElement, field);
  held.end();
  assert.equal(page.activeElement, note);
});

await test('the text waits for the end of a word of an input method', async () => {
  const held = holdTyping('Search', () => {});
  await held.settled();
  send('compositionstart');
  let settled = false;
  const wait = held.settled().then(() => {
    settled = true;
  });
  await Promise.resolve();
  assert.equal(settled, false);
  send('compositionend');
  await wait;
  assert.equal(settled, true);
});
