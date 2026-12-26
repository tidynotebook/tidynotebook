import assert from 'node:assert/strict';
import test from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import { showAccount } from '../../app/shown-account.ts';
import {
  cancelImport,
  completeWithRetries,
  completionRetryDelaysMs,
  downloadName,
  downloadNote,
  downloadRefusalMessage,
  exportCheckCause,
  exportCheckMessage,
  ImportCancellationPendingError,
  importAll,
  importRefusalMessage,
  importResponse,
  missingPicturesMessage,
  ResumableImportError,
  resumeImport,
  transferFailureMessage,
} from './export.ts';

const accountId = 'me';
const placeOf = (workspaceId: string) => ({ accountId, workspaceId });
const show = (accountId: string) =>
  showAccount({ accountId, confirmed: true, recheck: () => undefined });
show(accountId);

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
      `${step} ${status} ${code ?? ''} ${reason ?? ''}`,
    );
});

for (const [step, closed] of [
  ['part', false],
  ['complete', false],
  ['complete', true],
] as const)
  await test(`cleanup after a ${step} refusal retries DELETE only until closure is confirmed (${String(closed)})`, async (t) => {
    configureClient('https://notes.invalid', undefined);
    const workspaceId = '10000000-0000-4000-8000-000000000000';
    const importId = '20000000-0000-4000-8000-000000000000';
    const deletes: string[] = [];
    t.mock.method(globalThis, 'fetch', async (request: Request) => {
      if (step === 'part' && request.method === 'POST')
        return Response.json({ importId, partBytes: 1 }, { status: 201 });
      if (step === 'part' && request.url.endsWith('/parts/1'))
        return Response.json({ partNumber: 1, size: 1 });
      if (request.method !== 'DELETE')
        return Response.json(
          {
            type: 'about:blank',
            title: 'Import refused',
            status: step === 'part' ? 413 : 422,
            code: step === 'part' ? 'payload_too_large' : 'archive_invalid',
            requestId: 'completion-refused',
          },
          { status: step === 'part' ? 413 : 422 },
        );
      deletes.push(request.url);
      if (deletes.length > 1) return Response.json({ removed: true });
      return Response.json(
        {
          type: 'about:blank',
          title: closed ? 'Storage unavailable' : 'Archive job running',
          status: closed ? 503 : 429,
          code: closed ? 'storage_unavailable' : 'archive_job_running',
          ...(closed ? { reason: 'import_closed' } : {}),
          requestId: 'cancel-delete',
        },
        {
          status: closed ? 503 : 429,
          headers: {
            'content-type': 'application/problem+json',
            'retry-after': '0',
          },
        },
      );
    });
    await assert.rejects(
      step === 'part'
        ? importAll(placeOf(workspaceId), new File(['ab'], 'archive.zip'))
        : resumeImport(placeOf(workspaceId), importId),
      (error) =>
        error instanceof Error &&
        !(error instanceof ResumableImportError) &&
        !(error instanceof ImportCancellationPendingError),
    );
    assert.equal(deletes.length, 2);
    assert.ok(deletes[0]?.endsWith(`/imports/${importId}`));
    assert.equal(deletes[0], deletes[1]);
  });

await test('a refused upload keeps cancellation available while the closed upload awaits cleanup', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const deletes: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    if (request.method === 'POST')
      return Response.json({ importId, partBytes: 1 }, { status: 201 });
    if (request.url.endsWith('/parts/1'))
      return Response.json({ partNumber: 1, size: 1 });
    if (request.url.endsWith('/parts/2'))
      return Response.json(
        { status: 413, code: 'payload_too_large', requestId: 'part-refused' },
        { status: 413 },
      );
    assert.equal(request.method, 'DELETE');
    deletes.push(request.url);
    if (deletes.length > 4) return Response.json({ removed: true });
    const busy = deletes.length <= 2;
    const status = busy ? 429 : 503;
    return Response.json(
      {
        status,
        code: busy ? 'archive_job_running' : 'storage_unavailable',
        ...(busy ? {} : { reason: 'import_closed' }),
        requestId: 'cancel-pending',
      },
      { status, headers: { 'retry-after': '0' } },
    );
  });
  const failure: unknown = await importAll(
    placeOf(workspaceId),
    new File(['ab'], 'archive.zip'),
  ).then(
    () => assert.fail('The refused part must stop the upload.'),
    (error: unknown) => error,
  );
  assert.equal(deletes.length, 2);
  assert.ok(failure instanceof ImportCancellationPendingError);
  const pending: unknown = await failure.retryCancellation().then(
    () => assert.fail('The parts still need cleanup.'),
    (error: unknown) => error,
  );
  assert.equal(deletes.length, 4);
  assert.ok(pending instanceof ImportCancellationPendingError);
  await pending.retryCancellation();
  assert.deepEqual(
    deletes,
    Array(5).fill(
      `https://notes.invalid/api/workspaces/${workspaceId}/imports/${importId}`,
    ),
  );
});

await test('a refused upload tells the user to sign in when cancellation returns 401', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  let signedIn = false;
  const deletes: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    if (request.method === 'POST')
      return Response.json({ importId, partBytes: 1 }, { status: 201 });
    if (request.method === 'PUT')
      return Response.json(
        {
          type: 'about:blank',
          title: 'Part too large',
          status: 413,
          code: 'payload_too_large',
          requestId: 'part-refused',
        },
        { status: 413 },
      );
    assert.equal(request.method, 'DELETE');
    deletes.push(request.url);
    return signedIn
      ? Response.json({ removed: true })
      : Response.json(
          {
            type: 'about:blank',
            title: 'Sign-in required',
            status: 401,
            code: 'unauthenticated',
            requestId: 'cancel-refused',
          },
          { status: 401 },
        );
  });
  const failure: unknown = await importAll(
    placeOf(workspaceId),
    new File(['a'], 'archive.zip'),
  ).then(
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
  const upload = `https://notes.invalid/api/workspaces/${workspaceId}/imports/${importId}`;
  assert.deepEqual(deletes, [upload]);
  signedIn = true;
  await failure.retryCancellation();
  assert.deepEqual(deletes, [upload, upload]);
});

await test('a terminal completion refusal deletes a staged upload', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    requests.push(request.method);
    if (request.method === 'DELETE') return Response.json({ removed: true });
    return Response.json(
      { status: 422, code: 'archive_invalid', requestId: 'completion-refused' },
      { status: 422 },
    );
  });
  await assert.rejects(
    resumeImport(placeOf(workspaceId), importId),
    (error) =>
      error instanceof Error &&
      !(error instanceof ResumableImportError) &&
      !(error instanceof ImportCancellationPendingError),
  );
  assert.deepEqual(requests, ['POST', 'DELETE']);
});

await test('a transient part error retries that part without restarting the upload', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const requests: string[] = [];
  const parts: string[] = [];
  let retried = false;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const action = request.url.split('/').at(-1) ?? '';
    requests.push(`${request.method} ${action}`);
    if (action === 'imports') return Response.json({ importId, partBytes: 1 });
    if (action === 'complete')
      return Response.json({
        notes: 1,
        attachments: 0,
        skipped: { files: 0, kinds: [] },
      });
    parts.push(await request.text());
    if (action === '2' && !retried) {
      retried = true;
      return Response.json(
        {
          type: 'about:blank',
          title: 'Storage unavailable',
          status: 503,
          code: 'storage_unavailable',
          requestId: 'test',
        },
        { status: 503, headers: { 'retry-after': '0' } },
      );
    }
    return Response.json({ partNumber: Number(action), size: 1 });
  });
  assert.equal(
    (await importAll(placeOf(workspaceId), new File(['ab'], 'archive.zip')))
      .notes,
    1,
  );
  assert.deepEqual(requests, [
    'POST imports',
    'PUT 1',
    'PUT 2',
    'PUT 2',
    'POST complete',
  ]);
  assert.deepEqual(parts, ['a', 'b', 'b']);
});

await test('part retry exhaustion resumes at the failed part on the same upload', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const requests: string[] = [];
  const secondParts: string[] = [];
  let partFailures = 0;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const action = request.url.split('/').at(-1);
    requests.push(`${request.method} ${action}`);
    if (action === 'imports') return Response.json({ importId, partBytes: 1 });
    assert.ok(request.url.includes(`/imports/${importId}/`));
    if (action === 'complete')
      return Response.json({
        notes: 1,
        attachments: 0,
        skipped: { files: 0, kinds: [] },
      });
    const bytes = await request.text();
    if (action === '2') secondParts.push(bytes);
    if (action === '2' && ++partFailures <= 4) {
      return Response.json(
        {
          type: 'about:blank',
          title: 'Storage unavailable',
          status: 503,
          code: 'storage_unavailable',
          requestId: 'retry-exhausted',
        },
        { status: 503, headers: { 'retry-after': '0' } },
      );
    }
    return Response.json({ partNumber: Number(action), size: 1 });
  });
  let retry: ResumableImportError['retry'];
  await assert.rejects(
    importAll(placeOf(workspaceId), new File(['abc'], 'archive.zip')),
    (error: unknown) => {
      assert.ok(error instanceof ResumableImportError);
      assert.equal(error.importId, importId);
      retry = error.retry;
      return true;
    },
  );
  assert.ok(retry);
  assert.equal((await retry()).notes, 1);
  assert.deepEqual(requests, [
    'POST imports',
    'PUT 1',
    'PUT 2',
    'PUT 2',
    'PUT 2',
    'PUT 2',
    'PUT 2',
    'PUT 3',
    'POST complete',
  ]);
  assert.deepEqual(secondParts, ['b', 'b', 'b', 'b', 'b']);
});

await test('an import that must wait keeps its upload and names the time', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const requests: string[] = [];
  let mustWait = true;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const action = request.url.split('/').at(-1);
    requests.push(`${request.method} ${action}`);
    if (action === 'imports') return Response.json({ importId, partBytes: 1 });
    if (action === 'complete')
      return Response.json({
        notes: 1,
        attachments: 0,
        skipped: [],
        tasks: 0,
        convertedLinks: 0,
      });
    if (action === '2' && mustWait)
      return Response.json(
        {
          type: 'about:blank',
          title: 'Too many attempts',
          status: 429,
          code: 'rate_limited',
          requestId: 'wait',
        },
        {
          status: 429,
          headers: {
            'content-type': 'application/problem+json',
            'retry-after': '1750',
          },
        },
      );
    return Response.json({ partNumber: Number(action), size: 1 });
  });
  const failure: unknown = await importAll(
    placeOf(workspaceId),
    new File(['ab'], 'archive.zip'),
  ).then(
    () => assert.fail('The import must wait.'),
    (error: unknown) => error,
  );
  assert.ok(failure instanceof ResumableImportError);
  assert.equal(
    failure.message,
    'The server cannot take more of this import now. Wait 30 minutes, then retry the import to continue.',
  );
  assert.deepEqual(requests, ['POST imports', 'PUT 1', 'PUT 2']);
  mustWait = false;
  assert.equal((await failure.retry?.())?.notes, 1);
  assert.deepEqual(requests.slice(3), ['PUT 2', 'POST complete']);
});

for (const step of ['complete', 'cancel'] as const)
  await test(`a ${step} step past its limit leaves a way to go on`, async (t) => {
    configureClient('https://notes.invalid', undefined);
    const workspaceId = '10000000-0000-4000-8000-000000000000';
    const importId = '20000000-0000-4000-8000-000000000000';
    let requests = 0;
    t.mock.method(globalThis, 'fetch', async () => {
      requests += 1;
      return Response.json(
        {
          type: 'about:blank',
          title: 'Too many attempts',
          status: 429,
          code: 'rate_limited',
          requestId: 'wait',
        },
        {
          status: 429,
          headers: {
            'content-type': 'application/problem+json',
            'retry-after': '60',
          },
        },
      );
    });
    if (step === 'cancel') await cancelImport(placeOf(workspaceId), importId);
    else
      await assert.rejects(
        resumeImport(placeOf(workspaceId), importId),
        (error) =>
          error instanceof ResumableImportError &&
          error.message.includes('Wait 1 minute, then retry the import'),
      );
    assert.equal(requests, 1);
  });

await test('a stop between the parts removes the upload and gives an abort', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const stopper = new AbortController();
  const requests: string[] = [];
  const progress: number[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const action = request.url.split('/').at(-1);
    requests.push(`${request.method} ${action}`);
    if (action === 'imports') return Response.json({ importId, partBytes: 1 });
    if (request.method === 'DELETE') return Response.json({ removed: true });
    if (action === '2') {
      stopper.abort();
      throw stopper.signal.reason;
    }
    return Response.json({ partNumber: Number(action), size: 1 });
  });
  await assert.rejects(
    importAll(placeOf(workspaceId), new Blob(['abc']), {
      signal: stopper.signal,
      onProgress: (sent) => progress.push(sent),
    }),
    { name: 'AbortError' },
  );
  assert.deepEqual(requests, [
    'POST imports',
    'PUT 1',
    'PUT 2',
    `DELETE ${importId}`,
  ]);
  assert.deepEqual(progress, [0, 1]);
});

await test('a terminal part refusal deletes the failed upload', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    requests.push(request.method);
    if (request.method === 'POST')
      return Response.json({ importId, partBytes: 1 });
    if (request.method === 'DELETE') return Response.json({ removed: true });
    return Response.json(
      {
        type: 'about:blank',
        title: 'Invalid part',
        status: 400,
        code: 'invalid_request',
        requestId: 'part-refused',
      },
      { status: 400 },
    );
  });
  await assert.rejects(
    importAll(placeOf(workspaceId), new File(['x'], 'archive.zip')),
    (error: unknown) =>
      error instanceof Error &&
      !(error instanceof ResumableImportError) &&
      !(error instanceof ImportCancellationPendingError),
  );
  assert.deepEqual(requests, ['POST', 'PUT', 'DELETE']);
});

for (const retained of [false, true])
  await test(`a path conflict offers a retry only for a retained upload (${String(retained)})`, async (t) => {
    configureClient('https://notes.invalid', undefined);
    const workspaceId = '10000000-0000-4000-8000-000000000000';
    const importId = '20000000-0000-4000-8000-000000000000';
    const deletes: string[] = [];
    t.mock.method(globalThis, 'fetch', async (request: Request) => {
      if (request.method === 'DELETE') {
        deletes.push(request.url);
        return Response.json({ removed: true });
      }
      return Response.json(
        {
          type: 'about:blank',
          title: 'Path conflict',
          status: 409,
          code: 'path_conflict',
          requestId: 'test',
          ...(retained ? { reason: 'import_retained' } : {}),
        },
        { status: 409 },
      );
    });
    await assert.rejects(
      resumeImport(placeOf(workspaceId), importId),
      (error) =>
        error instanceof Error &&
        error instanceof ResumableImportError === retained &&
        !(error instanceof ImportCancellationPendingError),
    );
    assert.deepEqual(
      deletes,
      retained
        ? []
        : [
            `https://notes.invalid/api/workspaces/${workspaceId}/imports/${importId}`,
          ],
    );
  });

await test('retrying a partial import completes the same upload', async (t) => {
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const result = { notes: 1, attachments: 1, skipped: { files: 0, kinds: [] } };
  configureClient('https://notes.invalid', undefined);
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    requests.push(request.url);
    return requests.length === 1
      ? Response.json(
          {
            type: 'about:blank',
            title: 'Import incomplete',
            status: 503,
            code: 'import_incomplete',
            requestId: 'test',
            detail: '1 of 2 files were saved.',
          },
          { status: 503 },
        )
      : Response.json(result);
  });
  await assert.rejects(
    resumeImport(placeOf(workspaceId), importId),
    (error) =>
      error instanceof ResumableImportError && error.importId === importId,
  );
  assert.deepEqual(await resumeImport(placeOf(workspaceId), importId), result);
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  assert.ok(requests[0]?.includes(`/imports/${importId}/complete`));
});

await test('a gateway timeout keeps the upload ID for a completion retry', async (t) => {
  configureClient('https://notes.invalid', undefined);
  const workspaceId = '10000000-0000-4000-8000-000000000000';
  const importId = '20000000-0000-4000-8000-000000000000';
  const result = { notes: 1, attachments: 0, skipped: { files: 0, kinds: [] } };
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    requests.push(request.url);
    if (requests.length > 1) return Response.json(result);
    return new Response('<h1>Gateway timeout</h1>', {
      status: 504,
      headers: { 'content-type': 'text/html' },
    });
  });
  await assert.rejects(
    resumeImport(placeOf(workspaceId), importId),
    (error) =>
      error instanceof ResumableImportError && error.importId === importId,
  );
  assert.deepEqual(await resumeImport(placeOf(workspaceId), importId), result);
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  assert.ok(requests[0]?.endsWith(`/imports/${importId}/complete`));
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
    'One import can have 65534 files. Import one folder at a time.',
  );
  assert.equal(
    importRefusalMessage({ code: 'archive_too_large' }),
    `A file is larger than Tidy Notebook can take, or all the files together are. Leave out the large files or import one folder at a time.`,
  );
  assert.equal(
    importRefusalMessage({ code: 'archive_invalid' }),
    `Tidy Notebook cannot read these files. Import them again.`,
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

await test('a part that stops and a lost import ask for the files again', () => {
  // The zip file goes up in parts, so a part can stop on its way and the server
  // can lose an import that waited for a day.
  assert.equal(
    importRefusalMessage({ code: 'request_timeout' }),
    'The files stopped on their way to the server. Check the connection, then import again.',
  );
  assert.equal(
    importRefusalMessage({ code: 'not_found' }),
    'The server no longer holds this import. Import the files again.',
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
  const notText =
    'The note "Old plan" in the zip file is not plain UTF-8 text. Save it as UTF-8, then import again.';
  assert.equal(
    importRefusalMessage({ code: 'invalid_content', detail: notText }),
    notText,
  );
  // An answer with no detail still names the cause and the next step.
  assert.equal(
    importRefusalMessage({ code: 'unrenderable_note' }),
    'A note of this import cannot be read as Markdown. Change the note, then import again.',
  );
});

await test('an unknown refusal of an import gets the general sentence', () => {
  assert.equal(
    importRefusalMessage({ code: 'internal_error' }),
    'The import did not finish. Check the files and try again.',
  );
  assert.equal(
    importRefusalMessage(null),
    'The import did not finish. Check the files and try again.',
  );
});

await test('a screen shows the sentence of a refused transfer', () => {
  // Issue 243. The screen read the general problem text, which names a lost
  // connection for an error that carries no problem code.
  assert.equal(
    transferFailureMessage(
      new Error(importRefusalMessage({ code: 'archive_invalid' })),
    ),
    `Tidy Notebook cannot read these files. Import them again.`,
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
  // One import or export of an account runs at once, and a few of the
  // installation.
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
    'The server has no room for these files now. Try again later, or ask the administrator for more room.',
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
  // The browser reads the export address itself, so the check before it is the
  // one place where a refusal can reach the person.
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
  let waiting = false;
  const wait = (milliseconds: number): Promise<void> => {
    waits.push(milliseconds);
    waiting = true;
    return new Promise((resolve) =>
      setImmediate(() => {
        waiting = false;
        resolve();
      }),
    );
  };
  const answers = [
    { error: { code: 'archive_job_running' } },
    { error: { code: 'archive_jobs_busy' } },
    { error: { code: 'storage_unavailable' } },
    { error: undefined, data: 'imported' },
  ];
  let calls = 0;
  const done = await completeWithRetries(() => {
    assert.equal(waiting, false);
    return Promise.resolve(answers[calls++] ?? { error: undefined });
  }, wait);
  assert.deepEqual(done, { error: undefined, data: 'imported' });
  assert.equal(calls, 4);
  assert.deepEqual(waits, completionRetryDelaysMs);
});

await test('a completion stops trying after the last wait, and at a final refusal', async () => {
  const waits: number[] = [];
  let waiting = false;
  const wait = (milliseconds: number): Promise<void> => {
    waits.push(milliseconds);
    waiting = true;
    return new Promise((resolve) =>
      setImmediate(() => {
        waiting = false;
        resolve();
      }),
    );
  };
  let calls = 0;
  const busy = await completeWithRetries(() => {
    assert.equal(waiting, false);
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
  // An export past the download limit, and an import past the object write cap,
  // each have a sentence of their own.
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

for (const [name, first] of Object.entries({
  part: 'PUT 1',
  complete: 'POST complete',
}))
  await test(`an import sends nothing after its account left during "${name}"`, async (t) => {
    configureClient('https://notes.invalid', undefined);
    t.after(() => show(accountId));
    const requests: string[] = [];
    t.mock.method(globalThis, 'fetch', async (request: Request) => {
      const action = request.url.split('/').at(-1);
      requests.push(`${request.method} ${action}`);
      if (requests.at(-1) === first) {
        show('other');
        return Response.json(
          { status: 422, code: 'invalid_archive', requestId: 'refused' },
          { status: 422 },
        );
      }
      return action === 'imports'
        ? Response.json({ importId: 'import', partBytes: 1 })
        : Response.json({ partNumber: 1, size: 1 });
    });
    await assert.rejects(
      importAll(placeOf('area'), new File(['a'], 'archive.zip')),
      /The account left this page/,
    );
    assert.equal(requests.at(-1), first);
  });

await test('a note that the server never answered for names the lost connection', async (t) => {
  t.mock.method(globalThis, 'fetch', () =>
    Promise.reject(new TypeError('Failed to fetch')),
  );
  configureClient('https://notes.example.test', undefined);
  await assert.rejects(downloadNote('area', 'note'), {
    message:
      'The server could not be reached. Connect to the network and try again.',
  });
});

await test('an import that the server never answered for names the lost connection', async (t) => {
  configureClient('https://notes.example.test', undefined);
  const place = placeOf('10000000-0000-4000-8000-000000000000');
  const importId = '20000000-0000-4000-8000-000000000000';
  let lost = 'imports';
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const action = request.url.split('/').at(-1);
    if (action === lost) throw new TypeError('Failed to fetch');
    return Response.json({ importId, partBytes: 10 });
  });
  const message =
    'The server could not be reached. Connect to the network and try again.';
  await assert.rejects(importAll(place, new Blob(['abc'])), { message });
  lost = 'complete';
  await assert.rejects(importAll(place, new Blob(['abc'])), {
    name: 'ResumableImportError',
    message,
  });
});

await test('an answer that nobody can read keeps the import for a retry', async (t) => {
  configureClient('https://notes.example.test', undefined);
  const place = placeOf('10000000-0000-4000-8000-000000000000');
  const importId = '20000000-0000-4000-8000-000000000000';
  const result = {
    notes: 12,
    attachments: 0,
    skipped: { files: 0, kinds: [] },
  };
  const half = () =>
    new Response(JSON.stringify(result).slice(0, 20), {
      headers: { 'content-type': 'application/json' },
    });
  const hotelPage = () =>
    new Response('<html>Welcome to the hotel</html>', {
      headers: { 'content-type': 'text/html' },
    });
  for (const unread of [half, hotelPage]) {
    const requests: string[] = [];
    t.mock.method(globalThis, 'fetch', async (request: Request) => {
      const step = `${request.method} ${request.url.split('/').at(-1) ?? ''}`;
      const again = requests.includes(step);
      requests.push(step);
      if (step !== 'POST complete')
        return Response.json({ importId, partBytes: 10 });
      return again ? Response.json(result) : unread();
    });
    await assert.rejects(importAll(place, new Blob(['abc'])), {
      name: 'ResumableImportError',
      importId,
      message:
        'The server could not be reached. Connect to the network and try again.',
    });
    assert.deepEqual(await resumeImport(place, importId), result);
    assert.deepEqual(requests, [
      'POST imports',
      'PUT 1',
      'POST complete',
      'POST complete',
    ]);
  }
});

await test('an export without some pictures says how many, and what the file has', () => {
  assert.equal(missingPicturesMessage(0, false), '');
  assert.equal(
    missingPicturesMessage(1, false),
    '1 picture is not on the server. The zip file has all notes and the name of this picture.',
  );
  assert.equal(
    missingPicturesMessage(3, false),
    '3 pictures are not on the server. The zip file has all notes and a list of these pictures.',
  );
  assert.equal(
    missingPicturesMessage(3, true),
    '3 pictures are not on the server. This part has all its notes and a list of these pictures.',
  );
});
