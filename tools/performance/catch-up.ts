/**
 * Measures what one device reads and writes locally to stay in sync.
 *
 * Usage: `node tools/performance/catch-up.ts --notes 200 --edits 3000
 * --rtt 60`. A second device makes its first sync, one idle pass and one
 * save. The first device then writes `--edits` saves over `--notes` notes
 * while the second device is away, and the second device catches up. It runs
 * the default engine over a fake IndexedDB and asks for a pass on each change
 * of its queue, as the web application does.
 *
 * - `--rtt` adds that many milliseconds to each request, as a network would.
 * - `--kbps` bounds the downlink that all answers share.
 * - `--visit` ends the first sync after that many milliseconds and starts a
 *   new engine, as a page that closes early, until the snapshot is active.
 * - `--lines` sets the length of a note, 20 lines of 51 bytes by default.
 * - `--live <ms>` edits one note that often while the first sync runs.
 * - `--deadline` ends a run that does not catch up, 300000 ms by default.
 *
 * Each result counts the requests of the second device, the bytes of their
 * answers before compression, and the IndexedDB transactions with the stores that the write
 * transactions lock. The local times of a fake IndexedDB are not the times of
 * a browser.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import {
  IDBDatabase as FakeDatabase,
  IDBFactory,
  IDBKeyRange as FakeKeyRange,
} from 'fake-indexeddb';
import {
  configureClient,
  createFile,
  getAccount,
  getFile,
  getRevision,
  listWorkspaces,
  updateFile,
} from '@tidynotebook/api-client';
import {
  bootstrapOwner,
  createAuth,
  createAuthPool,
  createAuthProtocol,
  createHandlers,
  createIdentityAdapter,
  loadServerConfig,
  sessionAllowedBy,
} from '@tidynotebook/server';
import {
  createDocumentService,
  openAttachmentStore,
  openFileObjectStore,
  openIdentityStore,
  openWorkspaceStore,
} from '@tidynotebook/storage-server';
import { openLocalStore } from '@tidynotebook/storage-browser';
import {
  createNote,
  createSyncEngine,
  type SyncNotice,
} from '@tidynotebook/sync';
import {
  createDisposableDatabase,
  openSession,
} from '../../tests/support/database.ts';
import {
  documentOf,
  emptyDocument,
  saveOf,
  type TestDocument,
} from '../../tests/support/documents.ts';
import { startTestServer } from '../../tests/support/server.ts';
import { signInForSetup } from '../../tests/support/session.ts';

function numberArgument(name: string, fallback: number): number {
  const at = process.argv.indexOf(name);
  if (at === -1) return fallback;
  const value = Number(process.argv[at + 1]);
  if (!Number.isFinite(value) || value < 0)
    throw new Error(`${name} takes a number.`);
  return value;
}

const noteCount = numberArgument('--notes', 200);
const editCount = numberArgument('--edits', 3000);
const rttMs = numberArgument('--rtt', 0);
const deadlineMs = numberArgument('--deadline', 300_000);
const kbps = numberArgument('--kbps', 0);
const visitMs = numberArgument('--visit', 0);
const lineCount = numberArgument('--lines', 20);
const liveMs = numberArgument('--live', 0);
if (editCount > 0 && noteCount < 1)
  throw new Error('--edits needs at least one note.');
/** The notes that most saves go to, as a person edits a few notes often. */
const hotNotes = Math.min(10, noteCount);

const database = await createDisposableDatabase();
const storageRoot = await mkdtemp(join(tmpdir(), 'tidynotebook-catch-up-'));
const identity = openIdentityStore(database.runtimeUrl);
const content = openWorkspaceStore(
  database.runtimeUrl,
  createDocumentService(),
  { poolSize: 4 },
);
const attachments = openAttachmentStore(
  database.runtimeUrl,
  openFileObjectStore(storageRoot),
  { poolSize: 4 },
);
const environment = {
  TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
  TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
  TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
  TIDYNOTEBOOK_STORAGE_ROOT: storageRoot,
  TIDYNOTEBOOK_AUTH_SECRET: 'catch-up-secret-value-0123456789abcdef',
  TIDYNOTEBOOK_LOG_LEVEL: 'error',
  TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
  TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
  TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
};
const config = loadServerConfig(environment);
const auth = await createAuth(
  config,
  { mail: null, sessionAllowed: sessionAllowedBy(identity) },
  createAuthPool(config),
);
const adapter = createIdentityAdapter({
  auth: auth.auth,
  identity,
  servedOrigins: config.servedOrigins,
});
/** Names the second device, so that no request of the first one counts. */
const deviceHeader = 'x-measured-device';
const isMeasured = (request: {
  readonly headers: Readonly<Record<string, unknown>>;
}): boolean => request.headers[deviceHeader] === 'tablet';
/** The requests of the second device that have no complete answer yet. */
const inFlight = new Set<string>();
let counting = false;
const requests = new Map<string, number>();
let answerBytes = 0;
let linkFreeAt = 0;
const transactions = { read: 0, write: 0, writeStores: 0 };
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
const server = await startTestServer({
  environment,
  handlers: (value) =>
    createHandlers(value, undefined, {
      store: identity,
      content,
      attachments,
    }),
  identity: adapter.resolver,
  protocols: [createAuthProtocol(config, auth.auth)],
  onApp: (app) => {
    app.addHook('onRequest', async (request, reply) => {
      if (isMeasured(request)) {
        inFlight.add(request.id);
        // A visit that ends closes its sockets, and only the raw response
        // then states the end of each request.
        reply.raw.once('close', () => inFlight.delete(request.id));
      }
      if (!counting) return;
      if (isMeasured(request)) {
        const route = request.url
          .replace(/\?.*$/, '')
          .replace(/[0-9a-f-]{36}/g, ':id');
        requests.set(route, (requests.get(route) ?? 0) + 1);
      }
      if (rttMs > 0) await new Promise((resolve) => setTimeout(resolve, rttMs));
    });
    app.addHook('onSend', async (request, _reply, payload) => {
      if (!counting) return payload;
      const size =
        typeof payload === 'string' || Buffer.isBuffer(payload)
          ? Buffer.byteLength(payload)
          : 0;
      if (isMeasured(request)) answerBytes += size;
      // Both devices share the downlink, so each answer takes its time.
      if (kbps > 0) {
        const now = performance.now();
        linkFreeAt = Math.max(linkFreeAt, now) + (size * 8) / kbps;
        await new Promise((resolve) => setTimeout(resolve, linkFreeAt - now));
      }
      return payload;
    });
  },
});
configureClient(server.baseUrl, undefined);

await bootstrapOwner({
  config,
  email: 'catch-up-owner@notes.invalid',
  name: 'Catch Up',
  password: 'owner-password-123456',
});
const cookie = await signInForSetup({
  email: 'catch-up-owner@notes.invalid',
  password: 'owner-password-123456',
});
const headers = { origin: 'http://127.0.0.1', cookie };
const accountId = (await getAccount({ headers })).data?.accountId ?? '';
const workspaceId =
  (await listWorkspaces({ headers })).data?.workspaces[0]?.workspaceId ?? '';

type Note = { fileId: string; head: string; doc: TestDocument; text: string };
const notes: Note[] = [];
const paragraph = 'A line of a note that a person wrote on the phone. ';
for (let index = 0; index < noteCount; index += 1) {
  const fileId = randomUUID();
  const text = `# Note ${String(index)}\n\n${paragraph.repeat(lineCount)}\n`;
  const first = saveOf(emptyDocument(), text);
  const revisionId = randomUUID();
  const created = await createFile({
    headers,
    path: { workspaceId },
    body: {
      fileId,
      path: `notes/note-${String(index)}.md`,
      document: first.save,
      revisionId,
      mutationId: randomUUID(),
      deviceId: 'phone',
    },
  });
  if (created.error !== undefined)
    throw new Error(JSON.stringify(created.error));
  notes.push({ fileId, head: revisionId, doc: first.document, text });
}

async function highWater(): Promise<string> {
  const session = await openSession(database.migrationUrl);
  try {
    const read = await session.query<{ high: string }>(
      'select max(cursor)::text as high from sync_changes where workspace_id = $1',
      [workspaceId],
    );
    return read[0]?.high ?? '0';
  } finally {
    await session.close();
  }
}

const tablet = await openLocalStore('https://notes.test', {
  indexedDB: new IDBFactory(),
  IDBKeyRange: FakeKeyRange,
  databaseName: 'tidynotebook-catch-up-tablet',
  deviceId: 'tablet',
});

/** Waits until a check holds, or fails the run after the deadline. */
async function until(
  label: string,
  holds: () => boolean | Promise<boolean>,
): Promise<void> {
  const started = performance.now();
  while (!(await holds())) {
    if (performance.now() - started > deadlineMs)
      throw new Error(`${label}: no end in ${String(deadlineMs)} ms.`);
    await new Promise((resolve) => setTimeout(resolve, 5));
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

/** Runs one scenario and prints what it cost. */
async function measure(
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
  const total = [...requests.values()].reduce((sum, count) => sum + count, 0);
  process.stdout.write(
    JSON.stringify(
      {
        label,
        notes: noteCount,
        edits: editCount,
        rttMs,
        elapsedMs: Math.round(performance.now() - started),
        requests: total,
        answerBytes,
        transactions: { ...transactions },
        byRoute: Object.fromEntries(requests),
        ...extra,
      },
      null,
      2,
    ) + '\n',
  );
}

async function runUntilCurrent(label: string, visit = 0): Promise<void> {
  const target = await highWater();
  await measure(label, async () => {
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
      if (!done && performance.now() - firstStart > deadlineMs)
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
  const note = notes[0];
  if (note === undefined) return;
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
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await measure('one save', async () => {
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
      const total = [...requests.values()].reduce((sum, n) => sum + n, 0);
      if (total !== seen || inFlight.size > 0 || !current || pushedAt === 0) {
        seen = total;
        quietSince = performance.now();
      }
      return performance.now() - quietSince > 1000;
    });
    return { toAcceptedMs: Math.round(pushedAt - startedAt) };
  });
  await engine.stop();
  const file = await getFile({
    headers,
    path: { workspaceId, fileId: note.fileId },
  });
  const head = file.data?.headRevisionId ?? '';
  const read = await getRevision({
    headers,
    path: { workspaceId, revisionId: head },
  });
  if (read.data?.document == null)
    throw new Error('The server lost the document of the note.');
  note.head = head;
  note.doc = documentOf(read.data.document);
  note.text = read.data.text ?? note.text;
}

/** Writes one edit of the first device. */
async function editNote(note: Note, text: string): Promise<void> {
  const next = saveOf(note.doc, text);
  const revisionId = randomUUID();
  const updated = await updateFile({
    headers: { ...headers, 'if-match': `"${note.head}"` },
    path: { workspaceId, fileId: note.fileId },
    body: {
      revisionId,
      mutationId: randomUUID(),
      deviceId: 'phone',
      document: next.save,
    },
  });
  if (updated.error !== undefined)
    throw new Error(JSON.stringify(updated.error));
  note.head = revisionId;
  note.doc = next.document;
  note.text = text;
}

/** Fails the run when the second device does not hold the text of each note. */
async function checkTexts(): Promise<void> {
  for (const note of notes) {
    const held = await tablet.readCachedNote(
      accountId,
      workspaceId,
      note.fileId,
    );
    if (held?.text !== note.text)
      throw new Error(
        `The second device holds another text of ${note.fileId}.`,
      );
  }
}

try {
  const busy = notes.at(-1);
  let editing = liveMs > 0;
  const edits = (async () => {
    for (let index = 0; editing && busy !== undefined; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, liveMs));
      await editNote(busy, `${busy.text}Live edit ${String(index)}.\n`);
    }
  })();
  await runUntilCurrent('first sync', visitMs);
  editing = false;
  await edits;
  await runUntilCurrent('settle');
  await checkTexts();
  await runUntilCurrent('idle pass');
  await runOneSave();
  const seedStarted = performance.now();
  for (let index = 0; index < editCount; index += 1) {
    // People edit a few notes many times, so most saves go to a small set.
    const note =
      notes[index % 10 < 8 ? index % hotNotes : (index * 7919) % notes.length];
    if (note === undefined) throw new Error('No note.');
    await editNote(note, `${note.text}Edit ${String(index)}.\n`);
  }
  process.stderr.write(
    `seeded ${String(editCount)} edits in ${String(Math.round(performance.now() - seedStarted))} ms\n`,
  );
  await runUntilCurrent('catch up');
  await checkTexts();
} finally {
  await tablet.close();
  await server.close();
  await content.close();
  await attachments.close();
  await identity.close();
  await database.destroy();
  await rm(storageRoot, { recursive: true, force: true });
}
