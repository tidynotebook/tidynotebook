import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addTaskReducer,
  closedAddTask,
  type AddTaskState,
} from './add-task.ts';
import { untouchedDraft } from './row-draft.ts';

const addedTo: AddTaskState['addedTo'] = {
  taskId: 'task',
  path: '/w/workspace/tasks/inbox',
  label: 'Inbox',
  deadline: '',
};

const nothing = {
  text: '',
  description: '',
  inDescription: false,
  from: 0,
  to: 0,
};
const early = { ...nothing, text: 'Buy', from: 1, to: 3 };
const draft = untouchedDraft({ workspaceId: 'workspace', title: 'Failed' });

await test('the line stays open for the next task and closes with no notice', () => {
  let state: AddTaskState = addTaskReducer(closedAddTask, { type: 'open' });
  state = addTaskReducer(state, { type: 'ready', early });
  assert.equal(state.early, early);
  state = addTaskReducer(state, { type: 'added' });
  state = addTaskReducer(state, { type: 'saved', addedTo });
  const next = { ...closedAddTask, open: true, added: 1, early: nothing };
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
  assert.equal(state.early, null);
});

await test('a failed task waits for an empty field, also in a closed line', () => {
  let state = addTaskReducer(closedAddTask, { type: 'returned', draft });
  assert.equal(state.open, true);
  assert.equal(state.draft, null);
  const second = { ...draft, line: 'Second' };
  state = addTaskReducer(state, { type: 'returned', draft: second });
  state = addTaskReducer(state, { type: 'takeBack' });
  assert.equal(state.draft, draft);
  assert.equal(state.added, 1);
  state = addTaskReducer(state, { type: 'close' });
  assert.equal(state.open, true);
  assert.equal(state.draft, second);
  state = addTaskReducer(state, { type: 'close' });
  assert.deepEqual(state, closedAddTask);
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
