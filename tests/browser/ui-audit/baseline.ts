import { readFile } from 'node:fs/promises';
import type { Finding, Report } from './check.ts';

export type Entry = {
  mode: string;
  state: string;
  rule: string;
  finding: string;
  subject: string;
  measurement: string;
  count: number;
};

export async function loadBaseline() {
  return parseBaseline(
    await readFile(new URL('./baseline.tsv', import.meta.url), 'utf8'),
  );
}

export function parseBaseline(source: string) {
  const [header, ...lines] = source.trimEnd().split(/\r?\n/);
  if (header !== 'Mode\tState\tRule\tFinding\tSubject\tMeasurement\tCount')
    throw new Error('Invalid UI audit baseline header.');
  const entries: Entry[] = [];
  const keys = new Set<string>();
  for (const line of lines) {
    const [
      mode,
      state,
      rule,
      finding,
      subject,
      measurement,
      occurrences,
      ...extra
    ] = line.split('\t');
    const count = Number(occurrences);
    if (
      !mode ||
      !state ||
      !rule ||
      !finding ||
      !/^[AFVW]\d+$/.test(finding) ||
      !subject ||
      !measurement ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      extra.length
    )
      throw new Error('Invalid UI audit baseline entry: ' + line);
    const key = JSON.stringify([
      mode,
      state,
      keyOf({ rule, subject, measurement }),
    ]);
    if (keys.has(key))
      throw new Error('Duplicate UI audit baseline entry: ' + line);
    keys.add(key);
    entries.push({ mode, state, rule, finding, subject, measurement, count });
  }
  return entries;
}

export function keyOf({
  rule,
  subject,
  measurement,
}: Pick<Entry, 'rule' | 'subject' | 'measurement'>) {
  // The measured date and the invitation address change with the fixture.
  let normalized = subject
    .replace(
      /\b(?:Sun(?:day)?|Mon(?:day)?|Tue(?:sday)?|Wed(?:nesday)?|Thu(?:rsday)?|Fri(?:day)?|Sat(?:urday)?) \d{1,2} [A-Z][a-z]{2,8}\b/g,
      '<date>',
    )
    .replace(
      /\b(Today|Tomorrow) (?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\b/g,
      '$1 <day>',
    )
    .replace(
      /\b(?:priya|member|invite)(?:-second)?-[a-f0-9]{8}@example\.com\b/g,
      '<test address>',
    )
    .replace(/\b(?:[0-2]\d):[0-5]\d\b/g, '<time>');
  if (rule === 'C9 type role')
    normalized = normalized.replace(/ \/ \d{1,2}$/, ' / <day number>');
  return JSON.stringify([
    rule,
    normalized,
    /\d/.test(measurement) ? measurement : '-',
  ]);
}

export function compare(report: Report, entries: Entry[]) {
  const actual = new Map<string, { finding: Finding; count: number }>();
  for (const item of report.findings) {
    const key = keyOf(item);
    const seen = actual.get(key);
    if (seen) seen.count += 1;
    else actual.set(key, { finding: item, count: 1 });
  }
  const failures = [];
  for (const entry of entries) {
    const key = keyOf(entry);
    const observed = actual.get(key);
    const count = observed?.count ?? 0;
    if (count !== entry.count)
      failures.push({
        kind: count > entry.count ? 'new' : 'stale',
        entry,
        observed: count,
        measurement: observed?.finding.measurement,
      });
    actual.delete(key);
  }
  for (const remaining of actual.values())
    failures.push({ kind: 'new', ...remaining });
  return failures;
}
