import assert from 'node:assert/strict';
import test from 'node:test';
import { taskTextEdit } from './detail-edit.ts';

await test('Enter and blur save only the changed field', () => {
  assert.deepEqual(
    taskTextEdit('title', 'Draft', '  Updated\nname  ', 'enter'),
    {
      title: 'Updated name',
    },
  );
  assert.deepEqual(
    taskTextEdit('description', 'Draft', 'Line 1\nLine 2', 'blur'),
    {
      description: 'Line 1\nLine 2',
    },
  );
  assert.deepEqual(taskTextEdit('description', 'Draft', '', 'enter'), {
    description: '',
  });
});

await test('Escape and invalid titles preserve the saved text', () => {
  assert.equal(
    taskTextEdit('title', 'Draft', 'Discard this', 'escape'),
    undefined,
  );
  assert.equal(taskTextEdit('description', 'Draft', '', 'escape'), undefined);
  assert.equal(taskTextEdit('title', 'Draft', '  ', 'blur'), undefined);
  assert.equal(taskTextEdit('title', '  Draft', '  Draft', 'enter'), undefined);
});
