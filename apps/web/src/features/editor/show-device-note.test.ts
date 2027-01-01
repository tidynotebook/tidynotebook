import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalCachedNote, LocalChange } from '@tidynotebook/sync';
import {
  editorStatus,
  editorWaitMs,
  type NoteLoadStatus,
} from '../../lib/note-load-state.ts';
import {
  createDeviceOpens,
  maximumOpenReads,
  type DeviceNoteStore,
  type DeviceRead,
  type WatchedStore,
} from './device-note.ts';
import { showDeviceNote } from './show-device-note.ts';

const identity = {
  accountId: 'account-one',
  workspaceId: 'workspace-one',
  fileId: 'note-one',
};

type Ready = Extract<NoteLoadStatus, { kind: 'ready' }>;

const serverAnswer: Ready = {
  kind: 'ready',
  path: 'Old name.md',
  text: 'text',
  headRevisionId: 'head',
  acceptedRevisionId: 'head',
  sequence: 0,
  isPreview: true,
};

const draft: Ready = {
  ...serverAnswer,
  path: 'New name.md',
  workingCopyId: 'copy',
  sequence: 1,
  isPreview: undefined,
};

const cached: LocalCachedNote = {
  fileId: 'note-one',
  path: 'New name.md',
  text: 'text',
  deleted: false,
  workingCopyId: undefined,
  sequence: 0,
  baseRevisionId: null,
  stale: false,
  acceptedText: null,
  acceptedPath: null,
  acceptedRevisionId: null,
  document: null,
  unversioned: false,
};

/** A loader that shows `shown`, and a store whose reads the test answers. */
function screenOf(shown: NoteLoadStatus, stored: LocalCachedNote = cached) {
  const listeners = new Set<(change: LocalChange) => void>();
  const store: WatchedStore & DeviceNoteStore = {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    readCachedNote: () => Promise.resolve(stored),
    readFileSaveSnapshot: () =>
      Promise.resolve({
        acceptedHeadRevisionId: null,
        awaitsRestore: false,
        deleted: stored.deleted,
        fileId: stored.fileId,
        hasUncheckpointedDraft: false,
        latestDraftSequence: null,
        latestMutationId: null,
        localHeadRevisionId: null,
        path: stored.path,
        queueState: null,
      }),
  };
  let answer: (read: DeviceRead) => void = () => undefined;
  const opens = createDeviceOpens<typeof store>(
    () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
    () => new Promise(() => {}),
  );
  const seen: NoteLoadStatus[] = [];
  let status = shown;
  const take = (next: NoteLoadStatus): void => {
    status = next;
    seen.push(next);
  };
  const isShown = showDeviceNote(store, identity, {
    opens,
    hasLeft: () => false,
    hold: () => {},
    shown: () => editorStatus(status),
    isSameLoad: false,
    show: take,
    keep: take,
  });
  return {
    seen,
    isShown,
    /** Answers the read, after one change of the whole workspace or none. */
    answer: async (read: DeviceRead, isChanged = false): Promise<void> => {
      if (isChanged)
        for (const listener of [...listeners])
          listener({ ...identity, fileId: null, kind: 'file' });
      answer(read);
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    },
  };
}

await test('the editor starts from the draft of the device, not from the server', async () => {
  const { answer, isShown, seen } = screenOf(serverAnswer);
  assert.deepEqual(seen, []);
  await answer(draft);
  assert.equal(await isShown, true);
  assert.deepEqual(seen, [draft]);
});

await test('a busy store opens the draft after its last read', async () => {
  const { answer, isShown, seen } = screenOf(serverAnswer);
  for (let read = 0; read < maximumOpenReads; read += 1)
    await answer(draft, true);
  assert.equal(await isShown, true);
  assert.deepEqual(seen, [draft]);
});

await test('a deletion during the last read shows the deleted note', async () => {
  const { answer, isShown, seen } = screenOf(serverAnswer, {
    ...cached,
    deleted: true,
  });
  for (let read = 0; read < maximumOpenReads; read += 1)
    await answer(draft, true);
  assert.equal(await isShown, true);
  assert.deepEqual(seen.at(-1), { kind: 'deleted', path: 'New name.md' });
});

await test('a restore during the last read shows the note', async () => {
  const { answer, isShown, seen } = screenOf(serverAnswer);
  for (let read = 0; read < maximumOpenReads; read += 1)
    await answer({ kind: 'deleted', path: 'New name.md' }, true);
  assert.equal(await isShown, true);
  assert.equal(seen.at(-1)?.kind, 'ready');
});

await test('a late read opens the draft, and no editor starts before it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const question: Ready = {
    ...draft,
    recovery: {
      workingCopyId: 'copy',
      draftText: 'words of the draft',
      acceptedText: 'text',
      acceptedRevisionId: 'head',
    },
  };
  // A new name, words that the document lacks, and a draft with a question.
  for (const late of [draft, { ...draft, text: 'older words' }, question]) {
    const { answer, isShown, seen } = screenOf(serverAnswer);
    t.mock.timers.tick(editorWaitMs * 10);
    assert.deepEqual(seen, []);
    await answer(late);
    assert.equal(await isShown, true);
    assert.deepEqual(seen, [late]);
  }
});

await test('a late read still shows a deletion', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { answer, seen } = screenOf(serverAnswer);
  t.mock.timers.tick(editorWaitMs * 10);
  await answer({ kind: 'deleted', path: 'New name.md' });
  assert.equal(seen.at(-1)?.kind, 'deleted');
});

await test('the server answer gets its editor when the device lacks the note or cannot read it', async () => {
  for (const [read, isLast] of [
    ['missing', false],
    ['failed', true],
  ] as const) {
    const { answer, isShown, seen } = screenOf(serverAnswer);
    await answer(read);
    assert.equal(await isShown, isLast);
    assert.deepEqual(seen, [{ ...serverAnswer, isPreview: false }]);
  }
});
