import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { Window } from 'happy-dom';
import type { Workspace } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import { hasTaskWords, recordKey, writeWords } from '../../lib/task-words.ts';
import * as recovery from '../../lib/workspace-recovery.ts';
import { syncTabKey } from '../../pwa/sync-tab.ts';
import { keepDeletedWords } from './deleted-task-words.ts';
import { untouchedDraft } from './row-draft.ts';

const page = new Window({ url: 'https://notes.example/w/team/tasks/inbox' });
for (const [name, value] of Object.entries({
  window: page,
  localStorage: page.localStorage,
  sessionStorage: page.sessionStorage,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });

const team: Workspace = {
  workspaceId: 'team',
  name: 'Team',
  role: 'editor',
  personal: false,
};
const home: Workspace = {
  ...team,
  workspaceId: 'home',
  name: 'Personal',
  personal: true,
};
const water: Task = {
  id: 'water',
  workspaceId: 'team',
  title: 'Water',
  description: '',
  due: null,
  priority: 4,
  assigneeId: null,
  repeat: null,
  revision: 1,
  state: 'open',
  occurrenceId: 'one',
  position: 'a',
  source: null,
  createdBy: 'me',
  createdByGrant: null,
  trashedAt: null,
  trashToken: null,
  reminders: [],
};
const trashed = { ...water, trashedAt: '2026-12-26T00:00:00Z' };

type View = { tasks?: Task[]; queue?: object[]; source?: string };

/** Looks for the words, and answers the message and the text of each note. */
async function look(view: View, fails = false) {
  const notes: string[] = [];
  const store = {
    tasks: {
      readView: () =>
        Promise.resolve({
          tasks: [],
          completions: [],
          queue: [],
          source: 'synced',
          ...view,
        }) as never,
    },
    listHeldPaths: () => Promise.resolve([]),
  };
  const notice = await keepDeletedWords(
    { store, accountId: 'me', workspace: team, workspaces: [team, home] },
    () =>
      Promise.resolve({
        ...recovery,
        keepAsNotes: (from, accountId, old, to, copies) =>
          recovery.keepAsNotes(
            from,
            accountId,
            old,
            to,
            copies,
            undefined,
            (draft) => {
              if (fails) return Promise.reject(new Error('No connection.'));
              notes.push(`${draft.workspaceId} ${draft.path}\n${draft.text}`);
              return Promise.resolve(draft.path);
            },
          ),
      }),
  );
  return { message: notice?.message, notes };
}

const keepEdit = (): boolean =>
  writeWords('me', recordKey('me', 'team', 'edit:water', 'one'), {
    ...untouchedDraft(water, water),
    line: 'Water the plants',
    description: 'Twice a week',
  });

beforeEach(() => {
  page.localStorage.clear();
  page.localStorage.setItem(
    'notesapp.cached-account',
    JSON.stringify({ accountId: 'me' }),
  );
  page.sessionStorage.setItem(syncTabKey, 'one');
  assert.ok(keepEdit());
});

const kept = {
  message: 'Your unsent text is in Personal, in the folder From Team.',
  notes: [
    'home From Team/Water.md\nTask: Water\n\nName: Water the plants\n\nDescription: Twice a week',
  ],
};

await test('the words of a deleted task become a note, one time', async () => {
  assert.deepEqual(await look({ tasks: [trashed] }), kept);
  assert.equal(hasTaskWords('me'), false);
  assert.deepEqual(await look({ tasks: [trashed] }), {
    message: undefined,
    notes: [],
  });
});

await test('a task that is gone for good keeps its name in the note', async () => {
  assert.deepEqual(await look({}), kept);
  assert.equal(hasTaskWords('me'), false);
});

await test('typed steps of a deleted task are in the note', async () => {
  page.localStorage.removeItem(recordKey('me', 'team', 'edit:water', 'one'));
  writeWords('me', recordKey('me', 'team', 'steps:water', 'two'), {
    steps: [{ text: 'Book', words: 'Book the hall' }],
    added: [{ text: 'Pay', known: 0 }],
  });
  const { notes } = await look({ tasks: [trashed] });
  assert.deepEqual(notes, [
    'home From Team/Water.md\nTask: Water\n\nDescription: Book the hall\nPay',
  ]);
  assert.equal(hasTaskWords('me'), false);
});

await test('the words stay with a task that is there or can still come', async () => {
  for (const view of [
    { tasks: [water] },
    { source: 'open' },
    { queue: [{ command: { operation: 'updateTask', taskId: 'water' } }] },
  ]) {
    assert.deepEqual(await look(view), { message: undefined, notes: [] });
    assert.equal(hasTaskWords('me'), true);
  }
});

await test('the words stay on the device when no note can be made', async () => {
  await assert.rejects(look({ tasks: [trashed] }, true), /No connection/);
  assert.equal(hasTaskWords('me'), true);
});
