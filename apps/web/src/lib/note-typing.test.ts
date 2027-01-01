import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import {
  dropLostWords,
  holdNoteTyping as startHold,
  keepLostWordsOf,
  leaveNoteTyping,
  lostWords,
  noLaterNoteCommand,
  noteWordsFor,
  noteWordsWait,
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
  blur(): void {
    if (page.activeElement === this) page.activeElement = null;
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
  for (const accountId of ['a', 'b']) keepLostWordsOf(accountId);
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
  first.opens('note-1');
  assert.equal(startHold(newNote), null);
  type(' plan');
  assert.equal(noteWordsFor('note-1')?.take(), 'garden plan');
});

await test('another command starts a hold of its own', () => {
  const first = holdNoteTyping(newNote);
  type('one');
  const second = holdNoteTyping(daily);
  assert.equal(lostWords(home)?.words, 'one');
  assert.equal(first.opens('note-1'), false);
  type('two');
  second.opens('note-2');
  assert.equal(noteWordsFor('note-1'), null);
  assert.equal(noteWordsFor('note-2')?.take(), 'two');
});

await test('a slow note does not open after a later command', () => {
  const slow = holdNoteTyping(newNote);
  const second = holdNoteTyping(daily);
  assert.equal(second.opens('note-2'), true);
  assert.equal(noteWordsFor('note-2')?.take(), '');
  assert.equal(slow.opens('note-1'), false);
  const third = holdNoteTyping(newNote);
  type('gar');
  assert.equal(second.opens('note-2'), false);
  second.failed('No.');
  type('den');
  assert.equal(third.opens('note-3'), true);
  assert.equal(noteWordsFor('note-3')?.take(), 'garden');
});

await test('an open without a hold hears of a later command, also of one that ended', () => {
  const isLast = noLaterNoteCommand();
  assert.equal(isLast(), true);
  holdNoteTyping(newNote).opens('note-1');
  noteWordsFor('note-1')?.take();
  assert.equal(isLast(), false);
  assert.equal(noLaterNoteCommand()(), true);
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

await test('a note that does not open leaves its words for the next New note', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const old = new FakeElement('old note');
  old.focus();
  holdNoteTyping(newNote).failed('No room.');
  type('gar');
  context.mock.timers.tick(500);
  type('den');
  context.mock.timers.tick(500);
  assert.equal(lostWords(home), null);
  context.mock.timers.tick(500);
  assert.deepEqual(lostWords(home), {
    accountId: 'a',
    workspaceId: 'home',
    problem: 'No room.',
    words: 'garden',
  });
  assert.equal(page.activeElement, null);
  const today = holdNoteTyping(daily);
  today.opens('note-1');
  assert.equal(noteWordsFor('note-1')?.take(), '');
  assert.equal(lostWords(home)?.words, 'garden');
  const next = holdNoteTyping(newNote);
  assert.equal(lostWords(home), null);
  type('plan');
  next.opens('note-2');
  assert.equal(noteWordsFor('note-2')?.take(), 'garden\nplan');
});

await test('words stay in their workspace and in their account', () => {
  const first = holdNoteTyping(newNote);
  type('garden');
  address.pathname = '/w/shared/notes/old';
  leaveNoteTyping();
  const old = new FakeElement('old note');
  old.focus();
  assert.equal(page.activeElement, old);
  const shared = { ...newNote, workspaceId: 'shared' };
  assert.equal(lostWords(shared)?.workspaceId, 'home');
  const second = holdNoteTyping(shared);
  type('plan');
  first.failed('No.');
  second.opens('note-2');
  assert.equal(noteWordsFor('note-2')?.take(), 'plan');
  assert.equal(lostWords(home)?.words, 'garden');
  assert.equal(lostWords({ ...home, accountId: 'b' }), null);
  assert.equal(noteWordsWait(), true);
  keepLostWordsOf('b');
  assert.equal(noteWordsWait(), false);
});

await test('the hold ends when the person leaves, and not at the note itself', () => {
  const typing = holdNoteTyping(newNote);
  leaveNoteTyping();
  type('garden');
  typing.opens('note-1');
  address.pathname = '/w/home/notes/note-1';
  leaveNoteTyping();
  assert.equal(lostWords(home), null);
  address.pathname = '/w/home/notes/old';
  window.dispatchEvent(new Event('popstate'));
  assert.equal(noteWordsFor('note-1'), null);
  const lost = lostWords(home);
  assert.equal(lost?.words, 'garden');
  dropLostWords(lost);
  assert.equal(lostWords(home), null);
});

await test('a note that a person can only read gives the words back', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  holdNoteTyping(daily).opens('note-1');
  noteWordsFor('note-1')?.refuse('Only read.');
  assert.equal(noteWordsFor('note-1'), null);
  assert.equal(lostWords(home), null);
  holdNoteTyping(daily).opens('note-1');
  type('garden');
  noteWordsFor('note-1')?.refuse('Only read.');
  context.mock.timers.tick(1_000);
  assert.equal(lostWords(home)?.words, 'garden');
});

await test('the hold ends after a time limit, also for a note that is made', (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const old = new FakeElement('old note');
  const typing = holdNoteTyping(newNote);
  type('garden');
  context.mock.timers.tick(9_000);
  assert.equal(typing.opens('note-1'), true);
  context.mock.timers.tick(9_000);
  assert.equal(lostWords(home), null);
  context.mock.timers.tick(1_000);
  context.mock.timers.tick(1_000);
  assert.equal(lostWords(home)?.words, 'garden');
  assert.equal(noteWordsFor('note-1'), null);
  old.focus();
  assert.equal(page.activeElement, old);
  assert.equal(typing.opens('note-1'), true);
});
