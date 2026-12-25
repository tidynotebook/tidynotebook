import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Window } from 'happy-dom';
import {
  dropStrandedTasks,
  keepTasksOf,
  strandedTasks,
  strandTask,
} from '../features/tasks/unsaved-tasks.ts';
import { holdNoteTyping, keepLostWordsOf } from '../lib/note-typing.ts';
import { pageInput } from '../pwa/input-hold.ts';
import { wordsOnScreenWait } from './words-on-screen.ts';

const page = new Window({ url: 'https://notes.example/w/home/notes' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  Element: page.Element,
  HTMLElement: page.HTMLElement,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const place = { accountId: 'me', workspaceId: 'home' };
const openWords = () => pageInput(wordsOnScreenWait).openWords();

await test('an update waits for the first words of a note that opens', () => {
  const typing = holdNoteTyping({ ...place, owner: {}, isNew: true });
  assert.ok(typing);
  assert.equal(openWords(), false);
  const field = page.document.activeElement;
  assert.ok(field instanceof page.HTMLTextAreaElement);
  field.value = 'garden';
  field.dispatchEvent(new page.Event('input'));
  assert.equal(openWords(), true);
  typing.failed('No.');
  assert.equal(openWords(), true);
  keepLostWordsOf('another');
  assert.equal(openWords(), false);
});

await test('an update waits for a task that the app could not save', () => {
  keepTasksOf('me');
  strandTask({ ...place, line: 'Buy milk', description: '' });
  assert.equal(openWords(), true);
  dropStrandedTasks(strandedTasks());
  assert.equal(openWords(), false);
});
