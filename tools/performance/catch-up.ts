/**
 * Measures how long a device that is days behind takes to catch up.
 *
 * Usage: `node tools/performance/catch-up.ts --notes 200 --edits 3000
 * --rtt 60`. One device writes `--edits` saves over `--notes` notes while a
 * second device is away. The second device then runs the default engine over
 * a fake IndexedDB until it holds the high-water cursor of the workspace.
 * `--rtt` adds that many milliseconds to each request, as a network would.
 * `--deadline` ends a run that does not catch up, 300000 ms by default.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { IDBFactory, IDBKeyRange as FakeKeyRange } from 'fake-indexeddb';
import {
  configureClient,
  createFile,
  getAccount,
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
import { createSyncEngine, type SyncNotice } from '@tidynotebook/sync';
import {
  createDisposableDatabase,
  openSession,
} from '../../tests/support/database.ts';
import {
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
let counting = false;
const requests = new Map<string, number>();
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
    app.addHook('onRequest', async (request) => {
      if (!counting) return;
      const route = request.url
        .replace(/\?.*$/, '')
        .replace(/[0-9a-f-]{36}/g, ':id');
      requests.set(route, (requests.get(route) ?? 0) + 1);
      if (rttMs > 0) await new Promise((resolve) => setTimeout(resolve, rttMs));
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
  const text = `# Note ${String(index)}\n\n${paragraph.repeat(20)}\n`;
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

async function runUntilCurrent(label: string): Promise<void> {
  const target = await highWater();
  const notices: SyncNotice[] = [];
  let applyMs = 0;
  let pages = 0;
  const apply = tablet.applyRemoteChanges.bind(tablet);
  tablet.applyRemoteChanges = async (...args) => {
    const started = performance.now();
    try {
      await apply(...args);
    } finally {
      applyMs += performance.now() - started;
      pages += 1;
    }
  };
  requests.clear();
  counting = true;
  const controller = new AbortController();
  const engine = createSyncEngine(tablet, accountId, workspaceId, {
    ownerId: `tablet-${label}`,
    headers: () => headers,
    announce: (notice) => notices.push(notice),
  });
  const started = performance.now();
  let settled = false;
  const running = engine.run(controller.signal).finally(() => {
    settled = true;
  });
  let elapsed: number;
  try {
    for (;;) {
      const cursor = await tablet.readCursor(accountId, workspaceId);
      if (cursor !== null && BigInt(cursor) >= BigInt(target)) break;
      if (settled) throw new Error(`${label}: the engine stopped early.`);
      if (performance.now() - started > deadlineMs)
        throw new Error(`${label}: no catch-up in ${String(deadlineMs)} ms.`);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    elapsed = performance.now() - started;
  } finally {
    counting = false;
    controller.abort();
    engine.stop();
    await running;
    tablet.applyRemoteChanges = apply;
  }
  const total = [...requests.values()].reduce((sum, count) => sum + count, 0);
  process.stdout.write(
    JSON.stringify(
      {
        label,
        notes: noteCount,
        edits: editCount,
        rttMs,
        elapsedMs: Math.round(elapsed),
        localApplyMs: Math.round(applyMs),
        feedPages: pages,
        requests: total,
        byRoute: Object.fromEntries(requests),
        snapshots: notices.filter((n) => n.kind === 'snapshot-activated')
          .length,
      },
      null,
      2,
    ) + '\n',
  );
}

try {
  await runUntilCurrent('first sync');
  const seedStarted = performance.now();
  for (let index = 0; index < editCount; index += 1) {
    // People edit a few notes many times, so most saves go to a small set.
    const note =
      notes[index % 10 < 8 ? index % hotNotes : (index * 7919) % notes.length];
    if (note === undefined) throw new Error('No note.');
    const text = `${note.text}Edit ${String(index)}.\n`;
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
  process.stderr.write(
    `seeded ${String(editCount)} edits in ${String(Math.round(performance.now() - seedStarted))} ms\n`,
  );
  await runUntilCurrent('catch up');
} finally {
  await tablet.close();
  await server.close();
  await content.close();
  await attachments.close();
  await identity.close();
  await database.destroy();
  await rm(storageRoot, { recursive: true, force: true });
}
