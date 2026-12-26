import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sendWordsWith,
  type SendPorts,
  type WordsQueue,
} from './send-words.ts';

const place = { accountId: 'me', workspaceId: 'area' };
type Save = {
  readonly id: string;
  readonly fileId: string;
  readonly state: 'pending' | 'conflict';
};
/** The notes with words that no version holds, and whether a start sends them. */
type Words = Readonly<Record<string, boolean>>;

function device(firstSaves: readonly Save[], firstWords: Words = {}) {
  let saves = firstSaves;
  let words = firstWords;
  const accepted = new Set<string>();
  const listeners = new Set<() => void>();
  const queue: WordsQueue = {
    pending: () =>
      Promise.resolve(
        saves.map(({ id, fileId, state }) => ({
          state,
          input: { mutationId: id, revisions: [{ fileId }] },
        })),
      ),
    acceptedSaves: (_account, _workspace, ids) =>
      Promise.resolve(new Set(ids.filter((id) => accepted.has(id)))),
    waitingWords: (_account, _workspace, named) =>
      Promise.resolve(
        Object.entries(words)
          .filter(([fileId]) => named?.includes(fileId) ?? true)
          .map(([fileId, sendsAtStart]) => ({ fileId, sendsAtStart })),
      ),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    queue,
    listeners,
    /** The server accepts each save that leaves, except the `dropped` ones. */
    set: (
      nextSaves: readonly Save[],
      nextWords: Words = {},
      dropped: readonly string[] = [],
    ) => {
      for (const { id } of saves)
        if (!dropped.includes(id) && !nextSaves.some((save) => save.id === id))
          accepted.add(id);
      saves = nextSaves;
      words = nextWords;
      for (const listener of listeners) listener();
    },
  };
}

const openNotes = (...fileIds: readonly string[]) => ({
  saveOpen: () =>
    Promise.resolve({ fileIds: new Set(fileIds), isRefused: false }),
});

function send(
  queue: WordsQueue,
  fileIds?: readonly string[],
  ports: Partial<SendPorts> = {},
) {
  return sendWordsWith(queue, place, fileIds, {
    isOnline: () => true,
    ...openNotes(),
    write: () => Promise.resolve([]),
    limitMs: 60_000,
    ...ports,
  });
}

/** Whether `sent` still waits after the reads that are on their way. */
async function waits(sent: Promise<unknown>): Promise<boolean> {
  const pause = new Promise((resolve) => setTimeout(resolve, 20, 'waits'));
  return (await Promise.race([sent, pause])) === 'waits';
}

const plan = { id: 'one', fileId: 'plan', state: 'pending' } as const;
const refusal = { id: 'no', fileId: 'list', state: 'conflict' } as const;

await test('an export waits until the server has the last words', async () => {
  const { queue, set, listeners } = device([]);
  const sent = send(queue, ['plan'], {
    saveOpen: () => {
      set([plan]);
      return openNotes('plan').saveOpen();
    },
  });
  assert.equal(await waits(sent), true);
  set([]);
  assert.equal(await sent, null);
  assert.equal(listeners.size, 0);
});

await test('a person who types on does not hold the export', async () => {
  const typed = { plan: true };
  const { queue, set } = device([plan], typed);
  const sent = send(queue, ['plan'], openNotes('plan'));
  assert.equal(await waits(sent), true);
  set([plan, { ...plan, id: 'two' }], typed);
  assert.equal(await waits(sent), true);
  set([{ ...plan, id: 'two' }], typed);
  assert.equal(await sent, null);
});

await test('the words of closed notes go first, also from another tab', async () => {
  const { queue, set } = device([], { plan: true, list: true });
  const sent = send(queue, ['plan', 'list'], {
    write: (owed) => {
      assert.deepEqual(owed, ['plan', 'list']);
      set([plan], { list: true });
      return Promise.resolve(['list']);
    },
  });
  assert.equal(await waits(sent), true);
  set([plan, { ...plan, id: 'two', fileId: 'list' }]);
  assert.equal(await waits(sent), true);
  set([]);
  assert.equal(await sent, null);
});

await test('the words of another note do not hold the export', async () => {
  const { queue } = device([plan], { old: false });
  assert.equal(await send(queue, ['list']), null);
});

await test('no connection, a refused save or a slow server gives the reason', async () => {
  const limitMs = 20;
  const reason = async (
    { queue }: ReturnType<typeof device>,
    ports?: Partial<SendPorts>,
  ) => (await send(queue, ['plan'], ports))?.reason;
  const offline = { isOnline: () => false };
  assert.equal(await reason(device([]), offline), 'offline');
  const conflict = { ...plan, state: 'conflict' } as const;
  assert.equal(await reason(device([conflict])), 'refused');
  assert.equal(await reason(device([], { plan: false })), 'refused');
  // A closed note whose name another note has gets no version.
  assert.equal(await reason(device([], { plan: true })), 'refused');
  const noVersion = () =>
    Promise.resolve({ fileIds: new Set(['plan']), isRefused: true });
  assert.equal(await reason(device([]), { saveOpen: noVersion }), 'refused');
  assert.equal(await reason(device([plan]), { limitMs }), 'late');
  const blocked = () => Promise.reject(new Error('blocked'));
  assert.equal(await reason(device([]), { saveOpen: blocked }), 'late');
  let isOnline = true;
  const lost = reason(device([plan]), { limitMs, isOnline: () => isOnline });
  isOnline = false;
  assert.equal(await lost, 'offline');
});

await test('a save that leaves the queue without the server gives no old text', async () => {
  const { queue, set } = device([plan]);
  const sent = send(queue, ['plan']);
  assert.equal(await waits(sent), true);
  // Its words wait in a new save, and the next export asks for that one.
  const next = { ...plan, id: 'two' };
  set([next], {}, ['one']);
  assert.equal((await sent)?.reason, 'late');
  const again = send(queue, ['plan']);
  assert.equal(await waits(again), true);
  set([]);
  assert.equal(await again, null);
});

await test('in a whole workspace, a refused save does not hide one that can go', async () => {
  const { queue, set } = device([refusal, plan], { trash: false });
  const sent = send(queue);
  assert.equal(await waits(sent), true);
  set([refusal], { trash: false });
  assert.equal((await sent)?.reason, 'refused');
  assert.equal(await send(device([], { trash: false }).queue), null);
});
