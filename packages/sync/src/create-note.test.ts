/** Making a note queues its create at once. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createNote, type NoteCreationStore } from './create-note.ts';
import type { Draft } from './local-port.ts';
import { LocalStorageError } from './local-port.ts';

const draft: Draft = {
  accountId: 'account-1',
  workspaceId: 'workspace-1',
  workingCopyId: 'working-1',
  fileId: 'file-1',
  baseRevisionId: null,
  text: '# Today\n',
  path: 'Daily notes/2026-09-25.md',
  deleted: false,
  sequence: 1,
};

/** A store that records each call, and fails the checkpoint when asked. */
function recordingStore(failCheckpoint: boolean): {
  readonly store: NoteCreationStore;
  readonly calls: string[];
  readonly checkpointed: Draft[];
} {
  const calls: string[] = [];
  const checkpointed: Draft[] = [];
  const store: NoteCreationStore = {
    checkpoint: (saved, message) => {
      calls.push(`checkpoint ${saved.workingCopyId} ${String(message)}`);
      if (failCheckpoint)
        return Promise.reject(new LocalStorageError('quota', 'full'));
      checkpointed.push(saved);
      return Promise.resolve(null);
    },
  };
  return { store, calls, checkpointed };
}

await test('a new note queues its create with its first version', async () => {
  const { store, calls, checkpointed } = recordingStore(false);
  await createNote(store, draft);
  assert.deepEqual(calls, ['checkpoint working-1 null']);
  assert.deepEqual(checkpointed, [draft]);
});

await test('a failed checkpoint reports the failure', async () => {
  const { store, calls } = recordingStore(true);
  await assert.rejects(
    createNote(store, draft),
    (failure: unknown) =>
      failure instanceof LocalStorageError && failure.kind === 'quota',
  );
  assert.deepEqual(calls, ['checkpoint working-1 null']);
});
