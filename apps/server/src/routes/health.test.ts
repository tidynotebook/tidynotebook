/**
 * The readiness decision, without a database and without a server.
 *
 * Every input of the decision is injected here: the state that a pooled read
 * returns, the deadline of that read, and the lifecycle state. The pooled read
 * itself runs against real PostgreSQL in
 * `tests/integration/operations.test.ts`, and the four addresses answer
 * through a real listening server in `tests/integration/contract.test.ts`.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { createLogger, type LogRecord } from '@tidynotebook/logging';
import type {
  DatabaseProbeResult,
  ObjectStore,
} from '@tidynotebook/storage-server';
import { requiredSchemaVersion } from '@tidynotebook/storage-server';
import { createServiceLifecycle, runningLifecycle } from '../lifecycle.ts';
import type { ProbeRequest, ReadinessCheck, ReadinessProbe } from './health.ts';
import {
  createServiceHandlers,
  databaseProbes,
  evaluateReadiness,
  livenessAnswer,
  probeOperations,
  readinessAnswer,
  singleFlight,
  storageProbe,
  storeReadTimeoutMs,
  withDeadline,
} from './health.ts';
import { problemMediaType } from '../plugins/problem.ts';

/** One readiness request, with the three members that the answer reads. */
function request(url = '/ready', query: unknown = {}): ProbeRequest {
  return { id: 'a-request-id', url, query };
}

/** The stable problem code of an answer, or an empty string. */
function problemCode(body: unknown): string {
  if (body === null || typeof body !== 'object' || !('code' in body)) return '';
  return typeof body.code === 'string' ? body.code : '';
}

/** The check of one name inside a readiness report. */
function checkNamed(body: unknown, name: string): ReadinessCheck {
  assert.ok(body !== null && typeof body === 'object' && 'checks' in body);
  const checks: unknown = body.checks;
  assert.ok(Array.isArray(checks));
  const found = checks.find(
    (check: unknown): check is ReadinessCheck =>
      check !== null &&
      typeof check === 'object' &&
      'name' in check &&
      check.name === name,
  );
  assert.ok(found !== undefined, `the report holds the ${name} check`);
  return found;
}

/** A read that answers the given state and counts how often it ran. */
function countedRead(state: DatabaseProbeResult): {
  read: () => Promise<DatabaseProbeResult>;
  calls: () => number;
} {
  let calls = 0;
  return {
    read: (): Promise<DatabaseProbeResult> => {
      calls += 1;
      return Promise.resolve(state);
    },
    calls: (): number => calls,
  };
}

await test('one function answers both addresses of each question', () => {
  const handlers = createServiceHandlers([], runningLifecycle);
  assert.equal(handlers.getHealth, handlers.getRootHealth);
  assert.equal(handlers.getReadiness, handlers.getRootReadiness);
  assert.notEqual(handlers.getHealth, undefined);
  assert.notEqual(handlers.getReadiness, undefined);
});

await test('the probe list names exactly the operations of the service handlers', () => {
  // The Host allowlist skips the operations of this list (record 0199), so a
  // probe that the list forgot would fail on the host of a platform, and an
  // extra entry would answer any host for an operation that is no probe.
  const handlers = createServiceHandlers([], runningLifecycle);
  assert.deepEqual([...probeOperations].sort(), Object.keys(handlers).sort());
});

await test('liveness reports that the process runs', () => {
  const answer = livenessAnswer();
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body, { status: 'ok' });
});

await test('a reachable database with the required schema reports ready', async () => {
  const counted = countedRead({
    reachable: true,
    schemaVersion: requiredSchemaVersion,
  });
  const answer = await readinessAnswer(
    databaseProbes(counted.read),
    runningLifecycle,
    request(),
  );
  assert.equal(answer.status, 200);
  assert.equal(checkNamed(answer.body, 'database').status, 'ok');
  assert.equal(checkNamed(answer.body, 'migration').status, 'ok');
  // Both checks read the state of one round trip.
  assert.equal(counted.calls(), 1);
});

await test('a database that does not answer reports degraded', async () => {
  const counted = countedRead({ reachable: false, schemaVersion: null });
  const answer = await readinessAnswer(
    databaseProbes(counted.read),
    runningLifecycle,
    request(),
  );
  assert.equal(answer.status, 503);
  assert.equal(answer.mediaType, problemMediaType);
  assert.equal(problemCode(answer.body), 'not_ready');
});

await test('an incomplete schema is degraded and keeps the database check', async () => {
  const counted = countedRead({
    reachable: true,
    schemaVersion: requiredSchemaVersion - 1,
  });
  const report = await evaluateReadiness(databaseProbes(counted.read), 'full');
  assert.equal(report.status, 'degraded');
  assert.equal(checkNamed(report, 'database').status, 'ok');
  assert.equal(checkNamed(report, 'migration').status, 'degraded');
});

await test('a database that reports no schema version is not migrated', async () => {
  const counted = countedRead({ reachable: true, schemaVersion: null });
  const report = await evaluateReadiness(databaseProbes(counted.read), 'full');
  assert.equal(checkNamed(report, 'database').status, 'ok');
  assert.equal(checkNamed(report, 'migration').status, 'degraded');
});

await test('a read that passes its deadline reports an unreachable database', async () => {
  // This read never answers, so only the deadline can end it.
  const report = await evaluateReadiness(
    databaseProbes(() => new Promise<DatabaseProbeResult>(() => {}), 10),
    'full',
  );
  assert.equal(checkNamed(report, 'database').status, 'degraded');
  assert.equal(checkNamed(report, 'migration').status, 'degraded');
});

await test('a process that drains answers before any probe runs', async () => {
  const lifecycle = createServiceLifecycle();
  const counted = countedRead({
    reachable: true,
    schemaVersion: requiredSchemaVersion,
  });
  const probes = databaseProbes(counted.read);
  lifecycle.beginDrain();
  const answer = await readinessAnswer(probes, lifecycle, request());
  assert.equal(answer.status, 503);
  assert.equal(answer.mediaType, problemMediaType);
  assert.equal(problemCode(answer.body), 'shutting_down');
  // The stop closes the pools, so a draining process reads no database.
  assert.equal(counted.calls(), 0);
});

await test('the drain answer names the address that the caller asked for', async () => {
  const lifecycle = createServiceLifecycle();
  lifecycle.beginDrain();
  for (const url of ['/ready', '/api/ready']) {
    const answer = await readinessAnswer(
      [],
      lifecycle,
      request(`${url}?detail=summary`),
    );
    assert.equal(answer.status, 503);
    assert.equal(problemCode(answer.body), 'shutting_down');
    assert.equal(
      answer.body !== null &&
        typeof answer.body === 'object' &&
        'instance' in answer.body
        ? answer.body.instance
        : '',
      url,
    );
  }
});

/** Every text of one answer body, at any depth. */
function textsOf(value: unknown): readonly string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item) => textsOf(item));
  if (value !== null && typeof value === 'object')
    return Object.values(value).flatMap((item) => textsOf(item));
  return [];
}

await test('a caller with no account reads no schema version number', async () => {
  // The probe addresses take no account (`security: []`), so any caller reads
  // them. A version number tells that caller which release runs here, so no
  // text of any answer holds a digit, whatever the state of the schema and
  // whatever detail the caller asks for.
  for (const schemaVersion of [
    null,
    0,
    requiredSchemaVersion - 1,
    requiredSchemaVersion,
    requiredSchemaVersion + 1,
  ]) {
    const probes = databaseProbes(
      countedRead({ reachable: true, schemaVersion }).read,
    );
    for (const url of ['/ready', '/api/ready'])
      for (const query of [{}, { detail: 'full' }, { detail: 'summary' }]) {
        const answer = await readinessAnswer(
          probes,
          runningLifecycle,
          request(url, query),
        );
        for (const text of textsOf(answer.body))
          assert.doesNotMatch(
            text,
            /\d/,
            `${url} ${JSON.stringify(query)} at version ${String(schemaVersion)}`,
          );
      }
  }
});

await test('a full report of an incomplete schema still names the migration', async () => {
  const report = await evaluateReadiness(
    databaseProbes(
      countedRead({
        reachable: true,
        schemaVersion: requiredSchemaVersion - 1,
      }).read,
    ),
    'full',
  );
  const migration = checkNamed(report, 'migration');
  assert.equal(migration.status, 'degraded');
  assert.doesNotMatch(migration.detail ?? '', /\d/);
});

await test('a summary report drops the detail of every check', async () => {
  const probe: ReadinessProbe = () =>
    Promise.resolve({ name: 'storage', status: 'ok', detail: 'A detail.' });
  const report = await evaluateReadiness([probe], 'summary');
  assert.equal(report.checks[0]?.detail, undefined);
});

await test('a read that ends answers before its deadline', async () => {
  const answer = await withDeadline(
    () => Promise.resolve('read'),
    50_000,
    'late',
  );
  assert.equal(answer, 'read');
});

await test('a read that fails answers with the late value', async () => {
  const answer = await withDeadline(
    () => Promise.reject(new Error('the read failed')),
    50_000,
    'late',
  );
  assert.equal(answer, 'late');
});

/** An object store whose probe answers what `probe` answers. */
function storeWithProbe(probe: () => Promise<boolean>): ObjectStore {
  const refuse = (): never => {
    throw new Error('The probe calls nothing else.');
  };
  return {
    kind: 's3',
    probe,
    write: refuse,
    read: refuse,
    size: refuse,
    copy: refuse,
    promote: refuse,
    remove: refuse,
    removePrefix: refuse,
    list: refuse,
    startUpload: refuse,
    declaredSize: refuse,
    writePart: refuse,
    listParts: refuse,
    lastUploadActivity: refuse,
    lastUploadPartActivity: refuse,
    completeUpload: refuse,
    abortUpload: refuse,
    uploadSession: refuse,
    abortUploadSession: refuse,
    removeUploadMarker: refuse,
    listUploads: refuse,
    room: refuse,
    close: () => undefined,
  };
}

await test('a storage failure returns 503 and records only the failed check and time', async () => {
  const records: LogRecord[] = [];
  const time = '2026-01-01T00:00:00Z';
  const logger = createLogger(
    { write: (record) => records.push(record) },
    { now: () => time },
  );
  const answer = await readinessAnswer(
    [
      async () => ({ name: 'configuration', status: 'ok' }),
      storageProbe(
        tmpdir(),
        storeWithProbe(async () => false),
      ),
    ],
    runningLifecycle,
    request(),
    logger,
  );
  assert.equal(answer.status, 503);
  assert.equal(problemCode(answer.body), 'not_ready');
  assert.equal(records.length, 1);
  const record = records[0];
  assert.ok(record);
  const { durationMs, ...fields } = record;
  assert.ok(
    typeof durationMs === 'number' &&
      Number.isFinite(durationMs) &&
      durationMs >= 0,
  );
  assert.deepEqual(fields, {
    event: 'http.readiness.failed',
    level: 'warn',
    time,
    check: 'storage',
  });
});

await test(
  'a store that never answers reports degraded at its deadline',
  { timeout: 10_000 },
  async (t) => {
    // Review of record 0192. The probe of the object store had no deadline,
    // so a store that dropped every packet held the readiness answer.
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const probe = storageProbe(
      tmpdir(),
      storeWithProbe(() => new Promise<boolean>(() => undefined)),
    );
    let settled = false;
    const answer = probe().then((check) => {
      settled = true;
      return check;
    });
    // The deadline starts once the directory is checked, which is real I/O
    // that takes as long as the machine needs. Each turn of the loop lets
    // that I/O go on, and the timeout of the test bounds a probe that hangs.
    while (!settled) {
      await new Promise((resolve) => setImmediate(resolve));
      t.mock.timers.tick(storeReadTimeoutMs);
    }
    assert.deepEqual(await answer, {
      name: 'storage',
      status: 'degraded',
      detail: 'The object store does not answer.',
    });
    assert.equal(
      (
        await storageProbe(
          tmpdir(),
          storeWithProbe(async () => true),
        )()
      ).status,
      'ok',
    );
  },
);

await test('one running read serves every caller that asks while it runs', async () => {
  let calls = 0;
  let release = (): void => {};
  const held = new Promise<void>((accept) => {
    release = accept;
  });
  const shared = singleFlight(async () => {
    calls += 1;
    await held;
    return calls;
  });
  const first = shared();
  const second = shared();
  release();
  assert.deepEqual(await Promise.all([first, second]), [1, 1]);
  assert.equal(calls, 1);
  // The next caller starts a new read, so no answer is held forever.
  assert.equal(await shared(), 2);
});
