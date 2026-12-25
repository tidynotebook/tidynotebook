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

await test('the line stays open for the next task and closes with no notice', () => {
  let state: AddTaskState = addTaskReducer(closedAddTask, { type: 'open' });
  state = addTaskReducer(state, { type: 'saved', addedTo });
  state = addTaskReducer(state, { type: 'added', typed: 'Next' });
  assert.deepEqual(state, {
    open: true,
    date: '',
    added: 1,
    addedTo,
    typed: 'Next',
  });
  assert.equal(addTaskReducer(state, { type: 'open' }), state);
  assert.deepEqual(addTaskReducer(state, { type: 'noticeEnded' }), {
    open: true,
    date: '',
    added: 1,
    addedTo: null,
    typed: 'Next',
  });
  assert.equal(addTaskReducer(state, { type: 'placed' }).typed, '');
  assert.deepEqual(addTaskReducer(state, { type: 'close' }), closedAddTask);
});

await test('a day of the list stays for the next task until the line closes', () => {
  let state = addTaskReducer(closedAddTask, {
    type: 'open',
    date: '2026-12-28',
  });
  state = addTaskReducer(state, { type: 'added', typed: 'Next' });
  assert.equal(addTaskReducer(state, { type: 'open' }).date, '2026-12-28');
  assert.equal(
    addTaskReducer(state, { type: 'open', date: '2026-12-29' }).date,
    '2026-12-29',
  );
  assert.equal(addTaskReducer(state, { type: 'close' }).date, '');
});
