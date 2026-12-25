import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  dropStrandedWords,
  holdNoteTyping,
  leaveNoteTyping,
  noteWordsFor,
  strandedWords,
} from './note-typing.ts';

/** A page with one focus. `kind` is what the element is for the rules. */
class FakeElement extends EventTarget {
  value = '';
  className = '';
  isConnected = true;
  readonly kind: 'old note' | 'field' | 'button';
  constructor(kind: 'old note' | 'field' | 'button') {
    super();
    this.kind = kind;
  }
  setAttribute(): void {}
  closest(selector: string): FakeElement | null {
    const isNote = selector.includes('.cm-editor');
    return this.kind === (isNote ? 'old note' : 'field') ? this : null;
  }
  focus(): void {
    page.activeElement = this;
    const event = new Event('focusin');
    Object.defineProperty(event, 'target', { value: this });
    page.dispatchEvent(event);
  }
  remove(): void {
    this.isConnected = false;
    if (page.activeElement === this) page.activeElement = null;
  }
}

class FakePage extends EventTarget {
  activeElement: FakeElement | null = null;
  readonly body = { append: (): void => {} };
  createElement(): FakeElement {
    return new FakeElement('field');
  }
}

let page = new FakePage();
const names = ['document', 'window', 'Element', 'HTMLElement'] as const;
const before = names.map((name) =>
  Object.getOwnPropertyDescriptor(globalThis, name),
);
beforeEach(() => {
  page = new FakePage();
  const target = new EventTarget();
  const values = [
    page,
    Object.assign(target, { matchMedia: () => ({ matches: false }) }),
    FakeElement,
    FakeElement,
  ];
  for (const [index, name] of names.entries())
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: values[index],
    });
});
afterEach(() => {
  dropStrandedWords();
  for (const [index, name] of names.entries()) {
    const old = before[index];
    if (old === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, old);
  }
});

function type(words: string): void {
  const field = page.activeElement;
  assert.ok(field);
  field.value += words;
  field.dispatchEvent(new Event('input'));
}

await test('the words go to the new note, and the old note gets no key', () => {
  const old = new FakeElement('old note');
  old.focus();
  const typing = holdNoteTyping('a');
  assert.notEqual(page.activeElement, old);
  type('gar');
  old.focus();
  assert.notEqual(page.activeElement, old);
  new FakeElement('button').focus();
  type('den');
  typing.opens('note-1');
  assert.equal(noteWordsFor('note-2'), null);
  assert.equal(noteWordsFor('note-1')?.take(), 'garden');
  assert.equal(noteWordsFor('note-1'), null);
});

await test('another field and a dialog keep the focus that the person gave', () => {
  const typing = holdNoteTyping('a');
  const search = new FakeElement('field');
  search.focus();
  assert.equal(page.activeElement, search);
  typing.opens('note-1');
  assert.equal(noteWordsFor('note-1')?.hasFocus(), false);
  noteWordsFor('note-1')?.take();
});

await test('two commands before the note is made fail together', () => {
  const first = holdNoteTyping('a');
  type('gar');
  const second = holdNoteTyping('a');
  type('den');
  second.failed('No.');
  assert.equal(strandedWords(), null);
  first.failed('No.');
  assert.deepEqual(strandedWords(), { problem: 'No.', words: 'garden' });
});

await test('a second note waits for the words of the first', async () => {
  holdNoteTyping('a').opens('note-1');
  type('one');
  const second = holdNoteTyping('a');
  type('two');
  let isReady = false;
  const wait = second.ready().then(() => {
    isReady = true;
  });
  await Promise.resolve();
  assert.equal(isReady, false);
  assert.equal(noteWordsFor('note-1')?.take(), 'one');
  await wait;
  second.opens('note-2');
  assert.equal(noteWordsFor('note-2')?.take(), 'two');
});

await test('a note that does not open leaves its words for the next one', () => {
  const old = new FakeElement('old note');
  old.focus();
  holdNoteTyping('a').failed('No room.');
  assert.equal(strandedWords(), null);
  assert.notEqual(page.activeElement, old);
  type('garden');
  assert.deepEqual(strandedWords(), { problem: 'No room.', words: 'garden' });
  const next = holdNoteTyping('a');
  assert.equal(strandedWords(), null);
  type('plan');
  next.opens('note-2');
  assert.equal(noteWordsFor('note-2')?.take(), 'garden\nplan');
});

await test('the words of one account do not go to another', () => {
  holdNoteTyping('a').failed('No.');
  type('garden');
  const next = holdNoteTyping('b');
  next.opens('note-1');
  assert.equal(noteWordsFor('note-1')?.take(), '');
});

await test('words show when the person leaves or can only read the note', () => {
  holdNoteTyping('a').opens('note-1');
  type('garden');
  leaveNoteTyping('/w/1/notes/note-1');
  assert.equal(strandedWords(), null);
  leaveNoteTyping('/w/1/notes/note-2');
  assert.equal(strandedWords()?.words, 'garden');
  dropStrandedWords();
  assert.equal(strandedWords(), null);
  holdNoteTyping('a').opens('note-3');
  noteWordsFor('note-3')?.refuse('Only read.');
  assert.equal(strandedWords(), null);
  assert.equal(noteWordsFor('note-3'), null);
});
