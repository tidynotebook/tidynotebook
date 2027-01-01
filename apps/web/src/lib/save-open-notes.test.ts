import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasUnwrittenWords,
  registerOpenNote,
  saveOpenNotes,
  versionOpenNotes,
} from './save-open-notes.ts';

const channelName = 'notesapp-save-open-notes';

const note = {
  fileId: () => 'plan',
  save: () => Promise.resolve(),
  saveVersion: () => Promise.resolve(true),
  unwritten: () => false,
};

const register = (save: () => Promise<void>): (() => void) =>
  registerOpenNote({ ...note, save });

await test('each open note saves, and a failed save stops no other', async () => {
  const saved: string[] = [];
  const closeFailing = register(() => Promise.reject(new Error('no')));
  const closeOpen = register(async () => void saved.push('open'));
  const closeClosed = register(async () => void saved.push('closed'));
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
  const close = register(async () => save());
  t.after(close);
  otherTab.postMessage(null);
  await saved;
});

await test('a note tells that this device does not hold its words', () => {
  let isWritten = true;
  const save = (): Promise<void> => Promise.resolve();
  const closeWritten = register(save);
  const close = registerOpenNote({ ...note, unwritten: () => !isWritten });
  assert.equal(hasUnwrittenWords(), false);
  isWritten = false;
  assert.equal(hasUnwrittenWords(), true);
  close();
  assert.equal(hasUnwrittenWords(), false);
  closeWritten();
});

await test('an export asks only the notes in it for a version', async (t) => {
  t.after(registerOpenNote(note));
  const full = () => Promise.reject(new Error('full'));
  t.after(
    registerOpenNote({ ...note, fileId: () => 'list', saveVersion: full }),
  );
  const plan = await versionOpenNotes(['plan']);
  assert.deepEqual(plan, { fileIds: new Set(['plan']), isRefused: false });
  assert.equal((await versionOpenNotes(['list'])).isRefused, true);
  assert.equal((await versionOpenNotes()).isRefused, true);
});
