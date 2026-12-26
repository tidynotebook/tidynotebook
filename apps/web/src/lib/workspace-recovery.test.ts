import assert from 'node:assert/strict';
import test, { mock, type TestContext } from 'node:test';
import { configureClient, type Workspace } from '@tidynotebook/api-client';
import { recoveryText, recoveryWords } from '../app/recovery-text.ts';
import { showAccount } from '../app/shown-account.ts';
import {
  homeFor,
  noteLeaving,
  recoverWorkspaceAccess,
} from './workspace-recovery.ts';

// The words have no year only while the day is in the year of the clock.
mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T10:00:00Z') });

const store = {
  workspaceAccessCopies: () => Promise.resolve([]),
  clearWorkspaceAccess: () => Promise.resolve(true),
  listHeldPaths: () => Promise.resolve([]),
};
const club: Workspace = {
  workspaceId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Bike club',
  role: 'editor',
  personal: false,
};

const messageAfterLoss = async (): Promise<string | undefined> =>
  (
    await recoverWorkspaceAccess(
      store,
      'account',
      club,
      [],
      true,
      recoveryText,
      recoveryWords,
    )
  )?.message;

await test('a person who leaves a workspace reads that they left', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  noteLeaving(club.workspaceId);
  assert.equal(await messageAfterLoss(), 'You left Bike club.');
  assert.equal(
    await messageAfterLoss(),
    'You left Bike club.',
    'two list answers can report one loss',
  );
  t.mock.timers.tick(60_000);
  assert.equal(
    await messageAfterLoss(),
    'You no longer have access to Bike club.',
    'a later loss of the same workspace is not their own act',
  );
});

await test('a leave that failed leaves no mark', async () => {
  noteLeaving(club.workspaceId)();
  assert.equal(
    await messageAfterLoss(),
    'You no longer have access to Bike club.',
  );
});

await test('no workspace is made for text of an account that left the page', async (t) => {
  configureClient('https://notes.invalid', undefined);
  t.after(() => showAccount(null));
  const send = t.mock.method(globalThis, 'fetch', () =>
    Promise.reject(new TypeError('No request may leave.')),
  );
  showAccount({ accountId: 'other', confirmed: true, recheck: () => {} });
  const copy = { identity: 'note', path: 'Plan.md', text: 'Text.' };
  await assert.rejects(
    recoverWorkspaceAccess(
      { ...store, workspaceAccessCopies: () => Promise.resolve([copy]) },
      'account',
      club,
      [],
      true,
      recoveryText,
      recoveryWords,
    ),
    /The account left this page/,
  );
  assert.equal(send.mock.callCount(), 0);
});

await test('a waiting task change becomes a note that a person can read', async (t) => {
  configureClient('https://notes.invalid', undefined);
  showAccount({ accountId: 'account', confirmed: true, recheck: () => {} });
  t.after(() => showAccount(null));
  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(
      Response.json({ members: [], memberCount: 1, nextCursor: null }),
    ),
  );
  const written: string[] = [];
  const home: Workspace = {
    ...club,
    workspaceId: 'home',
    name: 'Personal',
    role: 'owner',
    personal: true,
  };
  await recoverWorkspaceAccess(
    {
      ...store,
      workspaceAccessCopies: () =>
        Promise.resolve([
          {
            identity: 'one',
            path: 'Call the bank',
            text: '{}',
            task: {
              operation: 'createTask',
              body: {
                mutationId: 'create',
                deviceId: 'device',
                id: 'task',
                occurrenceId: 'occurrence',
                position: 'a',
                title: 'Call the bank',
                description: 'Ask for a card',
                due: { date: '2026-12-25', time: '09:00' },
              },
            },
          },
          { identity: 'two', path: 'Plan.md', text: 'My words' },
        ]),
    },
    'account',
    club,
    [home],
    true,
    recoveryText,
    recoveryWords,
    (draft) => {
      written.push(draft.text);
      return Promise.resolve(draft.path);
    },
  );
  assert.deepEqual(written, [
    'Task: Call the bank\n\nDescription: Ask for a card\n\nDeadline: Fri 25 Dec, 09:00',
    'My words',
  ]);
});

const own: Workspace = {
  ...club,
  workspaceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  name: 'My own',
  role: 'owner',
};
const created: Workspace = {
  ...own,
  workspaceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  name: 'Recovered text',
};
const mine: Workspace = {
  ...own,
  workspaceId: 'personal',
  name: 'Personal',
  personal: true,
};

/** Chooses the workspace of the text, with these answers of the server. */
async function chooseHome(
  t: TestContext,
  held: readonly Workspace[],
  {
    list = held,
    members = {},
    makes = true,
  }: {
    readonly list?: readonly Workspace[] | null;
    /**
     * The number of members, or 404 for a workspace that is gone. The server
     * gives no answer for the other workspaces.
     */
    readonly members?: Readonly<Record<string, number>>;
    readonly makes?: boolean;
  } = {},
) {
  configureClient('https://notes.invalid', undefined);
  showAccount({ accountId: 'me', confirmed: true, recheck: () => {} });
  t.after(() => showAccount(null));
  const requests: string[] = [];
  const answer = (value: unknown, status = 200) =>
    Promise.resolve(Response.json(value, { status }));
  const refuse = () => answer({ code: 'unavailable', title: 'No.' }, 503);
  t.mock.method(
    globalThis,
    'fetch',
    (input: Request | URL | string, init?: RequestInit) => {
      const request = new Request(input, init);
      const [, id, part] =
        /workspaces\/([^/]+)\/(members)/.exec(request.url) ?? [];
      requests.push(`${request.method} ${part ?? 'workspaces'}`);
      if (request.method === 'POST')
        return makes ? answer(created, 201) : refuse();
      if (part === undefined)
        return list ? answer({ workspaces: list, nextCursor: null }) : refuse();
      const memberCount = members[id ?? ''];
      if (memberCount === 404)
        return answer({ code: 'not_found', title: 'No.' }, 404);
      return memberCount === undefined
        ? refuse()
        : answer({ members: [], memberCount, nextCursor: null });
    },
  );
  const home = await homeFor('me', held).catch(() => null);
  return { home: home?.workspaceId, requests };
}

await test('kept text goes to the personal workspace of this person', async (t) => {
  const members = { [mine.workspaceId]: 1, [own.workspaceId]: 1 };
  assert.deepEqual(await chooseHome(t, [club, own, mine], { members }), {
    home: mine.workspaceId,
    requests: ['GET members'],
  });
});

await test('kept text goes to a workspace that only this person can see', async (t) => {
  const { home } = await chooseHome(t, [club, own], {
    members: { [club.workspaceId]: 1, [own.workspaceId]: 1 },
  });
  assert.equal(home, own.workspaceId);
});

for (const [name, shared] of [
  ['the role', { role: 'editor' as const }],
  ['the members', { memberCount: 2 }],
] as const)
  await test(`kept text goes to a workspace that only this person can see: ${name}`, async (t) => {
    const { home } = await chooseHome(t, [{ ...mine, ...shared }, own], {
      members: { [mine.workspaceId]: 2, [own.workspaceId]: 1 },
    });
    assert.equal(home, own.workspaceId);
  });

await test('kept text goes to a workspace that only this person can see: an old list', async (t) => {
  const members = { [mine.workspaceId]: 2, [own.workspaceId]: 1 };
  for (const list of [[mine, own], [{ ...mine, memberCount: 2 }, own], [own]]) {
    const { home } = await chooseHome(t, [mine, own], { list, members });
    assert.equal(home, own.workspaceId);
  }
});

await test('kept text gets a new workspace when there is no such one', async (t) => {
  const members = { [mine.workspaceId]: 2, [own.workspaceId]: 2 };
  for (const held of [[club, own], [mine], [club]]) {
    const { home } = await chooseHome(t, held, { members });
    assert.equal(home, created.workspaceId);
  }
});

await test('kept text goes past a workspace that this person lost', async (t) => {
  const members = { [mine.workspaceId]: 404, [own.workspaceId]: 1 };
  const { home } = await chooseHome(t, [mine, own], { members });
  assert.equal(home, own.workspaceId);
});

await test('kept text stays when the server does not say who is in a workspace', async (t) => {
  for (const [held, members] of [
    [[mine, own], { [own.workspaceId]: 1 }],
    [[club, own], {}],
  ] as const) {
    const { home, requests } = await chooseHome(t, held, { members });
    assert.equal(home, undefined);
    assert.equal(requests.includes('POST workspaces'), false);
  }
});

await test('kept text goes to the workspace that another tab made for it', async (t) => {
  const { home, requests } = await chooseHome(t, [club], {
    list: [club, created],
    members: { [created.workspaceId]: 1 },
  });
  assert.equal(home, created.workspaceId);
  assert.equal(requests.includes('POST workspaces'), false);
});

await test('kept text stays when no such workspace can be made', async (t) => {
  for (const answers of [{ makes: false }, { list: null, makes: false }])
    assert.equal((await chooseHome(t, [club, own], answers)).home, undefined);
});

await test('the text of a lost workspace is not written with no place for it', async (t) => {
  await chooseHome(t, [club], { makes: false });
  const copy = { identity: 'note', path: 'Plan.md', text: 'Text.' };
  let cleared = 0;
  await assert.rejects(
    recoverWorkspaceAccess(
      {
        ...store,
        workspaceAccessCopies: () => Promise.resolve([copy]),
        clearWorkspaceAccess: () => {
          cleared += 1;
          return Promise.resolve(true);
        },
      },
      'me',
      own,
      [club],
      true,
      recoveryText,
      recoveryWords,
      () => assert.fail('No note may be written.'),
    ),
  );
  assert.equal(cleared, 0);
});
