import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalStorageError, type Draft } from '@tidynotebook/sync';
import { moveToNewNote } from './move-to-new-note.ts';

type Setup = { readonly failure?: Error; readonly isChanged?: boolean };

async function move(text: string, { failure, isChanged = false }: Setup = {}) {
  const steps: string[] = [];
  const saved: Draft[] = [];
  const result = await moveToNewNote(
    {
      listHeldPaths: () =>
        Promise.resolve([{ fileId: 'a', path: 'Home/Garden.md' }]),
      checkpoint: async (draft) => {
        await Promise.resolve();
        if (failure !== undefined) throw failure;
        saved.push(draft);
        steps.push('saved');
        return null;
      },
    },
    {
      accountId: 'account',
      workspaceId: 'workspace',
      path: 'Home/Year.md',
      moving: {
        text,
        replace: (link) => {
          steps.push(link);
          return !isChanged;
        },
      },
    },
  );
  return { steps, result, draft: saved[0] };
}

await test('the text leaves the note after the new one is on the device', async () => {
  const { steps, result, draft } = await move('## Garden\n\nroses');
  assert.deepEqual(steps, ['saved', '[Garden 2](Garden%202.md)']);
  assert.equal(draft?.path, 'Home/Garden 2.md');
  assert.equal(draft.text, '## Garden\n\nroses');
  assert.equal(result.fileId, draft.fileId);
  assert.equal(
    result.message,
    'Moved to "Garden 2". A link is in its place. If you undo, the text comes back and the new note stays.',
  );
});

await test('the text stays when the device cannot save the new note', async () => {
  for (const [failure, start] of [
    [new LocalStorageError('quota', 'full'), 'This device is full'],
    [new Error('closed'), 'The new note could not be saved'],
  ] as const) {
    const { steps, result } = await move('roses', { failure });
    assert.deepEqual(steps, []);
    assert.equal(result.fileId, null);
    assert.equal(result.isMoved, false);
    assert.ok(result.message.startsWith(start));
  }
});

await test('a note that changed at that moment keeps the text', async () => {
  const { result, draft } = await move('Buy roses', { isChanged: true });
  assert.equal(draft?.path, 'Home/Buy roses.md');
  assert.equal(result.isMoved, false);
  assert.equal(
    result.message,
    '"Buy roses" has the text. This note changed at that moment, so the text is still here too.',
  );
});
