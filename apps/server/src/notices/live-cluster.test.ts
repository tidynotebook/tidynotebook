/**
 * Checks of the room locks of the live cluster. Two server processes share one
 * lock table here, as they share the advisory locks of the database.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { CollaborationStore } from '@tidynotebook/core';
import { createLiveCluster } from './live-cluster.ts';
import type { LiveConnection } from './live-rooms/state.ts';

const workspaceId = '00000000-0000-4000-8000-00000000000a';
const fileId = '00000000-0000-4000-8000-00000000000b';

function unused(): never {
  throw new Error('This operation is unused.');
}

function turn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

type Bus = Set<(message: unknown) => void>;

/** With a shared `bus`, the processes also get the messages of each other. */
function openProcess(locks: Map<string, symbol>, bus: Bus = new Set()) {
  const self = Symbol('process');
  const reads: (() => void)[] = [];
  const relay = { fails: false };
  let receive = (_message: unknown): void => {};
  bus.add((message) => receive(message));
  const access = {
    head: 'head',
    epoch: 1,
    role: 'owner' as const,
    writable: true,
    colorSlot: 0,
  };
  const store: CollaborationStore = {
    collaboration: async (_actor, _workspace, run) => {
      await new Promise<void>((resolve) => reads.push(resolve));
      return run({
        role: unused,
        invitationEnabled: unused,
        seatPreview: unused,
        liveNoteAccess: () => Promise.resolve(access),
        liveNote: () =>
          Promise.resolve({ ...access, bytes: new Uint8Array([0, 0]) }),
        bindNoteClient: () => Promise.resolve(true),
        memberOverview: unused,
        members: unused,
        changeMember: unused,
        member: unused,
        invites: unused,
        inspectInvite: unused,
        createInvite: unused,
        adminInvite: unused,
        answerInvite: unused,
      });
    },
  };
  const cluster = createLiveCluster({
    databaseUrl: '',
    seal: { seal: (value) => value, open: (value) => value },
    store,
    noticeAccess: () => Promise.resolve([workspaceId]),
    openRelay: (_url, _seal, dispatch) => {
      receive = dispatch;
      return {
        start: () => {},
        listening: () => true,
        hasPeers: () => Promise.resolve(false),
        owns: (room) => locks.get(room) === self,
        acquire: async (room) => {
          await Promise.resolve();
          if (relay.fails) throw new Error('The lock did not answer.');
          if (!locks.has(room)) locks.set(room, self);
          return locks.get(room) === self;
        },
        release: (room) => {
          if (locks.get(room) === self) locks.delete(room);
        },
        post: (message) => {
          for (const deliver of bus) deliver(message);
          return Promise.resolve();
        },
        close: () => Promise.resolve(),
      };
    },
  });
  const connect = (accountId: string, clientId: number) => {
    const sent: string[] = [];
    const connection: LiveConnection = {
      accountId,
      sessionId: 'session',
      name: 'Member',
      emit: ({ kind }) => sent.push(String(kind)),
    };
    return {
      sent,
      message: {
        workspaceId,
        fileId,
        epoch: 1,
        clientId,
        roomId: accountId,
      },
      join: () =>
        cluster.handle(connection, 'joinNote', {
          workspaceId,
          fileId,
          epoch: 1,
          clientId,
          roomId: accountId,
        }),
      close: () => cluster.remove(connection),
    };
  };
  return {
    connect,
    relay,
    /** Ends the oldest read of the store that waits. */
    answer: () => reads.shift()?.(),
    receive: (message: unknown) => receive(message),
    /** A save of the note, so the next read brings its document. */
    saveNewHead: () => {
      access.head = 'next head';
    },
  };
}

await test('a closed join keeps the lock for the join that still runs', async () => {
  const locks = new Map<string, symbol>();
  const one = openProcess(locks);
  const two = openProcess(locks);
  const closed = one.connect('closed', 7);
  const stays = one.connect('stays', 8);
  const first = closed.join();
  const second = stays.join();
  await turn();
  closed.close();
  one.answer();
  await first;
  one.answer();
  await second;
  assert.deepEqual(stays.sent, ['noteJoined']);

  const other = two.connect('other', 9);
  const third = other.join();
  await turn();
  two.answer();
  await third;
  assert.deepEqual(other.sent, [], 'the second process opened its own room');

  stays.close();
  assert.equal(locks.size, 0);
});

await test('a close while the lock is asked for keeps it for the other join', async () => {
  const locks = new Map<string, symbol>();
  const one = openProcess(locks);
  const closed = one.connect('closed', 7);
  const stays = one.connect('stays', 8);
  const second = stays.join();
  const first = closed.join();
  closed.close();
  await first;
  await turn();
  one.answer();
  await second;
  assert.deepEqual(stays.sent, ['noteJoined']);
  assert.equal(locks.size, 1);
});

await test('the last member that leaves keeps the lock for a join that runs', async () => {
  const locks = new Map<string, symbol>();
  const one = openProcess(locks);
  const leaves = one.connect('leaves', 7);
  const first = leaves.join();
  await turn();
  one.answer();
  await first;
  const stays = one.connect('stays', 8);
  const second = stays.join();
  await turn();
  leaves.close();
  one.saveNewHead();
  one.answer();
  await second;
  assert.deepEqual(stays.sent, ['noteJoined']);
  assert.equal(locks.size, 1);
});

await test('a join from another process keeps the lock when the last member leaves', async () => {
  const locks = new Map<string, symbol>();
  const one = openProcess(locks);
  const leaves = one.connect('leaves', 7);
  const first = leaves.join();
  await turn();
  const [key] = locks.keys();
  one.receive({
    mode: 'in',
    gateway: 'other',
    connectionId: 'remote',
    accountId: 'remote',
    sessionId: 'session',
    name: 'Member',
    kind: 'joinNote',
    key,
    message: leaves.message,
  });
  await turn();
  leaves.close();
  one.answer();
  await first;
  await turn();
  assert.equal(locks.size, 1);
  one.answer();
  await turn();
  assert.equal(locks.size, 1);
  one.receive({
    mode: 'in',
    gateway: 'other',
    connectionId: 'remote',
    kind: 'close',
  });
  await turn();
  assert.equal(locks.size, 0);
});

await test('a room lock that does not answer stops only its note', async () => {
  const locks = new Map<string, symbol>();
  const server = openProcess(locks);
  const tab = server.connect('tab', 7);
  server.relay.fails = true;
  await tab.join();
  assert.deepEqual(tab.sent, ['noteStopped']);

  server.relay.fails = false;
  const again = tab.join();
  await turn();
  server.answer();
  await again;
  assert.deepEqual(tab.sent, ['noteStopped', 'noteJoined']);
});

await test('a failed second join also ends the member in the other process', async () => {
  const locks = new Map<string, symbol>();
  const bus: Bus = new Set();
  const one = openProcess(locks, bus);
  const two = openProcess(locks, bus);
  const holds = one.connect('holds', 7);
  const first = holds.join();
  await turn();
  one.answer();
  await first;
  const tab = two.connect('tab', 8);
  await tab.join();
  await turn();
  one.answer();
  await turn();
  assert.deepEqual(tab.sent, ['noteJoined']);
  holds.close();
  assert.equal(locks.size, 1);

  two.relay.fails = true;
  await tab.join();
  await turn();
  assert.deepEqual(tab.sent, ['noteJoined', 'noteStopped']);
  assert.equal(locks.size, 0, 'the other process still has the member');
});

await test('a late answer to the first join does not follow a failed second join', async () => {
  const locks = new Map<string, symbol>();
  const bus: Bus = new Set();
  const one = openProcess(locks, bus);
  const two = openProcess(locks, bus);
  const holds = one.connect('holds', 7);
  const first = holds.join();
  await turn();
  one.answer();
  await first;
  const tab = two.connect('tab', 8);
  await tab.join();
  await turn();
  two.relay.fails = true;
  await tab.join();
  one.answer();
  await turn();
  assert.deepEqual(tab.sent, ['noteStopped']);

  two.relay.fails = false;
  await tab.join();
  await turn();
  one.answer();
  await turn();
  assert.deepEqual(tab.sent, ['noteStopped', 'noteJoined']);
});
