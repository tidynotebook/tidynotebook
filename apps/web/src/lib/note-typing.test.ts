import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  dropStrandedWords,
  holdNoteTyping as startHold,
  keepNoteTypingOf,
  leaveNoteTyping,
  noteWordsFor,
  noteWordsWait,
  strandedWords,
} from './note-typing.ts';

/** A page with one focus. `kind` is what the element is for the rules. */
class FakeElement extends EventTarget {
  value = '';
  className = '';
  readonly style = {};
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
const address = { pathname: '/w/home/notes/old' };
const names = ['document', 'window', 'Element', 'HTMLElement'] as const;
const before = names.map((name) =>
  Object.getOwnPropertyDescriptor(globalThis, name),
);
beforeEach(() => {
  address.pathname = '/w/home/notes/old';
  page = new FakePage();
  const target = new EventTarget();
  const values = [
    page,
    Object.assign(target, {
      location: address,
      matchMedia: () => ({ matches: false }),
    }),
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
  for (const accountId of ['a', 'b']) keepNoteTypingOf(accountId);
  for (const [index, name] of names.entries()) {
    const old = before[index];
    if (old === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, old);
  }
});

const home = { accountId: 'a', workspaceId: 'home' };
const newNote = { ...home, owner: {}, isNew: true };
const daily = { ...home, owner: {}, isNew: false };

function holdNoteTyping(command: Parameters<typeof startHold>[0]) {
  const typing = startHold(command);
  assert.ok(typing);
  return typing;
}

function type(words: string): void {
  const field = page.activeElement;
  assert.ok(field);
  field.value += words;
  field.dispatchEvent(new Event('input'));
}

await test('the words go to the new note, and the old note gets no key', () => {
  const old = new FakeElement('old note');
  old.focus();
  const typing = holdNoteTyping(newNote);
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
  const typing = holdNoteTyping(newNote);
  const search = new FakeElement('field');
  search.focus();
  assert.equal(page.activeElement, search);
  typing.opens('note-1');
  assert.equal(noteWordsFor('note-1')?.hasFocus(), false);
});

await test('a second press of one command goes on with the first', () => {
  const first = holdNoteTyping(newNote);
  type('gar');
  page.activeElement = null;
  assert.equal(startHold(newNote), null);
  type('den');
  first.failed('No.');
  assert.equal(strandedWords(home)?.words, 'garden');
});

await test('one command in two workspaces has the words of each', () => {
  const first = holdNoteTyping(newNote);
  type('garden');
  address.pathname = '/w/shared/notes/old';
  leaveNoteTyping();
  const old = new FakeElement('old note');
  old.focus();
  assert.equal(page.activeElement, old);
  const place = { ...home, workspaceId: 'shared' };
  assert.equal(strandedWords(place)?.workspaceId, 'home');
  const second = holdNoteTyping({ ...newNote, workspaceId: 'shared' });
  type('plan');
  first.failed('No.');
  second.opens('note-2');
  assert.equal(noteWordsFor('note-2')?.take(), 'plan');
  assert.equal(strandedWords(home)?.words, 'garden');
});

await test('a click on plain text does not stop the words', () => {
  holdNoteTyping(newNote).opens('note-1');
  type('gar');
  page.activeElement = null;
  page.dispatchEvent(
    Object.assign(new Event('focusout'), { relatedTarget: null }),
  );
  type('den');
  assert.equal(noteWordsFor('note-1')?.take(), 'garden');
});

await test('each of two commands waits for the note before it', async () => {
  const first = holdNoteTyping(newNote);
  type('one');
  const second = holdNoteTyping(daily);
  type('two');
  let isReady = false;
  const wait = second.ready().then(() => {
    isReady = true;
  });
  first.opens('note-1');
  await Promise.resolve();
  assert.equal(isReady, false);
  assert.equal(noteWordsFor('note-1')?.take(), 'one');
  await wait;
  second.opens('note-2');
  assert.equal(noteWordsFor('note-2')?.take(), 'two');
});

await test('a note that does not open leaves its words for the next New note', () => {
  const old = new FakeElement('old note');
  old.focus();
  holdNoteTyping(newNote).failed('No room.');
  assert.deepEqual(strandedWords(home), {
    workspaceId: 'home',
    problem: 'No room.',
    words: '',
  });
  assert.notEqual(page.activeElement, old);
  type('garden');
  assert.deepEqual(strandedWords(home), {
    workspaceId: 'home',
    problem: 'No room.',
    words: 'garden',
  });
  const today = holdNoteTyping(daily);
  today.opens('note-1');
  assert.equal(noteWordsFor('note-1')?.take(), '');
  assert.equal(strandedWords(home)?.words, 'garden');
  const next = holdNoteTyping(newNote);
  assert.equal(strandedWords(home), null);
  type('plan');
  next.opens('note-2');
  assert.equal(noteWordsFor('note-2')?.take(), 'garden\nplan');
});

await test('words stay in their workspace and in their account', () => {
  holdNoteTyping(newNote).failed('No.');
  type('garden');
  const shared = { ...newNote, workspaceId: 'shared' };
  assert.equal(strandedWords(shared)?.workspaceId, 'home');
  holdNoteTyping(shared).opens('note-1');
  assert.equal(noteWordsFor('note-1')?.take(), '');
  assert.equal(strandedWords(home)?.words, 'garden');
  assert.equal(strandedWords({ ...home, accountId: 'b' }), null);
  assert.equal(noteWordsWait(), true);
  keepNoteTypingOf('b');
  assert.equal(noteWordsWait(), false);
});

await test('words show when the person leaves, and the note gets them later', () => {
  const typing = holdNoteTyping(newNote);
  typing.opens('note-1');
  type('garden');
  address.pathname = '/w/home/notes/note-1';
  leaveNoteTyping();
  assert.equal(strandedWords(home), null);
  address.pathname = '/w/home/notes/note-2';
  window.dispatchEvent(new Event('popstate'));
  assert.equal(strandedWords(home)?.words, 'garden');
  assert.equal(noteWordsFor('note-1')?.take(), 'garden');
  assert.equal(strandedWords(home), null);
});

await test('the late page of an earlier note does not end the next one', () => {
  address.pathname = '/w/home/notes/note-1';
  const next = holdNoteTyping(newNote);
  next.opens('note-2');
  address.pathname = '/w/home/notes/note-2';
  leaveNoteTyping();
  type('garden');
  assert.equal(noteWordsFor('note-2')?.take(), 'garden');
});

await test('a note that a person can only read gives the words back', () => {
  holdNoteTyping(daily).opens('note-1');
  noteWordsFor('note-1')?.refuse('Only read.');
  assert.equal(noteWordsFor('note-1'), null);
  assert.equal(strandedWords(home), null);
  holdNoteTyping(daily).opens('note-1');
  type('garden');
  noteWordsFor('note-1')?.refuse('Only read.');
  assert.equal(strandedWords(home)?.words, 'garden');
  dropStrandedWords(home);
  assert.equal(strandedWords(home), null);
});

await test('after ten seconds the person gets a message, and a late note its words', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const old = new FakeElement('old note');
  const typing = holdNoteTyping(newNote);
  type('garden');
  context.mock.timers.tick(10_000);
  assert.equal(strandedWords(home)?.words, 'garden');
  old.focus();
  assert.equal(page.activeElement, old);
  typing.opens('note-1');
  assert.equal(strandedWords(home), null);
  context.mock.timers.tick(10_000);
  assert.equal(strandedWords(home)?.words, 'garden');
  assert.equal(noteWordsFor('note-1')?.take(), 'garden');
});
