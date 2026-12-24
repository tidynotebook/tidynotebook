/**
 * Checks of the live rooms with a fake store that answers when the test says
 * so, because a connection can end while its join still reads the store.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { CollaborationStore } from '@tidynotebook/core';
import { createLiveRooms } from './live-rooms.ts';
import { roomKey, type LiveConnection } from './live-rooms/state.ts';

const workspaceId = '00000000-0000-4000-8000-00000000000a';
const fileId = '00000000-0000-4000-8000-00000000000b';
const note = { workspaceId, fileId, epoch: 1, clientId: 7 };

function unused(): never {
  throw new Error('This operation is unused.');
}

function openRooms() {
  let wait: Promise<void> = Promise.resolve();
  let accessReads = 0;
  const store: CollaborationStore = {
    collaboration: async (_actor, _workspace, run) => {
      await wait;
      return run({
        role: unused,
        invitationEnabled: unused,
        seatPreview: unused,
        liveNoteAccess: () =>
          Promise.resolve({
            head: 'head',
            epoch: 1,
            role: 'owner',
            writable: true,
            colorSlot: 0,
          }),
        liveNote: () =>
          Promise.resolve({
            head: 'head',
            epoch: 1,
            role: 'owner',
            writable: true,
            colorSlot: 0,
            bytes: new Uint8Array([0, 0]),
          }),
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
  const rooms = createLiveRooms({
    store,
    noticeAccess: async () => {
      accessReads += 1;
      await wait;
      return [workspaceId];
    },
  });
  const connect = (accountId = 'account') => {
    const sent: string[] = [];
    const connection: LiveConnection = {
      accountId,
      sessionId: 'session',
      name: 'Member',
      emit: ({ kind, reason }) =>
        sent.push([kind, reason].filter(Boolean).join(' ')),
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
    /** Holds every read of the store until the answer runs. */
    hold: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      wait = promise;
      return resolve;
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
