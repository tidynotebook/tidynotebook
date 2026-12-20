/** Measures what one device reads and writes locally to stay in sync. */
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import {
  IDBDatabase as FakeDatabase,
  IDBFactory,
  IDBKeyRange as FakeKeyRange,
} from 'fake-indexeddb';
import { getAccount, startSnapshot } from '@tidynotebook/api-client';
import { openLocalStore } from '@tidynotebook/storage-browser';
import {
  createNote,
  createSyncEngine,
  type SyncNotice,
} from '@tidynotebook/sync';
import {
  openNote,
  prepareCorpus,
  saveNote,
  type CorpusNote,
  type OpenNote,
} from './corpus.ts';
import { measure, refusal, type Installation } from './installation.ts';
import { corpusPath, corpusShape } from './samples.ts';

const about = `
Usage: pnpm perf:catch-up [--edits <n>] [--visit <ms>] [--live <ms>]
                          [--deadline <ms>]

Measures what one device reads and writes locally to stay in sync. It runs the
sync engine of this checkout over a fake IndexedDB and asks for a pass on each
change of its queue, as the web application does. A second device makes its
first sync of the corpus, one idle pass and one save. The first device then
writes the edits while the second device is away, and the second device catches
up.

Each result counts the requests of the second device, the bytes of their answers
before compression, and the IndexedDB transactions with the stores that the
write transactions lock. The local times of a fake IndexedDB are not the times
of a browser.

  --edits <n>          The edits that the second device misses, 300 by default.
                       Most go to ten notes. They follow the pace.
  --visit <ms>         Ends the first sync after that time and starts a new
                       engine, as a page that closes early, until the snapshot
                       is active. 0, the default, does not end it.
  --live <ms>          Edits one note that often while the first sync runs. 0,
                       the default, edits none.
  --deadline <ms>      Ends a run that does not catch up, 300000 by default.
`;

type Settings = {
  readonly edits: number;
  readonly visitMs: number;
  readonly liveMs: number;
  readonly deadlineMs: number;
};

/** Names the second device, so that no request of the first one counts. */
const deviceHeader = 'x-measured-device';

/** The notes that most edits go to, as a person edits a few notes often. */
const hotNotes = 10;
/** The note of the live edits. */
const livePath = corpusPath(11);

/** The note of one edit. */
function editedPath(index: number): string {
  return corpusPath(
    index % 10 < 8 ? index % hotNotes : (index * 7919) % corpusShape.notes,
  );
}

async function run(
  installation: Installation,
  settings: Settings,
): Promise<Record<string, unknown>> {
  const { headers, workspaceId } = installation;
  const paths = new Set([
    corpusPath(0),
    livePath,
    ...Array.from({ length: settings.edits }, (_, index) => editedPath(index)),
  ]);
  const corpus = await prepareCorpus(installation, [...paths]);
  const edited = new Map<string, OpenNote>();
  for (const path of paths)
    edited.set(path, await openNote(installation, corpus.note(path).fileId));
  const account = await getAccount({ headers });
  if (account.data === undefined)
    throw new Error(`The account was refused: ${refusal(account)}.`);
  const { accountId } = account.data;

  let counting = false;
  /** The requests of the second device that have no complete answer yet. */
  const inFlight = new Set<symbol>();
  const requests = new Map<string, number>();
  let answerBytes = 0;
  const transactions = { read: 0, write: 0, writeStores: 0 };
  const scenarios: Record<string, unknown>[] = [];
  const requestCount = (): number =>
    [...requests.values()].reduce((sum, count) => sum + count, 0);

  const send = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (!request.headers.has(deviceHeader)) return send(request);
    request.headers.delete(deviceHeader);
    const id = Symbol();
    inFlight.add(id);
    if (counting) {
      const route = new URL(request.url).pathname
        .replace(/[0-9a-f-]{36}/g, ':id')
        .replace(/(?<=\/snapshots\/)[^/]+/, ':id');
      requests.set(route, (requests.get(route) ?? 0) + 1);
    }
    try {
      const answer = await send(request);
      const body = await answer.arrayBuffer();
      if (counting) answerBytes += body.byteLength;
      return new Response(body.byteLength === 0 ? null : body, answer);
    } finally {
      inFlight.delete(id);
    }
  };
  const openTransaction = Reflect.get(FakeDatabase.prototype, 'transaction');
  Reflect.set(
    FakeDatabase.prototype,
    'transaction',
    function (this: IDBDatabase, stores: string | string[], mode?: string) {
      if (counting) {
        if (mode === 'readwrite') {
          transactions.write += 1;
          transactions.writeStores += [stores].flat().length;
        } else transactions.read += 1;
      }
      return Reflect.apply(openTransaction, this, [stores, mode]);
    },
  );
  const tablet = await openLocalStore('https://notes.test', {
    indexedDB: new IDBFactory(),
    IDBKeyRange: FakeKeyRange,
    databaseName: 'tidynotebook-catch-up-tablet',
    deviceId: 'tablet',
  });

  /** The newest change of the workspace, as a new snapshot states it. */
  async function highWater(): Promise<string> {
    await installation.turn();
    const started = await startSnapshot({
      headers,
      path: { workspaceId },
      body: { syncVersion: 1 },
    });
    if (started.data === undefined)
      throw new Error(`A snapshot was refused: ${refusal(started)}.`);
    return started.data.cursor;
  }

  /** Waits until a check holds, or fails the run after the deadline. */
  async function until(
    label: string,
    holds: () => boolean | Promise<boolean>,
  ): Promise<void> {
    const started = performance.now();
    while (!(await holds())) {
      if (performance.now() - started > settings.deadlineMs)
        throw new Error(
          `${label}: no end in ${String(settings.deadlineMs)} ms.`,
        );
      await pause(5);
    }
  }

  let engines = 0;

  /** Runs one engine as the web application does, and answers its stop. */
  function startEngine(announce: (notice: SyncNotice) => void): {
    readonly stop: () => Promise<void>;
  } {
    engines += 1;
    const controller = new AbortController();
    const engine = createSyncEngine(tablet, accountId, workspaceId, {
      ownerId: `tablet-${String(engines)}`,
      headers: () => ({ ...headers, [deviceHeader]: 'tablet' }),
      announce,
    });
    const unsubscribe = tablet.subscribe((change) => {
      if (change.kind === 'queue') engine.requestSync();
    });
    const running = engine.run(controller.signal);
    return {
      stop: async () => {
        unsubscribe();
        controller.abort();
        engine.stop();
        await running;
      },
    };
  }

  /** Runs one scenario and keeps what it cost. */
  async function scenario(
    label: string,
    run: () => Promise<Record<string, unknown>>,
  ): Promise<void> {
    requests.clear();
    answerBytes = 0;
    transactions.read = 0;
    transactions.write = 0;
    transactions.writeStores = 0;
    counting = true;
    const started = performance.now();
    const extra = await run().finally(() => {
      counting = false;
    });
    scenarios.push({
      label,
      elapsedMs: Math.round(performance.now() - started),
      requests: requestCount(),
      answerBytes,
      transactions: { ...transactions },
      byRoute: Object.fromEntries(requests),
      ...extra,
    });
  }

  async function runUntilCurrent(label: string, visit = 0): Promise<void> {
    const target = await highWater();
    await scenario(label, async () => {
      const kinds = new Map<string, number>();
      let current = false;
      const announce = (notice: SyncNotice): void => {
        kinds.set(notice.kind, (kinds.get(notice.kind) ?? 0) + 1);
        if (notice.kind === 'current') current = true;
      };
      const ended = async (): Promise<boolean> => {
        if (!current) return false;
        const cursor = await tablet.readCursor(accountId, workspaceId);
        return cursor !== null && BigInt(cursor) >= BigInt(target);
      };
      const firstStart = performance.now();
      let visits = 0;
      for (let done = false; !done;) {
        visits += 1;
        const engine = startEngine(announce);
        const visitStart = performance.now();
        await until(label, async () => {
          done = await ended();
          return done || (visit > 0 && performance.now() - visitStart > visit);
        });
        await engine.stop();
        if (!done && performance.now() - firstStart > settings.deadlineMs)
          throw new Error(`${label}: no end after ${String(visits)} visits.`);
      }
      return { visits, notices: Object.fromEntries(kinds) };
    });
  }

  /**
   * One save of the second device, until its engine is current again and then
   * has no request open and makes no request for 1 s.
   */
  async function runOneSave(): Promise<void> {
    const note = corpus.note(corpusPath(0));
    let current = false;
    let pushedAt = 0;
    let startedAt = 0;
    const engine = startEngine((notice) => {
      if (notice.kind === 'current') current = true;
      if (notice.kind === 'pushed') {
        pushedAt = performance.now();
        current = false;
      }
    });
    await until('save', () => current && inFlight.size === 0);
    await pause(1000);
    await scenario('one save', async () => {
      const held = await tablet.readCachedNote(
        accountId,
        workspaceId,
        note.fileId,
      );
      if (held === null) throw new Error('The second device lacks the note.');
      startedAt = performance.now();
      await createNote(tablet, {
        accountId,
        workspaceId,
        workingCopyId: randomUUID(),
        fileId: note.fileId,
        baseRevisionId: held.baseRevisionId,
        text: `${held.text}A line of the second device.\n`,
        path: held.path,
        deleted: false,
        sequence: 1,
      });
      let seen = -1;
      let quietSince = performance.now();
      await until('save', () => {
        const total = requestCount();
        if (total !== seen || inFlight.size > 0 || !current || pushedAt === 0) {
          seen = total;
          quietSince = performance.now();
        }
        return performance.now() - quietSince > 1000;
      });
      return { toAcceptedMs: Math.round(pushedAt - startedAt) };
    });
    await engine.stop();
    edited.set(note.path, await openNote(installation, note.fileId));
  }

  /** Writes one edit of the first device, over the edit before it. */
  async function editNote(note: CorpusNote, line: string): Promise<void> {
    const open = edited.get(note.path);
    if (open === undefined) throw new Error(`${note.path} is not open.`);
    await installation.turn();
    edited.set(
      note.path,
      await saveNote(installation, open, `${note.text}${line}\n`),
    );
  }

  /** Fails the run when the second device holds another text of a note. */
  async function checkTexts(): Promise<void> {
    for (const [path, note] of edited) {
      const held = await tablet.readCachedNote(
        accountId,
        workspaceId,
        note.fileId,
      );
      if (held?.text !== note.text)
        throw new Error(`The second device holds another text of ${path}.`);
    }
  }

  try {
    let editing = settings.liveMs > 0;
    const live = (async () => {
      for (let index = 0; editing; index += 1) {
        await pause(settings.liveMs);
        await editNote(corpus.note(livePath), `Live edit ${String(index)}.`);
      }
    })();
    await runUntilCurrent('first sync', settings.visitMs).finally(() => {
      editing = false;
    });
    await live;
    await runUntilCurrent('settle');
    await checkTexts();
    await runUntilCurrent('idle pass');
    await runOneSave();
    for (let index = 0; index < settings.edits; index += 1)
      await editNote(corpus.note(editedPath(index)), `Edit ${String(index)}.`);
    process.stderr.write(`Wrote ${String(settings.edits)} edits.\n`);
    await runUntilCurrent('catch up');
    await checkTexts();
  } finally {
    await tablet.close();
  }
  return { notes: corpus.noteCount, edits: settings.edits, scenarios };
}

await measure({
  about,
  options: {
    edits: { type: 'string', default: '300' },
    visit: { type: 'string', default: '0' },
    live: { type: 'string', default: '0' },
    deadline: { type: 'string', default: '300000' },
  },
  read: (options) => ({
    edits: options.count('edits', 0),
    visitMs: options.count('visit', 0),
    liveMs: options.count('live', 0),
    deadlineMs: options.count('deadline', 1),
  }),
  run,
});
