import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import expected from './legacy-expected.json' with { type: 'json' };
import { matchLegacyFindings } from './legacy-findings.ts';

const [check, status, log] = process.argv.slice(2);
assert.ok(
  check && status && log,
  'Supply the check name, exit status, and log.',
);
const expectations: readonly {
  check: string;
  finding: string;
  cases: readonly string[];
}[] = expected;
const entries = expectations.filter((entry) => entry.check === check);
assert.ok(entries.length > 0, `No expected findings for ${check}.`);
matchLegacyFindings(
  check,
  Number(status),
  readFileSync(log, 'utf8'),
  entries.flatMap((entry) => entry.cases),
);
process.stdout.write(entries.map((entry) => entry.finding).join(',') + '\n');
