import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { matchLegacyFindings } from './legacy-findings.ts';

function log(...cases: string[]) {
  return 'Progress\nUI audit findings: ' + JSON.stringify(cases) + '\n';
}

void test('legacy findings match by case and count', () => {
  matchLegacyFindings('check', 1, log('case B', 'case A', 'case A'), [
    'case A',
    'case A',
    'case B',
  ]);
  assert.throws(
    () => matchLegacyFindings('check', 1, log('case A', 'case B'), ['case A']),
    /Unexpected \(1\): case B/,
  );
  assert.throws(
    () => matchLegacyFindings('check', 1, log('case A'), ['case A', 'case A']),
    /Remove expected finding \(1\): case A/,
  );
});

void test('legacy findings reject an unexpected pass, timeout, or missing report', () => {
  assert.throws(
    () => matchLegacyFindings('check', 0, '', ['case A']),
    /Remove its expected findings/,
  );
  assert.throws(
    () => matchLegacyFindings('check', 124, log('case A'), ['case A']),
    /status 124/,
  );
  assert.throws(
    () => matchLegacyFindings('check', 1, 'AssertionError: case A', ['case A']),
    /without one complete finding report/,
  );
  assert.throws(
    () =>
      matchLegacyFindings('check', 1, log('case A') + log('case A'), [
        'case A',
      ]),
    /without one complete finding report/,
  );
});

void test('a large report reaches the pipe before the browser check fails', () => {
  const reporter = new URL('./legacy-findings.ts', import.meta.url);
  const findings = new Array<string>(600).fill('finding '.repeat(24));
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `import { reportLegacyFindings } from ${JSON.stringify(reporter.href)}; await reportLegacyFindings(${JSON.stringify(findings)}); process.exit(0);`,
    ],
    { encoding: 'utf8', timeout: 10_000 },
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  matchLegacyFindings('check', result.status, result.stderr, findings);
});
