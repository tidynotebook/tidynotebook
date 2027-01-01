import assert from 'node:assert/strict';
import test from 'node:test';
import { createLogger, type LogRecord } from '@tidynotebook/logging';
import { startStallExport } from './stall-export.ts';

await test('the log and the metric of a stall name the version of the build', async (t) => {
  const sent: string[] = [];
  t.mock.method(
    globalThis,
    'fetch',
    async (_url: string, { body }: RequestInit) => {
      sent.push(await new Response(body ?? null).text());
      return new Response(null, { status: 200 });
    },
  );
  const records: LogRecord[] = [];
  createLogger({ write: (record) => records.push(record) }).emit(
    'process.stalled',
    { durationMs: 10_000, stack: 'at work' },
  );
  const [record] = records;
  assert.ok(record);
  await startStallExport({
    dsn: 'https://public@o1.ingest.de.sentry.io/42',
    environment: 'test',
    tracesSampleRate: 1,
    release: null,
    appVersion: '0.39.0+main.aaaaaaaa',
  })(record);
  for (const type of ['log', 'trace_metric']) {
    const items = sent.filter((body) => body.includes(`{"type":"${type}"`));
    assert.equal(items.length, 1, type);
    assert.match(
      items[0] ?? '',
      /"app_version":\{"value":"0\.39\.0\+main\.aaaaaaaa"/,
    );
  }
});
