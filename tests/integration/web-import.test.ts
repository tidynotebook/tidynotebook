/**
 * The import and export client of the web app against the served routes.
 *
 * Each upload goes from `apps/web/src/features/export/export.ts` through the
 * generated client to a real server. A check that needs a failure the server
 * does not give on demand (a busy server, a lost connection, a gateway page)
 * answers that one request in the browser fetch and passes every other
 * request to the server, so the server state after the failure is real.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  configureClient,
  createOwner,
  listFiles,
  listWorkspaces,
} from '@tidynotebook/api-client';
import { createApp, loadServerConfig } from '@tidynotebook/server';
import {
  completeWithRetries,
  completionRetryDelaysMs,
  downloadName,
  downloadRefusalMessage,
  exportCheckCause,
  exportCheckMessage,
  ImportCancellationPendingError,
  importAll,
  importRefusalMessage,
  importResponse,
  ResumableImportError,
  resumeImport,
  transferFailureMessage,
} from '../../apps/web/src/features/export/export.ts';
import { createDisposableDatabase } from './support/database.ts';
import { storedArchive } from './support/zip.ts';

const database = await createDisposableDatabase();
const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-web-import-'));
const app = await createApp(
  loadServerConfig({
    TIDYNOTEBOOK_ORIGIN: 'http://127.0.0.1',
    TIDYNOTEBOOK_DATABASE_URL: database.runtimeUrl,
    TIDYNOTEBOOK_AUTH_DATABASE_URL: database.authUrl,
    TIDYNOTEBOOK_STORAGE_ROOT: directory,
    TIDYNOTEBOOK_AUTH_SECRET: 'web-import-test-secret-0123456789',
    TIDYNOTEBOOK_LOG_LEVEL: 'silent',
    TIDYNOTEBOOK_MAX_BODY_BYTES: '8388608',
    TIDYNOTEBOOK_MAX_HEADER_BYTES: '16384',
    TIDYNOTEBOOK_REQUEST_TIMEOUT_MS: '60000',
  }),
);
await app.listen({ host: '127.0.0.1', port: 0 });
const bound: string | AddressInfo | null = app.server.address();
if (bound === null || typeof bound === 'string')
  throw new Error('The test server did not bind a TCP port.');
const base = `http://127.0.0.1:${String(bound.port)}`;
configureClient(base, undefined);
const origin = 'http://127.0.0.1';
const created = await createOwner({
  headers: { origin },
  body: { email: 'owner@notes.invalid', password: 'owner-password-123456' },
});
const session = (created.response?.headers.getSetCookie() ?? [])
  .map((value) => value.split(';')[0] ?? '')
  .join('; ');

/** One request as the browser sends it, and an answer that replaces it. */
type Fault = (request: {
  readonly method: string;
  readonly path: string;
  readonly body: string;
}) => Response | undefined;

const serverFetch = globalThis.fetch;
let fault: Fault = () => undefined;
let signedIn = true;
/** Each request of the browser: method and the last part of the path. */
const requests: string[] = [];
/** The import of the last request that names one, and its last part. */
let lastImport = '';
let lastPart: ArrayBuffer | undefined;
// The browser sends the session cookie and the origin of the page. The body
// goes as bytes, so it has its length, as a browser sends a part.
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const body = ['GET', 'HEAD'].includes(request.method)
    ? undefined
    : await request.arrayBuffer();
  const path = new URL(request.url).pathname;
  lastImport = /\/imports\/([0-9a-f-]{36})/.exec(path)?.[1] ?? lastImport;
  if (request.method === 'PUT') lastPart = body;
  requests.push(`${request.method} ${path.split('/').at(-1) ?? ''}`);
  const replaced = fault({
    method: request.method,
    path,
    body: new TextDecoder().decode(body),
  });
  if (replaced !== undefined) return replaced;
  const headers = new Headers(request.headers);
  headers.set('origin', origin);
  if (signedIn) headers.set('cookie', session);
  return serverFetch(request.url, {
    method: request.method,
    headers,
    body: body ?? null,
    signal: request.signal,
  });
};

const workspaceId =
  (await listWorkspaces({})).data?.workspaces[0]?.workspaceId ?? '';
assert.notEqual(workspaceId, '');

/** A problem answer of the server, with its status and code. */
function problem(
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Response {
  return Response.json(
    {
      type: 'about:blank',
      title: code,
      status,
      code,
      requestId: 'browser-test',
      ...extra,
    },
    {
      status,
      headers: { 'content-type': 'application/problem+json', ...headers },
    },
  );
}

let notes = 0;
/** A zip file of one new note. */
function archive(): File {
  notes += 1;
  return new File(
    [
      storedArchive([
        [`note-${String(notes)}.md`, `# Note ${String(notes)}\n`],
      ]),
    ],
    'archive.zip',
  );
}

/**
 * Whether the server still holds the last import, read by sending its part
 * again: an open upload takes it, and a removed one is not found.
 */
async function importOpen(): Promise<boolean> {
  assert.ok(lastPart);
  const answer = await serverFetch(
    `${base}/api/workspaces/${workspaceId}/imports/${lastImport}/parts/1`,
    {
      method: 'PUT',
      headers: {
        origin,
        cookie: session,
        'content-type': 'application/octet-stream',
      },
      body: lastPart,
    },
  );
  assert.ok([200, 404].includes(answer.status), String(answer.status));
  return answer.status === 200;
}

async function noteCount(): Promise<number> {
  return (
    (await listFiles({ path: { workspaceId } })).data?.files.filter(
      (file) => file.kind === 'note',
    ).length ?? 0
  );
}

function reset(): void {
  fault = () => undefined;
  signedIn = true;
  requests.length = 0;
}

try {
  await test('an import of a zip file through the served routes creates its note', async () => {
    const before = await noteCount();
    reset();
    assert.equal((await importAll(workspaceId, archive())).notes, 1);
    assert.deepEqual(requests, ['POST imports', 'PUT 1', 'POST complete']);
    assert.equal(await noteCount(), before + 1);
    assert.equal(await importOpen(), false);
  });

  await test('a transient part error retries that part without restarting the upload', async () => {
    reset();
    const parts: string[] = [];
    let failed = false;
    fault = ({ method, body }) => {
      if (method !== 'PUT') return undefined;
      parts.push(body);
      if (failed) return undefined;
      failed = true;
      return problem(503, 'storage_unavailable', {}, { 'retry-after': '0' });
    };
    assert.equal((await importAll(workspaceId, archive())).notes, 1);
    assert.deepEqual(requests, [
      'POST imports',
      'PUT 1',
      'PUT 1',
      'POST complete',
    ]);
    assert.equal(parts.length, 2);
    assert.equal(parts[0], parts[1]);
  });

  await test('part retry exhaustion resumes at the failed part on the same upload', async () => {
    reset();
    let failures = 0;
    fault = ({ method }) =>
      method === 'PUT' && ++failures <= 4
        ? problem(503, 'storage_unavailable', {}, { 'retry-after': '0' })
        : undefined;
    const failure: unknown = await importAll(workspaceId, archive()).then(
      () => assert.fail('The part must stop the upload.'),
      (error: unknown) => error,
    );
    assert.ok(failure instanceof ResumableImportError);
    assert.equal(await importOpen(), true);
    assert.ok(failure.retry);
    assert.equal((await failure.retry()).notes, 1);
    assert.deepEqual(requests, [
      'POST imports',
      'PUT 1',
      'PUT 1',
      'PUT 1',
      'PUT 1',
      'PUT 1',
      'POST complete',
    ]);
    assert.equal(await importOpen(), false);
  });

  await test('a terminal part refusal deletes the failed upload', async () => {
    reset();
    fault = ({ method }) =>
      method === 'PUT' ? problem(400, 'invalid_request') : undefined;
    await assert.rejects(
      importAll(workspaceId, archive()),
      (error: unknown) =>
        error instanceof Error && !(error instanceof ResumableImportError),
    );
    assert.deepEqual(requests.slice(0, 2), ['POST imports', 'PUT 1']);
    assert.match(requests[2] ?? '', /^DELETE /);
    assert.equal(requests.length, 3);
    assert.equal(await importOpen(), false);
  });

  await test('a file that is not a zip file is refused at completion and its upload is deleted', async () => {
    reset();
    const failure: unknown = await importAll(
      workspaceId,
      new File(['This is text, not a zip file.'], 'archive.zip'),
    ).then(
      () => assert.fail('The server must refuse the file.'),
      (error: unknown) => error,
    );
    assert.ok(failure instanceof Error);
    assert.ok(!(failure instanceof ResumableImportError));
    assert.equal(
      failure.message,
      importRefusalMessage({ code: 'archive_invalid' }),
    );
    assert.equal(transferFailureMessage(failure), failure.message);
    assert.equal(requests.at(-2), 'POST complete');
    assert.match(requests.at(-1) ?? '', /^DELETE /);
    assert.equal(await importOpen(), false);
  });

  for (const [step, closed] of [
    ['part', false],
    ['complete', false],
    ['complete', true],
  ] as const)
    await test(`cleanup after a ${step} refusal retries DELETE only until closure is confirmed (${String(closed)})`, async () => {
      reset();
      let deletes = 0;
      fault = ({ method }) => {
        if (step === 'part' && method === 'PUT')
          return problem(413, 'payload_too_large');
        if (method !== 'DELETE' || ++deletes > 1) return undefined;
        return closed
          ? problem(
              503,
              'storage_unavailable',
              { reason: 'import_closed' },
              { 'retry-after': '0' },
            )
          : problem(429, 'archive_job_running', {}, { 'retry-after': '0' });
      };
      const file =
        step === 'part'
          ? archive()
          : new File(['This is text, not a zip file.'], 'archive.zip');
      await assert.rejects(
        importAll(workspaceId, file),
        (error) =>
          error instanceof Error && !(error instanceof ResumableImportError),
      );
      const cleanup = requests.filter((request) =>
        request.startsWith('DELETE '),
      );
      assert.equal(cleanup.length, 2);
      assert.equal(cleanup[0], cleanup[1]);
      assert.equal(await importOpen(), false);
    });

  await test('a refused upload keeps cancellation available while the closed upload awaits cleanup', async () => {
    reset();
    let deletes = 0;
    fault = ({ method }) => {
      if (method === 'PUT') return problem(413, 'payload_too_large');
      if (method !== 'DELETE' || ++deletes > 4) return undefined;
      return deletes <= 2
        ? problem(429, 'archive_job_running', {}, { 'retry-after': '0' })
        : problem(
            503,
            'storage_unavailable',
            { reason: 'import_closed' },
            { 'retry-after': '0' },
          );
    };
    const failure: unknown = await importAll(workspaceId, archive()).then(
      () => assert.fail('The refused part must stop the upload.'),
      (error: unknown) => error,
    );
    assert.equal(deletes, 2);
    assert.ok(failure instanceof ImportCancellationPendingError);
    assert.equal(await importOpen(), true);
    const pending: unknown = await failure.retryCancellation().then(
      () => assert.fail('The parts still need cleanup.'),
      (error: unknown) => error,
    );
    assert.equal(deletes, 4);
    assert.ok(pending instanceof ImportCancellationPendingError);
    await pending.retryCancellation();
    assert.equal(deletes, 5);
    const cleanup = requests.filter((request) => request.startsWith('DELETE '));
    assert.equal(new Set(cleanup).size, 1);
    assert.equal(await importOpen(), false);
  });

  await test('a refused upload tells the user to sign in when cancellation returns 401', async () => {
    reset();
    fault = ({ method }) => {
      if (method !== 'PUT') return undefined;
      // The session ends before the cleanup, so the server refuses the DELETE.
      signedIn = false;
      return problem(413, 'payload_too_large');
    };
    const failure: unknown = await importAll(workspaceId, archive()).then(
      () => assert.fail('The refused upload must stop.'),
      (error: unknown) => error,
    );
    assert.ok(failure instanceof ImportCancellationPendingError);
    assert.match(failure.message, /Sign in, then retry cancellation/);
    assert.ok(failure.cause instanceof Error);
    assert.equal(
      failure.cause.message,
      importRefusalMessage({ code: 'payload_too_large' }),
    );
    assert.equal(await importOpen(), true);
    signedIn = true;
    await failure.retryCancellation();
    assert.equal(await importOpen(), false);
  });

  for (const retained of [false, true])
    await test(`a path conflict offers a retry only for a retained upload (${String(retained)})`, async () => {
      reset();
      fault = ({ path }) =>
        path.endsWith('/complete')
          ? problem(409, 'path_conflict', {
              ...(retained ? { reason: 'import_retained' } : {}),
            })
          : undefined;
      const failure: unknown = await importAll(workspaceId, archive()).then(
        () => assert.fail('The conflict must stop the import.'),
        (error: unknown) => error,
      );
      assert.ok(failure instanceof Error);
      assert.equal(failure instanceof ResumableImportError, retained);
      if (failure instanceof ResumableImportError) {
        fault = () => undefined;
        assert.equal(
          (await resumeImport(workspaceId, failure.importId)).notes,
          1,
        );
      }
      assert.equal(await importOpen(), false);
    });

  for (const [name, answer] of [
    [
      'a partial import',
      () =>
        problem(503, 'import_incomplete', {
          detail: '1 of 2 files were saved.',
        }),
    ],
    [
      'a gateway timeout',
      () =>
        new Response('<h1>Gateway timeout</h1>', {
          status: 504,
          headers: { 'content-type': 'text/html' },
        }),
    ],
  ] as const)
    await test(`retrying after ${name} completes the same upload`, async () => {
      reset();
      fault = ({ path }) => (path.endsWith('/complete') ? answer() : undefined);
      const failure: unknown = await importAll(workspaceId, archive()).then(
        () => assert.fail('The completion must stop the import.'),
        (error: unknown) => error,
      );
      assert.ok(failure instanceof ResumableImportError);
      fault = () => undefined;
      const before = requests.length;
      assert.equal(
        (await resumeImport(workspaceId, failure.importId)).notes,
        1,
      );
      assert.deepEqual(requests.slice(before), ['POST complete']);
      assert.equal(await importOpen(), false);
    });
} finally {
  globalThis.fetch = serverFetch;
  await app.close();
  await database.destroy();
  await rm(directory, { recursive: true, force: true });
}

await test('each import response rule states the upload state and browser action', () => {
  const cases = [
    ['start', 201, undefined, undefined, 'open', 'accepted'],
    [
      'start',
      413,
      'payload_too_large',
      undefined,
      'previous-open',
      'keep-previous',
    ],
    [
      'start',
      507,
      'storage_full',
      undefined,
      'previous-closed',
      'clear-previous',
    ],
    [
      'start',
      503,
      'storage_unavailable',
      'import_replaced',
      'previous-closed',
      'clear-previous',
    ],
    [
      'start',
      400,
      'invalid_request',
      undefined,
      'previous-open',
      'keep-previous',
    ],
    [
      'start',
      401,
      'unauthenticated',
      undefined,
      'previous-open',
      'keep-previous',
    ],
    ['start', 403, 'forbidden', undefined, 'unknown', 'keep-previous'],
    ['start', 404, 'not_found', undefined, 'unknown', 'keep-previous'],
    [
      'start',
      415,
      'unsupported_media_type',
      undefined,
      'previous-open',
      'keep-previous',
    ],
    ['start', 423, 'account_locked', undefined, 'unknown', 'keep-previous'],
    [
      'start',
      429,
      'archive_job_running',
      undefined,
      'previous-open',
      'keep-previous',
    ],
    [
      'start',
      undefined,
      'transport_failed',
      undefined,
      'unknown',
      'keep-previous',
    ],
    ['part', 200, undefined, undefined, 'open', 'accepted'],
    ['part', 404, 'not_found', undefined, 'closed', 'show-error'],
    ['part', 503, 'storage_unavailable', undefined, 'unknown', 'retry'],
    ['part', 507, 'storage_full', undefined, 'open', 'retry'],
    ['part', 408, 'request_timeout', undefined, 'open', 'retry'],
    ['part', 400, 'invalid_request', undefined, 'open', 'delete'],
    ['part', 413, 'payload_too_large', undefined, 'open', 'delete'],
    ['part', 415, 'unsupported_media_type', undefined, 'open', 'delete'],
    ['part', 401, 'unauthenticated', undefined, 'unknown', 'delete'],
    ['part', 403, 'forbidden', undefined, 'unknown', 'delete'],
    ['part', 423, 'account_locked', undefined, 'open', 'retry'],
    ['part', undefined, 'transport_failed', undefined, 'unknown', 'retry'],
    ['complete', 200, undefined, undefined, 'closed', 'accepted'],
    ['complete', 429, 'archive_job_running', undefined, 'open', 'retry'],
    [
      'complete',
      422,
      'archive_invalid',
      'import_retained',
      'open',
      'offer-retry',
    ],
    ['complete', 507, 'storage_full', undefined, 'open', 'offer-retry'],
    ['complete', 423, 'account_locked', undefined, 'open', 'offer-retry'],
    ['complete', 404, 'not_found', undefined, 'closed', 'show-error'],
    [
      'complete',
      504,
      'unexpected_response',
      undefined,
      'unknown',
      'offer-retry',
    ],
    ['complete', 400, 'invalid_request', undefined, 'unknown', 'delete'],
    ['complete', 401, 'unauthenticated', undefined, 'unknown', 'delete'],
    ['complete', 403, 'forbidden', undefined, 'unknown', 'delete'],
    ['complete', 409, 'path_conflict', undefined, 'unknown', 'delete'],
    ['complete', 413, 'archive_too_large', undefined, 'unknown', 'delete'],
    ['complete', 422, 'archive_invalid', undefined, 'unknown', 'delete'],
    [
      'complete',
      undefined,
      'transport_failed',
      undefined,
      'unknown',
      'offer-retry',
    ],
    ['delete', 200, undefined, undefined, 'closed', 'clear-retry'],
    ['delete', 404, 'not_found', undefined, 'closed', 'clear-retry'],
    ['delete', 503, 'storage_unavailable', 'import_closed', 'closed', 'retry'],
    ['delete', 429, 'archive_job_running', undefined, 'open', 'retry'],
    ['delete', 507, 'storage_full', undefined, 'unknown', 'retry'],
    ['delete', 503, 'storage_unavailable', undefined, 'unknown', 'retry'],
    ['delete', 504, 'unexpected_response', undefined, 'unknown', 'retry'],
    ['delete', undefined, 'transport_failed', undefined, 'unknown', 'retry'],
    ['delete', 400, 'invalid_request', undefined, 'unknown', 'show-error'],
    ['delete', 401, 'unauthenticated', undefined, 'unknown', 'show-error'],
    ['delete', 403, 'forbidden', undefined, 'unknown', 'show-error'],
    ['delete', 423, 'account_locked', undefined, 'unknown', 'show-error'],
  ] as const;
  for (const [step, status, code, reason, state, action] of cases)
    assert.deepEqual(
      importResponse(step, {
        ...(status === undefined
          ? {}
          : { response: new Response(null, { status }) }),
        ...(code === undefined ? {} : { error: { code, reason } }),
      }),
      { state, action },
      `${step} ${String(status)} ${code ?? ''} ${reason ?? ''}`,
    );
});

await test('the download name comes from the encoded form of the header', () => {
  assert.equal(
    downloadName(
      `attachment; filename="Gr__e.md"; filename*=UTF-8''Gr%C3%BC%C3%9Fe.md`,
      'note.md',
    ),
    'Grüße.md',
  );
});

await test('the quoted form is used when no encoded form is there', () => {
  assert.equal(
    downloadName('attachment; filename="plan.md"', 'note.md'),
    'plan.md',
  );
});

await test('a missing or unreadable header falls back to the given name', () => {
  assert.equal(downloadName(null, 'note.md'), 'note.md');
  assert.equal(downloadName('attachment', 'notes.zip'), 'notes.zip');
  assert.equal(
    downloadName(`attachment; filename*=UTF-8''%E0%A4%A`, 'note.md'),
    'note.md',
  );
});

await test('each refusal of an import names its cause and the next step', () => {
  // Issue 243. An archive of more files than the import took read as a
  // content failure, and the person read a general sentence.
  assert.equal(
    importRefusalMessage({ code: 'archive_too_many_files' }),
    'The zip file has more than 65534 files. Put the files in smaller zip files and import each one.',
  );
  assert.equal(
    importRefusalMessage({ code: 'archive_too_large' }),
    `A file in the zip file is larger than Tidy Notebook can take, or all the files together are. Remove the large files or put the files in smaller zip files, then import again.`,
  );
  assert.equal(
    importRefusalMessage({ code: 'archive_invalid' }),
    `This file is not a zip file that Tidy Notebook can read. Make the zip file again and import it.`,
  );
  const messages = [
    'path_conflict',
    'unauthenticated',
    'payload_too_large',
    'archive_too_many_files',
    'archive_too_large',
    'archive_invalid',
    'unsupported_media_type',
    'quota_exceeded',
    'storage_unavailable',
    'import_commit_unknown',
    'unrenderable_note',
    'request_timeout',
    'not_found',
  ].map((code) => importRefusalMessage({ code }));
  assert.equal(
    new Set(messages).size,
    messages.length,
    'one cause, one message',
  );
  for (const message of messages)
    assert.doesNotMatch(message, /[\u2013\u2014]|_/);
});

await test('a retained storage failure reports the saved-file count', () => {
  const detail = '1 of 2 files were saved. Retry this import to continue.';
  assert.equal(
    importRefusalMessage({
      code: 'storage_unavailable',
      reason: 'import_retained',
      detail,
    }),
    detail,
  );
  assert.equal(
    importRefusalMessage({
      code: 'storage_unavailable',
      detail: 'Storage timed out.',
    }),
    importRefusalMessage({ code: 'storage_unavailable' }),
  );
});

await test('a part that stops and a lost import ask for the zip file again', () => {
  // Record 0192. The zip file goes up in parts, so a part can stop on its
  // way and the server can lose an import that waited for a day.
  assert.equal(
    importRefusalMessage({ code: 'request_timeout' }),
    'The zip file stopped on its way to the server. Check the connection, then import again.',
  );
  assert.equal(
    importRefusalMessage({ code: 'not_found' }),
    'The server no longer holds this import. Import the zip file again.',
  );
});

await test('a refused note of an import shows the note and the cause that the server names', () => {
  // Review of the audit of 2026-10-02. The import answered every limit of
  // the grammar as a note that is too large, and the screen read the
  // general sentence, so a person did not learn which note to change.
  const detail =
    'The note "trip/Day 1" in the zip file has too many levels of lists, quotes or HTML. Remove some levels, then import again.';
  assert.equal(
    importRefusalMessage({ code: 'unrenderable_note', detail }),
    detail,
  );
  // An answer with no detail still names the cause and the next step.
  assert.equal(
    importRefusalMessage({ code: 'unrenderable_note' }),
    'A note in the zip file cannot be read as Markdown. Change the note, then import again.',
  );
});

await test('an unknown refusal of an import gets the general sentence', () => {
  assert.equal(
    importRefusalMessage({ code: 'internal_error' }),
    'The import did not finish. Check the zip file and try again.',
  );
  assert.equal(
    importRefusalMessage(null),
    'The import did not finish. Check the zip file and try again.',
  );
});

await test('a screen shows the sentence of a refused transfer', () => {
  // Issue 243. The screen read the general problem text, which names a lost
  // connection for an error that carries no problem code.
  assert.equal(
    transferFailureMessage(
      new Error(importRefusalMessage({ code: 'archive_invalid' })),
    ),
    `This file is not a zip file that Tidy Notebook can read. Make the zip file again and import it.`,
  );
  assert.equal(
    transferFailureMessage({ code: 'internal_error' }),
    'The request did not finish. Try again.',
  );
});

await test('an export past the bounds of one zip file says what to do', () => {
  assert.equal(
    downloadRefusalMessage({ code: 'export_too_large' }),
    'This workspace holds more than one zip file can take: 65534 files or 4095 MiB. Move some notes to another workspace, then export each workspace.',
  );
  assert.equal(
    downloadRefusalMessage({ code: 'internal_error' }),
    'The download did not start. Try again.',
  );
});

await test('an archive job that waits says when to try again', () => {
  // Record 0170. One import or export of an account runs at once, and a few
  // of the installation.
  assert.equal(
    importRefusalMessage({ code: 'archive_job_running' }),
    'An import or an export of your account runs now. Wait until it ends, then try again.',
  );
  assert.equal(
    downloadRefusalMessage({ code: 'archive_jobs_busy' }),
    'The server runs as many imports and exports as it can now. Try again in a minute.',
  );
  assert.equal(
    importRefusalMessage({ code: 'storage_full' }),
    'The server has no room for this zip file now. Try again later, or ask the administrator for more room.',
  );
  // Only the server knows how many files of a stopped import came in.
  assert.equal(
    importRefusalMessage({
      code: 'import_incomplete',
      detail: '3 files of 5 came in before the import stopped.',
    }),
    '3 files of 5 came in before the import stopped.',
  );
});

await test('the check of an export names its cause by the status of its answer', () => {
  // Record 0178. The browser reads the export address itself, so the check
  // before it is the one place where a refusal can reach the person.
  assert.equal(
    exportCheckMessage(401),
    'Sign in again to download your notes.',
  );
  assert.equal(
    exportCheckMessage(422),
    downloadRefusalMessage({ code: 'export_too_large' }),
  );
  assert.equal(
    exportCheckMessage(429),
    downloadRefusalMessage({ code: 'archive_job_running' }),
  );
  assert.equal(
    exportCheckMessage(404),
    'This workspace is not on the server any more.',
  );
  assert.equal(
    exportCheckMessage(0),
    'The server could not be reached. Connect to the network and try again.',
  );
  assert.equal(
    exportCheckMessage(500),
    'The download did not start. Try again.',
  );
});

await test('a completion that a busy server refused tries again, a few times', async () => {
  // Codex review of PR 288. The server keeps the parts when it refuses a
  // completion for another running job, and the client removed the import
  // at once, so a short wait cost a large upload.
  const waits: number[] = [];
  const wait = (milliseconds: number): Promise<void> => {
    waits.push(milliseconds);
    return Promise.resolve();
  };
  const answers = [
    { error: { code: 'archive_job_running' } },
    { error: { code: 'archive_jobs_busy' } },
    { error: { code: 'storage_unavailable' } },
    { error: undefined, data: 'imported' },
  ];
  let calls = 0;
  const done = await completeWithRetries(
    () => Promise.resolve(answers[calls++] ?? { error: undefined }),
    wait,
  );
  assert.equal(done.error, undefined);
  assert.equal(calls, 4);
  assert.deepEqual(waits, completionRetryDelaysMs);
});

await test('a completion stops trying after the last wait, and at a final refusal', async () => {
  const waits: number[] = [];
  const wait = (milliseconds: number): Promise<void> => {
    waits.push(milliseconds);
    return Promise.resolve();
  };
  let calls = 0;
  const busy = await completeWithRetries(() => {
    calls += 1;
    return Promise.resolve({ error: { code: 'archive_jobs_busy' } });
  }, wait);
  assert.equal(readCode(busy.error), 'archive_jobs_busy');
  assert.equal(calls, completionRetryDelaysMs.length + 1);
  assert.deepEqual(waits, completionRetryDelaysMs);
  // No room does not come back in seconds, and a refusal of the zip file
  // never passes, so neither waits.
  for (const code of [
    'storage_full',
    'archive_invalid',
    'path_conflict',
    'import_incomplete',
    'import_commit_unknown',
  ]) {
    waits.length = 0;
    calls = 0;
    const answer = await completeWithRetries(() => {
      calls += 1;
      return Promise.resolve({ error: { code } });
    }, wait);
    assert.equal(readCode(answer.error), code);
    assert.equal(calls, 1);
    assert.deepEqual(waits, []);
    assert.notEqual(
      importResponse('complete', { error: { code } }).action,
      'retry',
    );
  }
});

/** The code of a problem in a test answer. */
function readCode(error: unknown): unknown {
  return error !== null && typeof error === 'object'
    ? Object.fromEntries(Object.entries(error))['code']
    : undefined;
}

await test('a limit of the month names its own cause and when it ends', () => {
  // Record 0193. An export past the download limit, and an import past the
  // object write cap, each have a sentence of their own.
  assert.equal(
    downloadRefusalMessage({ code: 'download_limit' }),
    'The download limit of this month is used. Downloads start again next month. You can still write and save notes.',
  );
  assert.equal(
    importRefusalMessage({ code: 'storage_busy' }),
    'The file storage of this server is busy this month. Imports start again next month. You can still write and save notes.',
  );
});

await test('the check of an export reads the limit that the server names', () => {
  // Review of PR 290. The cause of a 429 came from a read of the account,
  // which another process may not see yet, or which may fail. The server
  // names the limit in a header of the answer.
  assert.equal(exportCheckCause(429, 'downloads'), 'downloads');
  // No header is a job that runs, unless the account says otherwise.
  assert.equal(exportCheckCause(429, null), 'ask');
  assert.equal(exportCheckCause(429, 'object_reads'), 'status');
  assert.equal(exportCheckCause(503, 'downloads'), 'status');
  assert.equal(exportCheckCause(404, null), 'status');
});
