import assert from 'node:assert/strict';
import test from 'node:test';
import { createNoteNameState } from './note-name-state.ts';

/** The draft that an editor writes now. */
const draftOf = (name: ReturnType<typeof createNoteNameState>) =>
  name.forWrite();

await test('a move that the store gives is no name of the editor', () => {
  const name = createNoteNameState('Plan.md');
  assert.equal(name.adopt('Deep/Plan.md'), true);
  assert.deepEqual(draftOf(name), {
    path: 'Deep/Plan.md',
    knownPath: 'Deep/Plan.md',
  });
});

await test('a new name waits until the store took it', () => {
  const name = createNoteNameState('Plan.md');
  name.rename('Heading.md');
  assert.equal(name.path.known, 'Plan.md');
  assert.equal(name.adopt('Plan.md'), false);
  name.stored(draftOf(name));
  assert.equal(name.path.known, 'Heading.md');
  assert.equal(name.adopt('Deep/Heading.md'), true);
});

await test('a name that moved while a draft wrote stays', () => {
  const name = createNoteNameState('Plan.md');
  name.rename('First.md');
  const written = draftOf(name);
  name.rename('Second.md');
  name.stored(written);
  assert.equal(name.path.known, 'First.md');
  assert.equal(name.adopt('First.md'), false);
  assert.equal(name.path.current, 'Second.md');
});

await test('a move that arrives while a draft writes stays', () => {
  const name = createNoteNameState('Plan.md');
  const written = draftOf(name);
  name.adopt('Deep/Plan.md');
  name.stored(written);
  assert.equal(name.path.known, 'Deep/Plan.md');
  assert.equal(name.adopt('Later/Plan.md'), true);
});

await test('a write after a stored name and a later move states no new name', () => {
  const name = createNoteNameState('Plan.md');
  name.rename('Heading.md');
  name.stored(name.forWrite());
  name.adopt('Deep/Heading.md');
  assert.deepEqual(name.forWrite(), {
    path: 'Deep/Heading.md',
    knownPath: 'Deep/Heading.md',
  });
});

await test('each write names a new name until the store took one', () => {
  const name = createNoteNameState('Plan.md');
  name.rename('Heading.md');
  const first = name.forWrite();
  assert.deepEqual(name.forWrite(), first);
  assert.equal(first.knownPath, 'Plan.md');
});

await test('the copy of a name states each path that the store can hold', () => {
  const name = createNoteNameState('Plan.md');
  const copies = new Map<string, readonly string[]>();
  const keep = () =>
    name.keep(({ path, from }) => {
      copies.set(path, from);
      return () => copies.delete(path);
    });
  keep();
  assert.equal(copies.size, 0);
  name.rename('First.md');
  const first = name.forWrite();
  name.rename('Second.md');
  keep();
  assert.deepEqual([...copies], [['Second.md', ['Plan.md', 'First.md']]]);
  name.stored(first);
  assert.equal(copies.size, 1);
  name.stored(name.forWrite());
  assert.equal(copies.size, 0);
  // The person goes back while the write of the other name runs.
  name.rename('Third.md');
  name.forWrite();
  name.rename('Second.md');
  keep();
  assert.deepEqual([...copies], [['Second.md', ['Second.md', 'Third.md']]]);
});
