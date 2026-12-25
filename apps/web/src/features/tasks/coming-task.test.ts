import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Window } from 'happy-dom';
import {
  isTaskComing,
  leaveComingTask,
  takeComingTask,
  taskWordsWait,
} from './coming-task.ts';
import { holdComingTask } from './hold-coming-task.ts';
import {
  dropStrandedTasks,
  keepTasksOf,
  strandedTasks,
  strandTask,
  wordsOfTasks,
} from './unsaved-tasks.ts';

const page = new Window({ url: 'https://notes.example/w/a/notes' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  HTMLElement: page.HTMLElement,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const place = { accountId: 'me', workspaceId: 'a' };
const waiting = () => wordsOfTasks(strandedTasks());
const inbox = '/w/a/tasks/inbox?add=1';
const fields = () => page.document.querySelectorAll('textarea');

function type(words: string): void {
  const [field] = fields();
  assert.ok(field);
  field.value += words;
}

beforeEach(() => {
  leaveComingTask();
  dropStrandedTasks(strandedTasks());
  keepTasksOf('me');
  page.document.body.innerHTML = '';
});

await test('the field of the page gets the words, with each Enter', async () => {
  let opened = 0;
  holdComingTask(inbox, () => {
    opened += 1;
  });
  type('Buy milk\nPay');
  assert.equal(opened, 1);
  assert.equal(isTaskComing(place), true);
  leaveComingTask('/w/a/tasks/inbox');
  assert.deepEqual(await takeComingTask(place, true), {
    text: 'Buy milk\nPay',
    isLeft: false,
    hadFocus: true,
  });
  assert.equal(fields().length, 0);
  assert.equal(isTaskComing(place), false);
});

await test('another page ends the field and keeps the words', () => {
  holdComingTask(inbox, () => undefined);
  type('Buy milk');
  leaveComingTask('/w/a/notes');
  assert.equal(fields().length, 0);
  assert.equal(waiting(), '"Buy milk"');
});

await test('Back ends the field also before the page changes', () => {
  holdComingTask(inbox, () => undefined);
  type('Buy milk');
  page.dispatchEvent(new page.Event('popstate'));
  assert.equal(fields().length, 0);
  assert.equal(waiting(), '"Buy milk"');
});

await test('the field ends after a time with no page', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  holdComingTask(inbox, () => undefined);
  type('Buy milk');
  t.mock.timers.tick(9_999);
  assert.equal(fields().length, 1);
  t.mock.timers.tick(1);
  assert.equal(fields().length, 0);
  assert.equal(waiting(), '"Buy milk"');
});

await test('a second command ends the first one', () => {
  holdComingTask(inbox, () => undefined);
  type('Buy milk');
  holdComingTask(inbox, () => undefined);
  assert.equal(fields().length, 1);
  assert.equal(waiting(), '"Buy milk"');
});

await test('Escape drops only the words after the last Enter', async () => {
  holdComingTask(inbox, () => undefined);
  type('Buy milk\nPay');
  fields()[0]?.dispatchEvent(
    new page.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
  );
  const { text, isLeft } = await takeComingTask(place, true);
  assert.deepEqual({ text, isLeft }, { text: 'Buy milk\n', isLeft: true });
});

await test('a line on the page takes the focus and no field waits', () => {
  page.document.body.innerHTML = '<textarea id="task-title"></textarea>';
  holdComingTask(inbox, () => undefined);
  assert.equal(page.document.activeElement?.id, 'task-title');
  assert.equal(isTaskComing(place), false);
});

await test('only an empty line takes the words that wait', async () => {
  strandTask({ ...place, line: 'Buy milk', description: 'two\nlitres' });
  strandTask({ ...place, line: 'Call Bob', description: '' });
  assert.equal((await takeComingTask(place, false)).text, '');
  assert.equal(
    (await takeComingTask(place, true)).text,
    'Buy milk two litres\nCall Bob',
  );
  assert.equal(waiting(), '');
});

await test('another workspace and another account do not get the words', async () => {
  holdComingTask(inbox, () => undefined);
  type('Buy milk');
  const others = [
    { accountId: 'me', workspaceId: 'b' },
    { accountId: 'mia', workspaceId: 'a' },
  ];
  for (const other of others) {
    assert.equal(isTaskComing(other), false);
    assert.equal((await takeComingTask(other, true)).text, '');
  }
  leaveComingTask();
  for (const other of others) {
    assert.equal(isTaskComing(other), false);
    assert.equal((await takeComingTask(other, true)).text, '');
  }
  assert.equal((await takeComingTask(place, true)).text, 'Buy milk');
});

await test('a sign-out counts the words of a command and then drops them', () => {
  holdComingTask(inbox, () => undefined);
  assert.equal(taskWordsWait(), false);
  type('Buy milk');
  assert.equal(taskWordsWait(), true);
  keepTasksOf('mia');
  leaveComingTask();
  assert.equal(taskWordsWait(), false);
  keepTasksOf('me');
  assert.equal(waiting(), '');
});
