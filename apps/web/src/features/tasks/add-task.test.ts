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
  state = addTaskReducer(state, { type: 'added' });
  assert.deepEqual(state, { open: true, added: 1, addedTo });
  assert.equal(addTaskReducer(state, { type: 'open' }), state);
  assert.deepEqual(addTaskReducer(state, { type: 'noticeEnded' }), {
    open: true,
    added: 1,
    addedTo: null,
  });
  assert.deepEqual(addTaskReducer(state, { type: 'close' }), closedAddTask);
});
