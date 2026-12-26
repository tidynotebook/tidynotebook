import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addTaskReducer,
  closedAddTask,
  type AddTaskState,
} from './add-task.ts';

const addedTo: AddTaskState['addedTo'] = {
  taskId: 'task',
  path: '/w/workspace/tasks/inbox',
  label: 'Inbox',
  deadline: '',
};

const firstPlace = { inDescription: false, from: undefined, to: undefined };
const caret = { inDescription: false, from: 1, to: 3 };

await test('the line stays open for the next task and closes with no notice', () => {
  let state: AddTaskState = addTaskReducer(closedAddTask, { type: 'open' });
  state = addTaskReducer(state, { type: 'ready', caret });
  assert.equal(state.caret, caret);
  state = addTaskReducer(state, { type: 'added' });
  state = addTaskReducer(state, { type: 'saved', addedTo });
  const next = { ...closedAddTask, open: true, added: 1, caret: firstPlace };
  assert.deepEqual(state, { ...next, addedTo });
  assert.equal(addTaskReducer(state, { type: 'open' }), state);
  assert.deepEqual(addTaskReducer(state, { type: 'noticeEnded' }), next);
  assert.deepEqual(addTaskReducer(state, { type: 'close' }), closedAddTask);
});

await test('a task added in the small editor does not end it', () => {
  const state = addTaskReducer(
    { ...closedAddTask, open: true },
    { type: 'added' },
  );
  assert.equal(state.caret, null);
});

await test('failed tasks stay beside the field until the next try', () => {
  const again = () => undefined;
  const place = { accountId: 'me', workspaceId: 'workspace' };
  const first = { ...place, line: 'First', description: '', again };
  const second = { ...place, line: 'Second', description: 'Words', again };
  let state = addTaskReducer(closedAddTask, { type: 'open' });
  state = addTaskReducer(state, { type: 'ready', caret });
  state = addTaskReducer(state, { type: 'failed', task: first });
  state = addTaskReducer(state, { type: 'failed', task: second });
  assert.equal(state.caret, caret);
  assert.equal(state.added, 0);
  assert.deepEqual(state.failed, [first, second]);
  assert.deepEqual(addTaskReducer(state, { type: 'retry' }).failed, []);
  assert.deepEqual(addTaskReducer(state, { type: 'close' }), closedAddTask);
});

await test('a day of the list stays for the next task until the line closes', () => {
  let state = addTaskReducer(closedAddTask, {
    type: 'open',
    date: '2026-12-28',
  });
  state = addTaskReducer(state, { type: 'added' });
  assert.equal(addTaskReducer(state, { type: 'open' }).date, '2026-12-28');
  assert.equal(
    addTaskReducer(state, { type: 'open', date: '2026-12-29' }).date,
    '2026-12-29',
  );
  assert.equal(addTaskReducer(state, { type: 'close' }).date, '');
});

await test('the next task starts in the workspace of the last one', () => {
  let state = addTaskReducer(closedAddTask, { type: 'open' });
  state = addTaskReducer(state, { type: 'added', target: 'home' });
  assert.equal(state.target, 'home');
  assert.equal(addTaskReducer(state, { type: 'added' }).target, 'home');
  assert.equal(addTaskReducer(state, { type: 'close' }).target, null);
});
