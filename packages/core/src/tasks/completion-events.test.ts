import assert from 'node:assert/strict';
import test from 'node:test';
import {
  editedAfterCompletion,
  type CompletionEvent,
} from './completion-events.ts';

const event = (
  command: CompletionEvent['command'],
  change: Partial<CompletionEvent> = {},
): CompletionEvent => ({
  command,
  edited: [],
  added: [],
  kept: [],
  removed: [],
  ...change,
});
const returned = (change: Partial<CompletionEvent>) => event('return', change);
const edit = (...edited: string[]) => event('edit', { edited });

/** The answer for the events in the order in which they came. */
const after = (completionId: string, ...events: CompletionEvent[]) =>
  Object.entries(editedAfterCompletion(events.toReversed(), completionId))
    .flatMap(([field, isEdited]) => (isEdited ? [field] : []))
    .join(' ');

await test('only an edit after the completion counts', () => {
  assert.equal(after('a', edit('due'), event('complete')), '');
  assert.equal(after('a', event('complete'), edit('due')), 'due');
  assert.equal(
    after('a', edit('due'), event('complete'), edit('description')),
    'description',
  );
});

await test('a reopen takes the completion before it back', () => {
  assert.equal(
    after(
      'a',
      event('complete'),
      edit('due'),
      event('complete'),
      event('reopen'),
    ),
    'due',
  );
});

await test('a return counts as an edit only for the values that it changed', () => {
  assert.equal(after('a', event('complete'), returned({})), '');
  assert.equal(
    after('a', event('complete'), returned({ edited: ['description'] })),
    'description',
  );
  const added = returned({ added: ['a'], kept: ['a'] });
  assert.equal(after('a', edit('due'), added, returned({})), '');
  assert.equal(after('a', added, edit('due')), 'due');
});

await test('a return that takes one completion back and adds another one counts both', () => {
  const swap = returned({ added: ['c'], kept: ['c'], removed: ['b'] });
  assert.equal(
    after('c', event('complete'), edit('due'), event('complete'), swap),
    '',
  );
  // After an Undo of the added one, the first completion is the latest again.
  const undone = { ...swap, kept: [] };
  assert.equal(
    after(
      'a',
      edit('description'),
      event('complete'),
      edit('due'),
      event('complete'),
      undone,
      event('reopen'),
    ),
    'due',
  );
});

await test('a completion that one return added and the next one took back leaves no trace', () => {
  assert.equal(
    after(
      'a',
      edit('description'),
      event('complete'),
      edit('due'),
      returned({ added: ['b'] }),
      returned({ removed: ['b'] }),
    ),
    'due',
  );
});

await test('a completion that came back two times is counted each time', () => {
  assert.equal(
    after(
      'a',
      edit('description'),
      event('complete'),
      edit('due'),
      returned({ added: ['b'] }),
      event('reopen'),
      returned({ added: ['b'] }),
      event('reopen'),
    ),
    'due',
  );
});
