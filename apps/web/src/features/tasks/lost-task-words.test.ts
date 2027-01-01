import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { Window } from 'happy-dom';
import { configureClient, type Workspace } from '@tidynotebook/api-client';
import type { Task } from '@tidynotebook/core';
import { showAccount } from '../../app/shown-account.ts';
import { hasTaskWords, recordKey, writeWords } from '../../lib/task-words.ts';
import * as recovery from '../../lib/workspace-recovery.ts';
import { syncTabKey } from '../../pwa/sync-tab.ts';
import { keepDeletedWords, wordsOfLostWorkspace } from './lost-task-words.ts';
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
  role: 'owner',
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

type View = Awaited<
  ReturnType<
    Parameters<typeof keepDeletedWords>[0]['store']['tasks']['readView']
  >
>;

/** Looks for the words, and answers the message and the text of each note. */
async function look(
  view: Partial<View>,
  fails = false,
  homeFor = recovery.homeFor,
) {
  const notes: string[] = [];
  const store = {
    tasks: {
      readView: () =>
        Promise.resolve({
          tasks: [],
          queue: [],
          source: 'synced' as const,
          ...view,
        }),
    },
    listHeldPaths: () => Promise.resolve([]),
  };
  const notice = await keepDeletedWords(
    { store, accountId: 'me', workspace: team, workspaces: [team, home] },
    () =>
      Promise.resolve({
        ...recovery,
        homeFor,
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

configureClient('https://notes.invalid', undefined);
showAccount({ accountId: 'me', confirmed: true, recheck: () => {} });
mock.method(globalThis, 'fetch', () =>
  Promise.resolve(
    Response.json({ members: [], memberCount: 1, nextCursor: null }),
  ),
);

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
  const views: readonly Partial<View>[] = [
    { tasks: [water] },
    { source: 'open' },
    {
      queue: [
        {
          command: {
            operation: 'restoreTask',
            taskId: 'water',
            body: {
              mutationId: 'restore',
              deviceId: 'device',
              seenRevision: 1,
            },
          },
        },
      ],
    },
  ];
  for (const view of views) {
    assert.deepEqual(await look(view), { message: undefined, notes: [] });
    assert.equal(hasTaskWords('me'), true);
  }
});

/** Loses the workspace, and answers the message and the text of each note. */
async function lose(removed: boolean, fails = false) {
  const notes: string[] = [];
  const notice = await recovery.recoverWorkspaceAccess(
    {
      workspaceAccessCopies: () => Promise.resolve([]),
      clearWorkspaceAccess: () => Promise.resolve(true),
      listHeldPaths: () => Promise.resolve([]),
    },
    'me',
    team,
    [home],
    removed,
    ({ text }) => Promise.resolve(text),
    wordsOfLostWorkspace,
    (draft) => {
      if (fails) return Promise.reject(new Error('No connection.'));
      notes.push(`${draft.path}\n${draft.text}`);
      return Promise.resolve(draft.path);
    },
  );
  return { message: notice?.message, notes };
}

const keepNew = (): boolean =>
  writeWords('me', recordKey('me', 'team', 'new', 'two'), {
    ...untouchedDraft({ workspaceId: 'team' }),
    line: 'Buy seeds',
    description: 'Red ones',
  });

await test('all words of a lost workspace become notes, one time', async () => {
  keepNew();
  writeWords('me', recordKey('me', 'team', 'lines', 'three'), [
    { line: 'Call Bob', description: '' },
  ]);
  writeWords('me', recordKey('me', 'other', 'new', 'four'), 'stays');
  const { message, notes } = await lose(true);
  assert.equal(message, `You no longer have access to Team. ${kept.message}`);
  assert.deepEqual(notes.toSorted(), [
    'From Team/Buy seeds.md\nTask: Buy seeds\n\nDescription: Red ones',
    'From Team/Call Bob.md\nTask: Call Bob',
    'From Team/Water.md\nTask: Water\n\nName: Water the plants\n\nDescription: Twice a week',
  ]);
  assert.equal(hasTaskWords('me'), true, 'another workspace keeps its words');
  page.localStorage.removeItem(recordKey('me', 'other', 'new', 'four'));
  assert.equal(hasTaskWords('me'), false);
  assert.deepEqual((await lose(true)).notes, []);
});

await test('a new viewer gets the drafts as notes, and the lines stay in their message', async () => {
  writeWords('me', recordKey('me', 'team', 'lines', 'three'), [
    { line: 'Call Bob', description: '' },
  ]);
  const { message, notes } = await lose(false);
  assert.equal(message, kept.message);
  assert.equal(notes.length, 1);
  assert.equal(hasTaskWords('me'), true);
});

await test('the words of a lost workspace stay when no note can be made', async () => {
  await assert.rejects(lose(true, true), /No connection/);
  assert.equal(hasTaskWords('me'), true);
});

await test('the words stay on the device when no note can be made', async () => {
  const safe = {
    message:
      'Your unsent text is safe on this device. The app tries again when you open a task list.',
    notes: [],
  };
  assert.deepEqual(await look({ tasks: [trashed] }, true), safe);
  const noHome = () => Promise.reject(new Error('No workspace.'));
  for (const task of [trashed, { ...water, state: 'completed' as const }])
    assert.deepEqual(await look({ tasks: [task] }, false, noHome), safe);
  assert.equal(hasTaskWords('me'), true);
});

await test('the words of a completed task become a note, but its steps stay', async () => {
  const steps = recordKey('me', 'team', 'steps:water', 'two');
  writeWords('me', steps, { steps: [], added: [{ text: 'Pay' }] });
  assert.deepEqual(
    await look({ tasks: [{ ...water, state: 'completed' }] }),
    kept,
  );
  assert.deepEqual(
    Array.from(
      { length: page.localStorage.length },
      (_, at) => page.localStorage.key(at) ?? '',
    ).filter((key) => key.includes('task-words')),
    [steps],
  );
});

await test('a record that this version cannot read stays on the device', async () => {
  page.localStorage.removeItem(recordKey('me', 'team', 'edit:water', 'one'));
  writeWords('me', recordKey('me', 'team', 'edit:water', 'two'), 'later');
  writeWords('me', recordKey('me', 'team', 'lines', 'three'), ['later']);
  assert.deepEqual((await look({ tasks: [trashed] })).notes, []);
  assert.deepEqual((await lose(true)).notes, []);
  assert.equal(hasTaskWords('me'), true);
});
