import assert from 'node:assert/strict';
import test from 'node:test';
import { registerOpenNote, saveOpenNotes } from './save-open-notes.ts';

const channelName = 'notesapp-save-open-notes';

await test('each open note saves, and a failed save stops no other', async () => {
  const saved: string[] = [];
  const closeFailing = registerOpenNote(() => Promise.reject(new Error('no')));
  const closeOpen = registerOpenNote(async () => void saved.push('open'));
  const closeClosed = registerOpenNote(async () => void saved.push('closed'));
  closeClosed();
  await saveOpenNotes();
  assert.deepEqual(saved, ['open']);
  closeFailing();
  closeOpen();
  await saveOpenNotes();
  assert.deepEqual(saved, ['open']);
});

await test('a note that another tab has open saves too', async (t) => {
  const { promise: heard, resolve } = Promise.withResolvers<void>();
  const otherTab = new BroadcastChannel(channelName);
  t.after(() => otherTab.close());
  otherTab.onmessage = () => resolve();
  await saveOpenNotes();
  await heard;

  const { promise: saved, resolve: save } = Promise.withResolvers<void>();
  const close = registerOpenNote(async () => save());
  t.after(close);
  otherTab.postMessage(null);
  await saved;
});
