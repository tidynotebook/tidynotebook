/**
 * Checks of the live rooms with a fake store that answers when the test says
 * so, because a connection can end while its join still reads the store.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { CollaborationStore } from '@tidynotebook/core';
import {
  createDocumentService,
  decodeNoteSync,
  encodeNoteSync,
} from '@tidynotebook/storage-server';
import { createLiveRooms } from './live-rooms.ts';
import { roomKey, type LiveConnection } from './live-rooms/state.ts';

const workspaceId = '00000000-0000-4000-8000-00000000000a';
const fileId = '00000000-0000-4000-8000-00000000000b';
const note = { workspaceId, fileId, epoch: 1, clientId: 7 };

function unused(): never {
  throw new Error('This operation is unused.');
}

function turn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

const documents = createDocumentService();

function openRooms() {
  let wait: Promise<void> = Promise.resolve();
  let answerWait: Promise<void> = Promise.resolve();
  let accessReads = 0;
  const readable = { ids: [workspaceId] };
  const saved = { head: 'head', bytes: documents.start('') };
  const binding = {
    answer: true,
    member: true,
    enabled: true,
    onBind: () => {},
  };
  const access = () => ({
    head: saved.head,
    epoch: 1,
    role: 'owner' as const,
    writable: true,
    colorSlot: 0,
  });
  const store: CollaborationStore = {
    collaboration: async (_actor, _workspace, run, options) => {
      assert.equal(options?.workspaceLock, false);
      await wait;
      const answers = { access: access(), bytes: saved.bytes };
      await answerWait;
      return run({
        role: unused,
        invitationEnabled: unused,
        liveEnabled: () => Promise.resolve(binding.enabled),
        seatPreview: unused,
        liveNoteAccess: () =>
          Promise.resolve(binding.member ? answers.access : null),
        liveNote: () =>
          Promise.resolve({ ...answers.access, bytes: answers.bytes }),
        bindNoteClient: () => {
          binding.onBind();
          return Promise.resolve(binding.answer);
        },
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
  const rooms = createLiveRooms({
    store,
    noticeAccess: async () => {
      accessReads += 1;
      await wait;
      return readable.ids;
    },
  });
  const connect = (accountId = 'account') => {
    const sent: string[] = [];
    let text = '';
    const connection: LiveConnection = {
      accountId,
      sessionId: 'session',
      name: 'Member',
      emit: ({ kind, reason, payload }) => {
        if (kind === 'noteSync' && typeof payload === 'string') {
          const frame = decodeNoteSync(Buffer.from(payload, 'base64'));
          if (frame?.kind === 'state') {
            const read = documents.readText(frame.bytes);
            assert.ok(read.ok);
            text = read.value;
          }
          return;
        }
        sent.push([kind, reason].filter(Boolean).join(' '));
      },
    };
    return {
      sent,
      connection,
      join: (clientId = note.clientId) =>
        rooms.handle(connection, 'joinNote', {
          ...note,
          clientId,
          roomId: accountId,
        }),
      /** The text that the room gives to a member that holds nothing. */
      roomText: async () => {
        await rooms.handle(connection, 'sendNoteSync', {
          roomId: accountId,
          payload: Buffer.from(
            encodeNoteSync({
              kind: 'vector',
              bytes: documents.stateVector(documents.start('')),
            }),
          ).toString('base64'),
        });
        return text;
      },
      watch: () =>
        rooms.handle(connection, 'watchWorkspacePresence', {
          generation: 1,
          workspaceIds: [workspaceId],
        }),
    };
  };
  return {
    rooms,
    connect,
    hasRoom: () => rooms.hasRoom?.(roomKey({ ...note, roomId: '' })),
    accessReads: () => accessReads,
    readable,
    saved,
    binding,
    /** Holds every read of the store until the answer runs. */
    hold: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      wait = promise;
      return resolve;
    },
    /** Holds each answer about a note after the store read it. */
    holdAnswers: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      answerWait = promise;
      return resolve;
    },
    /** Ends every read of the store with a failure until the next hold. */
    fail: () => {
      wait = Promise.reject(new Error('The store does not answer.'));
      wait.catch(() => {});
    },
    heal: () => {
      wait = Promise.resolve();
    },
  };
}

await test('a connection that ends while it joins leaves no member', async () => {
  const { rooms, connect, hold, hasRoom } = openRooms();
  const closed = connect();
  const answer = hold();
  const joining = closed.join();
  rooms.remove(closed.connection);
  answer();
  await joining;
  assert.deepEqual(closed.sent, []);
  assert.equal(hasRoom(), false);

  const back = connect();
  await back.join();
  assert.deepEqual(back.sent, ['noteJoined']);
});

await test('a join that ends in a room with members leaves only them', async () => {
  const { rooms, connect, hold } = openRooms();
  const other = connect('other');
  await other.join(8);
  const closed = connect();
  const answer = hold();
  const joining = closed.join();
  rooms.remove(closed.connection);
  answer();
  await joining;

  const back = connect();
  await back.join();
  assert.deepEqual(back.sent, ['noteJoined']);
  assert.deepEqual(other.sent, ['noteJoined']);
});

await test('a close at each step of a join leaves no room', async () => {
  for (let steps = 0; steps < 60; steps += 1) {
    const { rooms, connect, hasRoom } = openRooms();
    const closed = connect();
    const joining = closed.join();
    for (let step = 0; step < steps; step += 1) await Promise.resolve();
    rooms.remove(closed.connection);
    await joining;
    assert.equal(hasRoom(), false, `a room is left after step ${steps}`);
  }
});

await test('a join that a reset overtakes stops, so the tab joins again', async () => {
  const { rooms, connect, hold, hasRoom } = openRooms();
  const tab = connect();
  const answer = hold();
  const joining = tab.join();
  rooms.reset();
  answer();
  await joining;
  assert.deepEqual(tab.sent, ['noteStopped unavailable']);
  assert.equal(hasRoom(), false);

  await tab.join();
  assert.deepEqual(tab.sent, ['noteStopped unavailable', 'noteJoined']);
});

await test('a reset at each step of a join leaves no member and no room', async () => {
  for (let steps = 0; steps < 60; steps += 1) {
    const { rooms, connect, hasRoom } = openRooms();
    const tab = connect();
    const joining = tab.join();
    for (let step = 0; step < steps; step += 1) await Promise.resolve();
    rooms.reset();
    await joining;
    assert.equal(tab.sent.at(-1), 'noteStopped unavailable', `step ${steps}`);
    assert.equal(hasRoom(), false, `a room is left after step ${steps}`);
  }
});

await test('a connection that ends while it starts a watch is not read again', async () => {
  const { rooms, connect, hold, accessReads } = openRooms();
  const closed = connect();
  const answer = hold();
  const watching = closed.watch();
  rooms.remove(closed.connection);
  answer();
  await watching;
  const before = accessReads();
  await rooms.refreshPresence?.(workspaceId);
  assert.equal(accessReads(), before);
  assert.deepEqual(closed.sent, []);
});

await test('a watch goes on when the workspace is readable again', async () => {
  const { rooms, connect, readable } = openRooms();
  const { sent, connection, watch } = connect();
  readable.ids = [];
  await watch();
  assert.deepEqual(sent, []);

  readable.ids = [workspaceId];
  await rooms.recheck(connection);
  assert.deepEqual(sent, ['workspacePresence']);
  await rooms.recheck(connection);
  assert.deepEqual(sent, ['workspacePresence']);

  readable.ids = [];
  await rooms.recheck(connection);
  await rooms.refreshPresence?.(workspaceId);
  assert.deepEqual(sent, ['workspacePresence']);
  readable.ids = [workspaceId];
  await rooms.recheck(connection);
  assert.deepEqual(sent, ['workspacePresence', 'workspacePresence']);
});

await test('a watch that starts or goes on tells no other connection', async () => {
  const { rooms, connect, readable } = openRooms();
  const other = connect('other');
  await other.watch();
  const tab = connect();
  await tab.watch();
  assert.deepEqual(tab.sent, ['workspacePresence']);
  assert.deepEqual(other.sent, ['workspacePresence']);

  readable.ids = [];
  await rooms.recheck(tab.connection);
  readable.ids = [workspaceId];
  await rooms.recheck(tab.connection);
  assert.deepEqual(tab.sent, ['workspacePresence', 'workspacePresence']);
  assert.deepEqual(other.sent, ['workspacePresence']);

  await rooms.refreshPresence?.(workspaceId);
  assert.equal(tab.sent.length, 3);
  assert.equal(other.sent.length, 2);
});

await test('a save that commits while a room opens reaches the room', async () => {
  const { rooms, connect, holdAnswers, saved } = openRooms();
  saved.bytes = documents.start('Old');
  const tab = connect();
  const answer = holdAnswers();
  const joining = tab.join();
  await turn();
  saved.head = 'next';
  saved.bytes = documents.start('New');
  rooms.refreshWorkspace?.(workspaceId);
  answer();
  await joining;
  assert.deepEqual(tab.sent, ['noteJoined']);
  assert.match(await tab.roomText(), /New/);
});

await test('a join that the store cannot answer stops only its note', async () => {
  const { connect, fail, heal, hasRoom } = openRooms();
  const tab = connect();
  fail();
  await tab.join();
  assert.deepEqual(tab.sent, ['noteStopped unavailable']);
  assert.equal(hasRoom(), false);

  heal();
  await tab.join();
  fail();
  await tab.join();
  assert.equal(tab.sent.at(-1), 'noteStopped unavailable');
  assert.equal(hasRoom(), false);
});

await test('a refused binding tells what ended from a used client', async () => {
  const { connect, binding } = openRooms();
  binding.answer = false;
  const used = connect();
  await used.join();
  assert.deepEqual(used.sent, ['noteStopped client_id_conflict']);

  binding.onBind = () => (binding.member = false);
  const removed = connect('removed');
  await removed.join();
  assert.deepEqual(removed.sent, ['noteStopped forbidden']);

  binding.member = true;
  binding.onBind = () => (binding.enabled = false);
  const disabled = connect('disabled');
  await disabled.join();
  assert.deepEqual(disabled.sent, ['noteStopped collaboration_off']);
});
