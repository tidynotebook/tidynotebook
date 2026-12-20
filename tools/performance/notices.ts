/** Measures how fast the sync notice stream tells the devices of an account. */
import { setTimeout as pause } from 'node:timers/promises';
import SocketClient from 'ws';
import {
  encodeSyncNoticesMessage,
  readSyncNoticesMessage,
  syncNoticesAddress,
  syncNoticesProtocol,
} from '@tidynotebook/api-client';
import { openNote, prepareCorpus, saveNote } from './corpus.ts';
import { measure, type Installation } from './installation.ts';
import { corpusPath, distribution } from './samples.ts';

const about = `
Usage: pnpm perf:notices [--devices <n>] [--saves <n>]

Measures how fast the sync notice stream tells the devices of an account that a
note changed. No browser is part of it.

- openMs is the time to open the stream of each device and to subscribe it;
- noticeMs is the time from the start of a save until each device has its
  notice, so it holds the save itself. The next save starts after every device
  has its notice;
- saveMs is the time of those saves;
- missed counts the notices that did not arrive in 10 s;
- reconnectMs is the time of the open after every device dropped at once.

  --devices <n>        The streams, 4 by default. A server permits 8 for one
                       account, and the open applications of the account count.
  --saves <n>          The saves, 50 by default.
`;

const noticeTimeoutMs = 10_000;
const openTimeoutMs = 30_000;

type Settings = { readonly devices: number; readonly saves: number };

/** One open stream. `changed` is told of each change notice. */
type Stream = { readonly socket: SocketClient; changed: () => void };

/** Opens one stream and resolves when its subscription is accepted. */
function openStream(installation: Installation): Promise<Stream> {
  const socket = new SocketClient(
    syncNoticesAddress(installation.origin),
    [syncNoticesProtocol],
    {
      headers: { ...installation.gateway, ...installation.headers },
      handshakeTimeout: openTimeoutMs,
    },
  );
  const stream: Stream = { socket, changed: () => {} };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.terminate();
      reject(new Error('A notice stream did not open in time.'));
    }, openTimeoutMs);
    socket.once('unexpected-response', (_request, response) => {
      clearTimeout(timer);
      reject(
        new Error(
          `A notice stream was refused: status ${String(response.statusCode)}.`,
        ),
      );
    });
    socket.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    socket.on('message', (data) => {
      const bytes = Array.isArray(data)
        ? Buffer.concat(data)
        : Buffer.isBuffer(data)
          ? data
          : Buffer.from(data);
      const message = readSyncNoticesMessage(bytes.toString('utf8'));
      if (message?.kind === 'ready')
        socket.send(
          encodeSyncNoticesMessage({
            kind: 'subscribe',
            generation: 1,
            workspaceIds: [installation.workspaceId],
          }),
        );
      if (message?.kind === 'subscribed') {
        clearTimeout(timer);
        resolve(stream);
      }
      if (message?.kind === 'changed') stream.changed();
    });
  });
}

/** Opens every stream at once, and times each one. */
async function openAll(
  installation: Installation,
  count: number,
): Promise<{ readonly streams: readonly Stream[]; readonly times: number[] }> {
  const times: number[] = [];
  const streams = await Promise.all(
    Array.from({ length: count }, async () => {
      const started = performance.now();
      const stream = await openStream(installation);
      times.push(performance.now() - started);
      return stream;
    }),
  );
  return { streams, times };
}

/** Resolves with the time of the next notice, or `null` after the timeout. */
function nextNotice(stream: Stream): Promise<number | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), noticeTimeoutMs);
    stream.changed = () => {
      clearTimeout(timer);
      stream.changed = () => {};
      resolve(performance.now());
    };
  });
}

async function run(
  installation: Installation,
  settings: Settings,
): Promise<Record<string, unknown>> {
  const path = corpusPath(9);
  const corpus = await prepareCorpus(installation, [path]);
  const { fileId, text } = corpus.note(path);
  let note = await openNote(installation, fileId);
  const opened = await openAll(installation, settings.devices);
  let { streams } = opened;
  try {
    const delays: number[] = [];
    const saves: number[] = [];
    let missed = 0;
    for (let save = 0; save < settings.saves; save += 1) {
      await installation.turn();
      const notices = streams.map(nextNotice);
      const started = performance.now();
      note = await saveNote(
        installation,
        note,
        `${text}Save ${String(save)}.\n`,
      );
      saves.push(performance.now() - started);
      for (const at of await Promise.all(notices))
        if (at === null) missed += 1;
        else delays.push(at - started);
      await pause(250);
    }
    for (const { socket } of streams) socket.terminate();
    const again = await openAll(installation, settings.devices);
    ({ streams } = again);
    return {
      devices: settings.devices,
      saves: settings.saves,
      openMs: distribution(opened.times),
      noticeMs: distribution(delays),
      saveMs: distribution(saves),
      missed,
      reconnectMs: distribution(again.times),
    };
  } finally {
    for (const { socket } of streams) socket.terminate();
  }
}

await measure({
  about,
  options: {
    devices: { type: 'string', default: '4' },
    saves: { type: 'string', default: '50' },
  },
  read: (options) => ({
    devices: options.count('devices', 1),
    saves: options.count('saves', 1),
  }),
  run,
});
