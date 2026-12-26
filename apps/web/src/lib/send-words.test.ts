import assert from 'node:assert/strict';
import test from 'node:test';
import {
  sendWordsWith,
  type SendPorts,
  type WordsQueue,
} from './send-words.ts';

const place = { accountId: 'me', workspaceId: 'area' };
type Save = {
  readonly fileId: string;
  readonly state: 'pending' | 'conflict';
};

/** The queue of a device, and `kept`, the notes that wait for an open. */
function device(first: readonly Save[], kept: readonly string[] = []) {
  let saves = first;
  const listeners = new Set<() => void>();
  const queue: WordsQueue = {
    pending: () =>
      Promise.resolve(
        saves.map(({ fileId, state }) => ({
          state,
          input: { revisions: [{ fileId }] },
        })),
      ),
    waitingWords: (_account, _workspace, named) =>
      Promise.resolve(
        kept
          .filter((fileId) => named?.includes(fileId) ?? true)
          .map((fileId) => ({ fileId, sendsAtStart: false })),
      ),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    queue,
    listeners,
    set: (next: readonly Save[]) => {
      saves = next;
      for (const listener of listeners) listener();
    },
  };
}

function send(
  queue: WordsQueue,
  fileIds?: readonly string[],
  ports: Partial<SendPorts> = {},
) {
  return sendWordsWith(queue, place, fileIds, {
    isOnline: () => true,
    saveOpen: () => Promise.resolve(),
    unwritten: () => false,
    write: () => Promise.resolve(),
    limitMs: 60_000,
    ...ports,
  });
}

const plan = { fileId: 'plan', state: 'pending' } as const;

await test('an export waits until the server has the last words', async () => {
  const { queue, set, listeners } = device([]);
  let isDone = false;
  const sent = send(queue, ['plan'], {
    // The save of the open note puts its words in the queue.
    saveOpen: () => {
      set([plan]);
      return Promise.resolve();
    },
  }).finally(() => {
    isDone = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(isDone, false);
  set([]);
  assert.equal(await sent, null);
  assert.equal(listeners.size, 0);
});

await test('the words of another note do not hold the export', async () => {
  const { queue } = device([plan], ['old']);
  assert.equal(await send(queue, ['list']), null);
});

await test('no connection, a refused save or a slow server gives the reason', async () => {
  const waits = device([plan]).queue;
  const refused = device([{ ...plan, state: 'conflict' }]).queue;
  const limitMs = 20;
  const reason = async (...args: Parameters<typeof send>) =>
    (await send(...args))?.reason;
  const nothing = device([]).queue;
  assert.equal(
    await reason(nothing, ['plan'], { isOnline: () => false }),
    'offline',
  );
  assert.equal(await reason(refused, ['plan']), 'refused');
  assert.equal(
    await reason(nothing, ['plan'], { unwritten: () => true }),
    'refused',
  );
  assert.equal(await reason(device([], ['plan']).queue, ['plan']), 'refused');
  assert.equal(await reason(waits, ['plan'], { limitMs }), 'late');
  let isOnline = true;
  const write = () => {
    isOnline = false;
    return Promise.resolve();
  };
  assert.equal(
    await reason(waits, ['plan'], { limitMs, write, isOnline: () => isOnline }),
    'offline',
  );
  assert.equal(
    await reason(nothing, ['plan'], {
      write: () => Promise.reject(new Error('blocked')),
    }),
    'late',
  );
});

await test('in a whole workspace, a refused save does not hide one that can go', async () => {
  const refused = { fileId: 'list', state: 'conflict' } as const;
  const { queue, set } = device([refused, plan], ['trash']);
  const sent = send(queue);
  await new Promise((resolve) => setTimeout(resolve, 20));
  set([refused]);
  assert.equal((await sent)?.reason, 'refused');
  assert.equal(await send(device([], ['trash']).queue), null);
});
