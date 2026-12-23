import assert from 'node:assert/strict';
import test from 'node:test';
import { createUnsavedText } from './unsaved-text.ts';

await test('a note that closes takes its state with it', () => {
  const unsaved = createUnsavedText();
  const note = unsaved.writer();
  note.open();
  note.write(true);
  assert.equal(unsaved.held.get(), true);
  note.close();
  assert.equal(unsaved.held.get(), false);
  note.write(true);
  assert.equal(unsaved.held.get(), false);
});

await test('a note that hides still says that its text is not saved', () => {
  const unsaved = createUnsavedText();
  const note = unsaved.writer();
  note.open();
  note.write(true);
  unsaved.hide(true);
  note.close();
  assert.equal(unsaved.held.get(), true);
  note.write(false);
  assert.equal(unsaved.held.get(), false);
  note.write(true);
  unsaved.hide(false);
  note.open();
  note.close();
  assert.equal(unsaved.held.get(), false);
});
