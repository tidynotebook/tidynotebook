import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { pageInput, watchTypedFields } from './input-hold.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  Element: page.Element,
  Event: page.Event,
  HTMLElement: page.HTMLElement,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

function show(html: string): void {
  document.body.innerHTML = html;
}

function field(selector: string): HTMLInputElement {
  const found = document.querySelector<HTMLInputElement>(selector);
  assert.ok(found);
  return found;
}

function type(selector: string, words: string): void {
  const target = field(selector);
  target.value = words;
  target.dispatchEvent(new Event('input', { bubbles: true }));
}

await test('a held page takes no input, and gives the cursor back', async () => {
  show(
    '<main><textarea>One two</textarea></main><aside inert></aside><div data-toast-layer=""><button id="undo"></button><span data-usable-during-update=""><button id="reload"></button></span></div>',
  );
  const heard: string[] = [];
  const hear = (event: Event): void => {
    if (event.target instanceof Element)
      heard.push(`${event.type} ${event.target.id}`);
  };
  for (const name of ['keydown', 'click'])
    document.addEventListener(name, hear);
  const send = (selector: string, name: string): void => {
    field(selector).dispatchEvent(
      new Event(name, { bubbles: true, cancelable: true }),
    );
  };
  const text = field('textarea');
  text.focus();
  text.setSelectionRange(3, 3);
  const leader = pageInput(() => false);
  const other = pageInput(() => false);

  const held = leader.hold();
  assert.equal(document.activeElement, document.body);
  assert.equal(field('main').inert, true);
  send('textarea', 'keydown');
  send('#undo', 'click');
  send('#reload', 'click');
  assert.deepEqual(heard, ['click reload']);
  await held;

  // The tab also closes for another tab, so one failure gives nothing back.
  await other.hold();
  leader.release();
  leader.release();
  assert.equal(field('main').inert, true);
  other.release();
  assert.equal(field('main').inert, false);
  assert.equal(document.activeElement, text);
  assert.equal(text.selectionStart, 3);
  send('textarea', 'keydown');
  assert.equal(heard.length, 2);
});

await test('only typed words that no field stores itself are open words', () => {
  const stop = watchTypedFields();
  const input = pageInput(() => false);
  show(
    '<div class="cm-editor"><input id="find"></div><input id="search" type="search"><input id="list" data-list-search=""><input id="name" data-saves-on-leave=""><input id="tick" type="checkbox"><form><textarea id="task"></textarea></form>',
  );
  for (const id of ['find', 'search', 'list', 'name', 'tick'])
    type(`#${id}`, 'Words');
  assert.equal(input.openWords(), false);

  // A refused name is in no store.
  field('#name').setAttribute('aria-invalid', 'true');
  assert.equal(input.openWords(), true);
  type('#name', '');

  type('#task', 'Buy milk');
  assert.equal(input.openWords(), true);
  type('#task', ' ');
  assert.equal(input.openWords(), false);
  type('#task', 'Buy milk');
  // The form stays open after its save, until the next letter.
  field('form').setAttribute('data-all-words-saved', '');
  assert.equal(input.openWords(), false);
  field('form').removeAttribute('data-all-words-saved');
  assert.equal(input.openWords(), true);
  field('form').remove();
  assert.equal(input.openWords(), false);
  stop();
});

await test('words that wait in no field are open words too', () => {
  let waits = true;
  const input = pageInput(() => waits);
  show('<main></main>');
  assert.equal(input.openWords(), true);
  waits = false;
  assert.equal(input.openWords(), false);
});
