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
  encodeNoteAwareness,
  encodeNoteSync,
  updateActors,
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

function openRooms(options: { readonly liveLoad?: number } = {}) {
  let wait: Promise<void> = Promise.resolve();
  let answerWait: Promise<void> = Promise.resolve();
  let accessReads = 0;
  let documentReads = 0;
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
        liveNote: () => {
          documentReads += 1;
          return Promise.resolve({ ...answers.access, bytes: answers.bytes });
        },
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
    ...options,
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
      show: (clientId: number) =>
        rooms.handle(connection, 'sendNoteAwareness', {
          roomId: accountId,
          payload: Buffer.from(
            encodeNoteAwareness([{ clientId, clock: 1, state: {} }]),
          ).toString('base64'),
        }),
      write: (update: Uint8Array) =>
        rooms.handle(connection, 'sendNoteSync', {
          roomId: accountId,
          payload: Buffer.from(
            encodeNoteSync({ kind: 'update', bytes: update }),
          ).toString('base64'),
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
    documentReads: () => documentReads,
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

await test('each join of a page gets the cursors of the others', async () => {
  const { connect } = openRooms();
  const other = connect('other');
  await other.join(8);
  await other.show(8);
  const page = connect();
  await page.join();
  assert.deepEqual(page.sent, ['noteJoined', 'noteAwareness']);
  // A page that had no connection for a moment joins on the same socket.
  await page.join();
  assert.deepEqual(page.sent.slice(2), ['noteJoined', 'noteAwareness']);
  assert.deepEqual(other.sent, ['noteJoined']);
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

/** One note, and the updates of two writers who write at the same place. */
function writersAtOnePlace() {
  const start = documents.start('Text');
  const write = (): Uint8Array => {
    const edited = documents.editRanges(start, [
      { offset: 1, length: 0, text: 'x' },
    ]);
    assert.ok(edited.ok);
    return documents.delta(edited.value.bytes, documents.stateVector(start));
  };
  const [first, second] = [write(), write()];
  const taken = documents.apply(start, first);
  assert.ok(taken.ok);
  const both = documents.apply(taken.value.bytes, second);
  assert.ok(both.ok);
  return { light: taken.value.bytes, second, heavy: both.value.bytes };
}

await test('a note that needs too much work stops the live state of its page', async () => {
  const { connect, saved, hasRoom, documentReads } = openRooms({ liveLoad: 0 });
  const { light, heavy } = writersAtOnePlace();
  saved.bytes = heavy;
  const tabs = ['one', 'two'].map((name) => connect(name));
  for (const tab of tabs) {
    await tab.join();
    assert.deepEqual(tab.sent, ['noteStopped collaboration_off']);
  }
  assert.equal(hasRoom(), false);
  assert.equal(documentReads(), 1);

  saved.head = 'next';
  saved.bytes = light;
  const later = connect('later');
  await later.join();
  assert.deepEqual(later.sent, ['noteJoined']);
});

await test('a note that becomes too much work stops each of its pages', async () => {
  const { rooms, connect, saved, hasRoom, documentReads } = openRooms({
    liveLoad: 0,
  });
  const { light, second, heavy } = writersAtOnePlace();
  saved.bytes = light;
  const [clientId] = updateActors(second).clientIds;
  assert.ok(clientId !== undefined);
  const [writer, reader] = [connect('writer'), connect('reader')];
  await writer.join(clientId);
  await reader.join();
  await writer.write(second);
  // The note itself takes live letters, so the page can join again.
  assert.deepEqual(writer.sent, ['noteJoined', 'noteStopped invalid_update']);
  assert.deepEqual(reader.sent, ['noteJoined']);

  saved.head = 'next';
  saved.bytes = heavy;
  await writer.join(clientId);
  rooms.refreshWorkspace?.(workspaceId);
  await turn();
  await writer.write(second);
  assert.equal(writer.sent.at(-1), 'noteStopped collaboration_off');
  assert.equal(reader.sent.at(-1), 'noteStopped collaboration_off');
  assert.equal(hasRoom(), false);

  const reads = documentReads();
  await reader.join();
  assert.equal(reader.sent.at(-1), 'noteStopped collaboration_off');
  assert.equal(documentReads(), reads);
});

await test('another request runs between two updates of a room', async () => {
  const { connect, saved } = openRooms();
  const { light, second } = writersAtOnePlace();
  saved.bytes = light;
  const [clientId] = updateActors(second).clientIds;
  assert.ok(clientId !== undefined);
  const writer = connect('writer');
  await writer.join(clientId);
  await turn();
  const order: string[] = [];
  setImmediate(() => order.push('other request'));
  await Promise.all(
    ['update 1', 'update 2'].map(async (name) => {
      await writer.write(second);
      order.push(name);
    }),
  );
  assert.deepEqual(order, ['update 1', 'other request', 'update 2']);
});
